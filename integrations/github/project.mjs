import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const home = "https://github.com/";
const origin = new URL(home).origin;
const loginPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const indicatorTimeout = 1_500;
const navigationTimeout = 10_000;
// An assumption: GitHub's issues list may show a new issue a few seconds after
// its page opens.
const listAttempts = 6;
const listInterval = 1_500;
// How long a loaded list may take to render its rows or its empty state.
const listRenderTimeout = 3_000;
// All states, newest first.
const listQuery = "is:issue sort:created-desc";

function isGitHub(url) {
  return url?.origin === origin && !url.username && !url.password;
}

function routeOf(address) {
  const url = URL.parse(address);
  if (!isGitHub(url)) return "unsupported";
  if (url.pathname === "/") return "home";
  if (url.pathname === "/repos") return "repositories";
  if (repositoryAt(address)) return "repository";
  return issuePageAt(address)?.route ?? "unsupported";
}

function validLogin(name) {
  return (
    typeof name === "string" && name.length <= 39 && loginPattern.test(name)
  );
}

// Keep selector input and private repository facts in the canonical owner/name form.
function repositorySlug(value) {
  if (typeof value !== "string") return null;
  const [owner, name, ...extra] = value.split("/");
  if (
    !validLogin(owner) ||
    !name ||
    extra.length ||
    name === "." ||
    name === ".." ||
    !/^[a-z0-9._-]{1,100}$/i.test(name)
  )
    return null;
  return value.toLowerCase();
}

function repositoryAt(address) {
  const url = URL.parse(address);
  return isGitHub(url) ? repositorySlug(url.pathname.slice(1)) : null;
}

// /owner/name/issues, /owner/name/issues/new and /owner/name/issues/N.
function issuePageAt(address) {
  const url = URL.parse(address);
  if (!isGitHub(url)) return null;
  const [, owner, name, section, item, ...extra] = url.pathname.split("/");
  if (section !== "issues" || extra.length) return null;
  const repository = repositorySlug(owner + "/" + name);
  if (!repository) return null;
  if (item === undefined) return { route: "issues", repository };
  if (item === "new") return { route: "new_issue", repository };
  if (/^[1-9][0-9]{0,9}$/.test(item))
    return { route: "issue", repository, number: Number(item) };
  return null;
}

function issuePageIs(address, route, repository) {
  const shown = issuePageAt(address);
  return shown?.route === route && shown.repository === repository;
}

const repositoryMetadata =
  'head meta[name="octolytics-dimension-repository_nwo"]';

// GitHub's new-issue page repeats this tag: every copy must agree.
async function readRepositoryMarker(page) {
  const values = [];
  for (const marker of await page.locator(repositoryMetadata).all())
    values.push(
      repositorySlug(
        await marker.getAttribute("content", { timeout: indicatorTimeout }),
      ),
    );
  return values.length && values.every((value) => value && value === values[0])
    ? values[0]
    : null;
}

const visibilityMetadata =
  'head meta[name="octolytics-dimension-repository_public"]';
// GitHub's breadcrumb links each page to its repository. On a private
// repository's pages GitHub draws a lock in that link; a public one has none.
// If GitHub's page header changes and this matches nothing, the lock reads as
// absent and Rust refuses every test-issue step.
const breadcrumbLinks = 'nav[aria-label="Breadcrumbs"] a[href]';
// GitHub's visibility label sits beside the repository name on its Code page
// (classic and current GitHub).
const visibilityLabels =
  ':is(#repo-title-component, :has(> [itemprop="name"])) > :is(.Label, [data-testid="repo-visibility-label"])';

async function readVisibilityMetadata(page) {
  const values = [];
  for (const meta of await page.locator(visibilityMetadata).all()) {
    const content = await meta.getAttribute("content", {
      timeout: indicatorTimeout,
    });
    values.push(
      content === "false"
        ? "private"
        : content === "true"
          ? "public"
          : "ambiguous",
    );
  }
  return summarize(values);
}

async function readVisibilityLock(page, repository) {
  const values = [];
  const links = page.locator(breadcrumbLinks).filter({ visible: true });
  for (const link of await links.all()) {
    const href = await link.evaluate((a) => a.href, undefined, {
      timeout: indicatorTimeout,
    });
    if (repositoryAt(href) !== repository) continue;
    const locks = link.locator("svg.octicon-lock").filter({ visible: true });
    values.push((await locks.count()) > 0 ? "private" : "public");
  }
  return summarize(values);
}

async function readVisibilityLabel(page) {
  const values = [];
  const labels = page.locator(visibilityLabels).filter({ visible: true });
  for (const label of await labels.all()) {
    const text =
      (await label.textContent({ timeout: indicatorTimeout }))?.trim() ?? "";
    // Public and Internal repositories are both visible beyond the owner.
    if (/^private\b/i.test(text)) values.push("private");
    else if (/^(public|internal)\b/i.test(text)) values.push("public");
  }
  return summarize(values);
}

const issueTitles = '[data-testid="issue-title"], .js-issue-title';
// The author link in the issue header (current and classic GitHub).
const issueAuthors =
  '[data-testid="issue-body-header-author"], .gh-header-meta a.author';
// Issues list rows: the title link, its row and the author in that row, and
// the empty list. Each list includes the markup GitHub served on 20 Dec 2026.
const listTitleLinks =
  'a[data-testid="issue-pr-title-link"], a[data-testid="issue-listitem-title-link"], .js-issue-row a.js-navigation-open';
const listRow =
  'xpath=ancestor::*[self::li or contains(concat(" ", normalize-space(@class), " "), " js-issue-row ")][1]';
const listAuthors =
  '[data-testid="created-by-login"], [data-testid="author-filter-link"], .opened-by a';
// Only GitHub's empty-list message inside the list counts, never a blankslate
// elsewhere on the page.
const emptyList =
  '[data-listview-component="items-list"] [data-component="Blankslate"]';
const nextListPage = 'a[rel="next"]';

async function readIssueTitle(page) {
  const titles = new Set();
  for (const title of await page
    .locator(issueTitles)
    .filter({ visible: true })
    .all())
    titles.add(
      (await title.textContent({ timeout: indicatorTimeout }))?.trim() ?? "",
    );
  if (titles.size !== 1) return null;
  const [title] = titles;
  return title && title.length <= 1024 ? title : null;
}

function identity(value, expectedAccount) {
  if (!value) return "absent";
  const name = value.trim().replace(/^@/, "");
  if (!validLogin(name)) return "ambiguous";
  return name.toLowerCase() === expectedAccount ? "expected" : "different";
}

async function textIdentity(locator, expectedAccount) {
  const result = [];
  for (const match of await locator.filter({ visible: true }).all()) {
    const text = await match.textContent({ timeout: indicatorTimeout });
    // GitHub's issues list starts each author with a visually hidden label.
    result.push(
      identity(text?.replace(/^\s*Filter by author\s/, ""), expectedAccount),
    );
  }
  return summarize(result);
}

function summarize(identities) {
  if (!identities.length) return "absent";
  return identities.every((value) => value === identities[0])
    ? identities[0]
    : "ambiguous";
}

async function identitiesFrom(matches, attribute, expectedAccount) {
  const result = [];
  for (const match of await matches.all()) {
    result.push(
      identity(
        await match.getAttribute(attribute, { timeout: indicatorTimeout }),
        expectedAccount,
      ),
    );
  }
  return result;
}

async function readIdentity(page, expectedAccount) {
  const metadata = page.locator('head meta[name="user-login"]');
  const menus = page
    .locator(
      'button[aria-label="Open user navigation menu"], button[aria-label="Open user account menu"]',
    )
    .filter({ visible: true });
  const signIn = page
    .getByRole("link", { name: "Sign in", exact: true })
    .and(
      page.locator(
        'header a[href^="/login"], header a[href^="https://github.com/login"]',
      ),
    );
  return {
    metadata: summarize(
      await identitiesFrom(metadata, "content", expectedAccount),
    ),
    menu_identity: summarize(
      await identitiesFrom(
        menus.locator('img[alt^="@"]'),
        "alt",
        expectedAccount,
      ),
    ),
    menu: (await menus.count()) > 0,
    sign_in: (await signIn.filter({ visible: true }).count()) > 0,
    logged_out: (await page.locator("body.logged-out").count()) > 0,
  };
}

function navigationControls(page) {
  const named = page
    .getByRole("link", { name: "All repositories", exact: true })
    .filter({ visible: true });
  const link = named.and(
    page.locator(
      'a:is([href="/repos"], [href="https://github.com/repos"])' +
        ':is(:not([target]), [target=""], [target="_self" i]):not([download])',
    ),
  );
  return { named, link };
}

function repositoryList(page) {
  return {
    mine: page
      .getByRole("link", { name: "My repositories", exact: true })
      .filter({ visible: true }),
    search: page
      .locator('input[placeholder*="repositor" i]')
      .filter({ visible: true }),
  };
}

// Exact GitHub links; slugs are validated before interpolation.
function linkTo(page, name, paths) {
  const hrefs = paths
    .flatMap((path) => [`[href="${path}" i]`, `[href="${origin}${path}" i]`])
    .join(", ");
  return page.getByRole("link", { name }).and(page.locator(`a:is(${hrefs})`));
}

// A link the flow clicks must open in the same tab.
function sameTabLink(page, name, paths) {
  return linkTo(page, name, paths)
    .and(
      page.locator(
        "html:not(:has(base[href], base[target])) a" +
          ':is(:not([target]), [target=""], [target="_self" i]):not([download])',
      ),
    )
    .filter({ visible: true });
}

function issueControls(page, repository) {
  return {
    issues: sameTabLink(page, /^Issues\b/, [`/${repository}/issues`]),
    // Read, never clicked: GitHub's New issue button opens a dialog, so step 2
    // opens the form page itself.
    newIssue: linkTo(page, /^New issue$/, [
      `/${repository}/issues/new`,
      `/${repository}/issues/new/choose`,
    ]).filter({ visible: true }),
    title: page
      .getByRole("textbox", { name: /^(add a )?title\b/i })
      .filter({ visible: true }),
    // GitHub adds its keyboard shortcut to the name: "Create (command enter)".
    create: page
      .getByRole("button", {
        name: /^(create|submit new issue)(\s*\([^()]*\))?$/i,
      })
      .filter({ visible: true }),
    issueTitle: page.locator(issueTitles).filter({ visible: true }),
  };
}

async function single(locator) {
  return (await locator.count()) === 1 && locator.isEnabled();
}

async function usableControl(page, controls) {
  if (
    (await controls.named.count()) !== 1 ||
    (await controls.link.count()) !== 1
  )
    return false;
  // An HTML base can change the origin or browsing context of a relative link.
  if ((await page.locator("base[href], base[target]").count()) > 0)
    return false;
  return controls.link.isEnabled();
}

const unsupportedPage =
  "Open the GitHub homepage, repositories list, a repository or its issues in the selected tab.";

async function readFacts(page, expectedAccount, testRepository) {
  const address = page.url();
  const route = routeOf(address);
  if (route === "unsupported") throw Error(unsupportedPage);
  const issuePage = issuePageAt(address);
  const repository = repositoryAt(address) ?? issuePage?.repository ?? null;
  const controls = navigationControls(page);
  const list = repositoryList(page);
  const issue = repository ? issueControls(page, repository) : null;
  try {
    const facts = {
      ...(await readIdentity(page, expectedAccount)),
      repository_route: repositoryAt(address),
      repository_marker: repository ? await readRepositoryMarker(page) : null,
      home_route: route === "home",
      all_repositories_control:
        route === "home" && (await usableControl(page, controls)),
      repositories_route: route === "repositories",
      repositories_marker:
        route === "repositories" &&
        (await list.mine.count()) > 0 &&
        (await list.search.count()) > 0,
      // Rust validates the configured value and compares it with both witnesses.
      test_repository: testRepository,
      issues_route: route === "issues" ? repository : null,
      new_issue_route: route === "new_issue" ? repository : null,
      issue_route: route === "issue" ? repository : null,
      issue_number: route === "issue" ? issuePage.number : null,
      issue_title: route === "issue" ? await readIssueTitle(page) : null,
      visibility_label: repository ? await readVisibilityLabel(page) : "absent",
      visibility_metadata: repository
        ? await readVisibilityMetadata(page)
        : "absent",
      visibility_lock: repository
        ? await readVisibilityLock(page, repository)
        : "absent",
      issues_control: route === "repository" && (await single(issue.issues)),
      new_issue_control: route === "issues" && (await single(issue.newIssue)),
      title_field: route === "new_issue" && (await issue.title.count()) === 1,
      create_control:
        route === "new_issue" && (await issue.create.count()) === 1,
    };
    const current = page.url();
    if (
      routeOf(current) === route &&
      repositoryAt(current) === facts.repository_route &&
      isDeepStrictEqual(issuePageAt(current), issuePage)
    )
      return facts;
  } catch {
    throw Error("GitHub account and navigation indicators could not be read.");
  }
  throw Error("The selected GitHub tab changed during observation.");
}

async function waitForList(page) {
  const deadline = Date.now() + navigationTimeout;
  try {
    await page.waitForURL((url) => routeOf(url.href) === "repositories", {
      waitUntil: "commit",
      timeout: navigationTimeout,
    });
    const list = repositoryList(page);
    for (const marker of [list.mine, list.search]) {
      await marker.first().waitFor({
        state: "visible",
        timeout: Math.max(1, deadline - Date.now()),
      });
    }
  } catch (error) {
    // Rust verifies the final route, account and rendered list even on timeout.
    if (error?.name !== "TimeoutError")
      throw Error("Could not observe the GitHub repositories page.");
  }
}

async function openRepository(page, x, parameter) {
  // Rust authorizes the command and its parameter. Validate the string before interpolating it into CSS.
  const slug = repositorySlug(parameter);
  if (!slug) throw Error("Enter a repository as owner/name.");
  await page.bringToFront();
  const main = page.getByRole("main");
  const link = main
    .getByRole("link")
    .and(
      page.locator(
        "html:not(:has(base[href], base[target])) a" +
          `:is([href="/${slug}" i], [href="${origin}/${slug}" i])` +
          ':is(:not([target]), [target=""], [target="_self" i]):not([download])',
      ),
    )
    .filter({ visible: true });

  if ((await link.count()) === 0) {
    const search = main
      .getByPlaceholder("Search repositories", { exact: true })
      .and(page.locator("input"))
      .filter({ visible: true });
    if ((await search.count()) !== 1)
      throw Error("The repository filter is unavailable.");
    // GitHub filters by repository name. The owner and name must still both match the resulting link.
    await x.fill(search, slug.split("/")[1]);
    if ((await link.count()) === 0) await x.press(search, "Enter");
    try {
      await link
        .first()
        .waitFor({ state: "visible", timeout: navigationTimeout });
    } catch (error) {
      if (error?.name !== "TimeoutError") throw error;
      throw Error("The requested repository was not found in the list.");
    }
  }
  if ((await link.count()) !== 1)
    throw Error("The repository link is ambiguous.");
  await x.click(link);

  // The after-observation and Rust verifier decide success from both identity witnesses and the account.
  const deadline = Date.now() + navigationTimeout;
  try {
    await page.waitForURL((url) => routeOf(url.href) !== "repositories", {
      waitUntil: "commit",
      timeout: navigationTimeout,
    });
    if (repositoryAt(page.url()) === slug) {
      await page
        .locator(repositoryMetadata + '[content="' + slug + '" i]')
        .first()
        .waitFor({
          state: "attached",
          timeout: Math.max(1, deadline - Date.now()),
        });
    }
  } catch (error) {
    if (error?.name !== "TimeoutError")
      throw Error("Could not observe the selected repository page.");
  }
}

async function waitForIssuePage(page, route, repository, markers) {
  const deadline = Date.now() + navigationTimeout;
  try {
    await page.waitForURL((url) => issuePageIs(url.href, route, repository), {
      waitUntil: "commit",
      timeout: navigationTimeout,
    });
    for (const marker of markers)
      await marker.first().waitFor({
        state: "visible",
        timeout: Math.max(1, deadline - Date.now()),
      });
  } catch (error) {
    // Rust verifies the final route, repository, account and controls on timeout.
    if (error?.name !== "TimeoutError")
      throw Error("Could not observe the GitHub issue page.");
  }
}

async function waitVisible(locator, timeout) {
  try {
    await locator.first().waitFor({ state: "visible", timeout });
  } catch (error) {
    // The caller checks what was rendered.
    if (error?.name !== "TimeoutError") throw error;
  }
}

// Loads an issue page fresh and reads its repository, title and author.
async function readIssuePage(tab, repository, number, expectedAccount) {
  const address = new URL(`/${repository}/issues/${number}`, origin).href;
  await tab.goto(address, {
    waitUntil: "domcontentloaded",
    timeout: navigationTimeout,
  });
  const deadline = Date.now() + navigationTimeout;
  for (const marker of [issueTitles, issueAuthors])
    await waitVisible(
      tab.locator(marker).filter({ visible: true }),
      Math.max(1, deadline - Date.now()),
    );
  const expected = { route: "issue", repository, number };
  if (!isDeepStrictEqual(issuePageAt(tab.url()), expected)) return null;
  const page = {
    marker: await readRepositoryMarker(tab),
    title: await readIssueTitle(tab),
    author: await textIdentity(tab.locator(issueAuthors), expectedAccount),
  };
  // The tab must not have moved while it was read.
  return isDeepStrictEqual(issuePageAt(tab.url()), expected) ? page : null;
}

// The repository's issues list with this adapter's query, however GitHub
// encodes it in the address.
function listShown(address, repository) {
  const query = URL.parse(address)?.searchParams.get("q");
  return (
    issuePageIs(address, "issues", repository) &&
    query?.trim().split(/\s+/).join(" ") === listQuery
  );
}

// Loads the repository's issues list, all states and newest first, and reads
// each row's number, title and author. Null when the list cannot be trusted.
async function readIssueList(tab, repository, expectedAccount) {
  const address = new URL(`/${repository}/issues`, origin);
  address.search = new URLSearchParams({ q: listQuery }).toString();
  await tab.goto(address.href, {
    waitUntil: "domcontentloaded",
    timeout: navigationTimeout,
  });
  await waitVisible(
    tab.locator(listTitleLinks + ", " + emptyList).filter({ visible: true }),
    listRenderTimeout,
  );
  if (
    !listShown(tab.url(), repository) ||
    (await readRepositoryMarker(tab)) !== repository
  )
    return null;
  const rows = new Map();
  for (const link of await tab
    .locator(listTitleLinks)
    .filter({ visible: true })
    .all()) {
    const href = await link.getAttribute("href", { timeout: indicatorTimeout });
    const shown = issuePageAt(URL.parse(href ?? "", origin)?.href);
    if (shown?.route !== "issue" || shown.repository !== repository)
      return null;
    const row = {
      title:
        (await link.textContent({ timeout: indicatorTimeout }))?.trim() ?? "",
      author: await textIdentity(
        link.locator(listRow).locator(listAuthors),
        expectedAccount,
      ),
    };
    const known = rows.get(shown.number);
    if (known && !isDeepStrictEqual(known, row)) return null;
    rows.set(shown.number, row);
  }
  // A list with neither a recognized row nor the empty state was not read.
  if (
    !rows.size &&
    !(await tab.locator(emptyList).filter({ visible: true }).count())
  )
    return null;
  const more =
    (await tab.locator(nextListPage).filter({ visible: true }).count()) > 0;
  return listShown(tab.url(), repository) ? { rows, more } : null;
}

export function createProject() {
  const login = process.env.DAEDLO_GITHUB_LOGIN?.trim();
  if (!validLogin(login))
    throw Error("Set DAEDLO_GITHUB_LOGIN to the expected GitHub username.");
  const expectedAccount = login.toLowerCase();
  // Rust reports a missing or invalid value; issue actions stay unavailable.
  const testRepository =
    process.env.DAEDLO_GITHUB_TEST_REPOSITORY?.trim() || null;
  const testSlug = repositorySlug(testRepository);
  const executable =
    process.platform === "win32"
      ? "daedlo-github-model.exe"
      : "daedlo-github-model";
  return {
    url: home,
    enginePath: fileURLToPath(
      new URL("./engine/target/debug/" + executable, import.meta.url),
    ),
    createAdapter({ page, context = page.context() }) {
      if (routeOf(page.url()) === "unsupported") {
        const tabs = context
          .pages()
          .filter((tab) => !tab.isClosed() && isGitHub(URL.parse(tab.url())));
        const choices = tabs.flatMap((tab, index) =>
          routeOf(tab.url()) !== "unsupported" ? [index + 1] : [],
        );
        throw Error(
          "Select the GitHub homepage, repositories list, a repository or its issues. Matching tab numbers: " +
            (choices.join(", ") || "none"),
        );
      }
      const facts = () => readFacts(page, expectedAccount, testRepository);
      const requireTestRepository = () => {
        if (!testSlug)
          throw Error(
            "Set DAEDLO_GITHUB_TEST_REPOSITORY to owner/name of your private test repository.",
          );
        return testSlug;
      };
      // Readback reads GitHub's own pages in separate tabs of this browser
      // context. Tabs that fail to close are kept and closed later.
      const readbackTabs = new Set();
      async function closeReadbackTabs() {
        for (const tab of readbackTabs) {
          try {
            await tab.close();
            readbackTabs.delete(tab);
          } catch {}
        }
        if (readbackTabs.size)
          throw Error("A GitHub readback tab could not be closed.");
      }
      async function inReadbackTab(read) {
        const tab = await context.newPage();
        readbackTabs.add(tab);
        try {
          return await read(tab);
        } finally {
          try {
            await tab.close();
            readbackTabs.delete(tab);
          } catch {}
          // Show the flow's tab again; this only changes focus.
          await page.bringToFront().catch(() => {});
        }
      }
      // Per-run issue evidence.
      let run = { title: null, baseline: null, dispatched: false };
      let confirmed = false;
      async function readback(after) {
        const shown = after.facts;
        const number =
          shown.issue_route === testSlug && shown.repository_marker === testSlug
            ? shown.issue_number
            : null;
        if (!testSlug || run.baseline === null || !Number.isSafeInteger(number))
          return {};
        return inReadbackTab(async (tab) => {
          const issue = await readIssuePage(
            tab,
            testSlug,
            number,
            expectedAccount,
          );
          const pageAgrees =
            issue?.marker === testSlug &&
            issue.title === run.title &&
            issue.author === "expected";
          let list;
          for (let attempt = 1; ; attempt++) {
            list = await readIssueList(tab, testSlug, expectedAccount);
            if (!list) return {};
            if (list.rows.has(number) || attempt === listAttempts) break;
            await delay(listInterval);
          }
          // Every listed issue newer than the baseline must be on this page.
          if (
            list.more &&
            ![...list.rows.keys()].some((listed) => listed <= run.baseline)
          )
            return {};
          const newer = [...list.rows].filter(
            ([listed, row]) => listed > run.baseline && row.title === run.title,
          );
          // A same-title row whose author cannot be read could be a duplicate.
          if (
            newer.some(
              ([, row]) => !["expected", "different"].includes(row.author),
            )
          )
            return {};
          const matches = newer.filter(([, row]) => row.author === "expected");
          const listed = matches.length === 1 ? matches[0][0] : null;
          confirmed = pageAgrees && listed === number;
          return { count: matches.length, matching: confirmed, number: listed };
        });
      }
      return {
        model: { id: "github_session_check", version: "4" },
        async beginRun() {
          // Retry a retained readback tab before a new run.
          await closeReadbackTabs();
          run = { title: null, baseline: null, dispatched: false };
          confirmed = false;
        },
        endRun: closeReadbackTabs,
        close: closeReadbackTabs,
        observe: async () => ({
          connected: true,
          session: "github-home",
          facts: await facts(),
        }),
        async evidence(command, _before, after) {
          if (command !== "create_issue" || !run.dispatched) return {};
          try {
            return await readback(after);
          } catch {
            // A page that fails to load or read leaves the readback unavailable.
            return {};
          }
        },
        // Only Create issue writes. Navigation never claims an effect.
        effectStatus: () => ({
          status: confirmed
            ? "saved"
            : run.dispatched
              ? "uncertain"
              : "not_attempted",
        }),
        handlers: {
          open_repository: ({ repository }, x) =>
            openRepository(page, x, repository),
          verify_account: async () => {
            await facts();
          },
          open_all_repositories: async (_params, x) => {
            // Chrome can pause animation frames needed for click actionability on a background tab.
            await page.bringToFront();
            await x.click(navigationControls(page).link);
            await waitForList(page);
          },
          // Rust authorizes each step against the configured private repository.
          open_issues: async (_params, x) => {
            const repository = requireTestRepository();
            const controls = issueControls(page, repository);
            await page.bringToFront();
            await x.click(controls.issues);
            await waitForIssuePage(page, "issues", repository, [
              controls.newIssue,
            ]);
          },
          open_new_issue: async (_params, x) => {
            const repository = requireTestRepository();
            const controls = issueControls(page, repository);
            await page.bringToFront();
            // GitHub's new-issue page: clicking New issue opens a dialog instead.
            const form = new URL(`/${repository}/issues/new`, home).href;
            await x.effect(() =>
              page.goto(form, {
                waitUntil: "commit",
                timeout: navigationTimeout,
              }),
            );
            await waitForIssuePage(page, "new_issue", repository, [
              controls.title,
              controls.create,
            ]);
          },
          create_issue: async ({ title }, x) => {
            const repository = requireTestRepository();
            // Rust has already refused a blank title; GitHub stores it trimmed.
            const value = typeof title === "string" ? title.trim() : "";
            if (!value) throw Error("Enter an issue title.");
            // The newest listed issue before anything is typed. Without it a
            // new issue cannot be told apart from older ones, so do not create one.
            const list = await inReadbackTab((tab) =>
              readIssueList(tab, repository, expectedAccount),
            ).catch(() => null);
            if (!list) {
              x.recordFailure({
                check: "issues_list_before_create",
                label: "GitHub's issues list could not be read before creating",
                write: "not_dispatched",
              });
              throw Error("GitHub's issues list could not be read.");
            }
            run.baseline = Math.max(0, ...list.rows.keys());
            const controls = issueControls(page, repository);
            await page.bringToFront();
            await x.fill(controls.title, value);
            run.title = value;
            // Set before the click: a click that fails may still have submitted.
            run.dispatched = true;
            await x.click(controls.create);
            await waitForIssuePage(page, "issue", repository, [
              controls.issueTitle,
            ]);
          },
        },
      };
    },
  };
}
