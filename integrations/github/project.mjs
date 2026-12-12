import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const home = "https://github.com/";
const origin = new URL(home).origin;
const loginPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const indicatorTimeout = 1_500;
const navigationTimeout = 10_000;
const defaultApi = "https://api.github.com";
const readbackTimeout = 10_000;
// GitHub may list a new issue a moment after its page opens.
const readbackAttempts = 3;
const readbackInterval = 1_000;
// GitHub reports whole seconds; allow for clock skew against this computer.
const clockTolerance = 30_000;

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

async function readRepositoryMarker(page) {
  const marker = page.locator(repositoryMetadata);
  if ((await marker.count()) !== 1) return null;
  return repositorySlug(
    await marker.getAttribute("content", { timeout: indicatorTimeout }),
  );
}

const visibilityMetadata =
  'head meta[name="octolytics-dimension-repository_public"]';
// GitHub's visibility label sits beside the repository name on its Code page.
const visibilityLabels =
  ':is(#repo-title-component, :has(> [itemprop="name"])) > .Label';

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

// Exact same-tab GitHub links; slugs are validated before interpolation.
function sameTabLink(page, name, paths) {
  const hrefs = paths
    .flatMap((path) => [`[href="${path}" i]`, `[href="${origin}${path}" i]`])
    .join(", ");
  return page
    .getByRole("link", { name })
    .and(
      page.locator(
        "html:not(:has(base[href], base[target])) a" +
          `:is(${hrefs})` +
          ':is(:not([target]), [target=""], [target="_self" i]):not([download])',
      ),
    )
    .filter({ visible: true });
}

function issueControls(page, repository) {
  return {
    issues: sameTabLink(page, /^Issues\b/, [`/${repository}/issues`]),
    newIssue: sameTabLink(page, /^New issue$/, [
      `/${repository}/issues/new`,
      `/${repository}/issues/new/choose`,
    ]),
    title: page
      .getByRole("textbox", { name: /^(add a )?title\b/i })
      .filter({ visible: true }),
    create: page
      .getByRole("button", { name: /^(create|submit new issue)$/i })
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

function apiOrigin(value) {
  const url = URL.parse(value);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url?.hostname);
  if (
    !url ||
    !(url.protocol === "https:" || (url.protocol === "http:" && local)) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error("The GitHub API address must be an https origin.");
  return url.origin;
}

// Lists this account's issues in the test repository without following redirects,
// so the token is only ever sent to the configured API origin.
async function listIssues(api, repository, login, since, token) {
  const url = new URL(`/repos/${repository}/issues`, api);
  url.search = new URLSearchParams({
    state: "all",
    creator: login,
    since: new Date(since).toISOString(),
    sort: "created",
    direction: "desc",
    per_page: "100",
  }).toString();
  const response = await fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "user-agent": "daedlo-github-readback",
      "x-github-api-version": "2022-11-28",
    },
    redirect: "error",
    signal: AbortSignal.timeout(readbackTimeout),
  });
  if (!response.ok) return null;
  const issues = await response.json();
  return Array.isArray(issues) ? issues : null;
}

export function createProject({ githubApi = defaultApi } = {}) {
  const login = process.env.DAEDLO_GITHUB_LOGIN?.trim();
  if (!validLogin(login))
    throw Error("Set DAEDLO_GITHUB_LOGIN to the expected GitHub username.");
  const expectedAccount = login.toLowerCase();
  const api = apiOrigin(githubApi);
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
      // Per-run issue evidence. The token is read when needed and never stored.
      let run = { startedAt: 0, title: null, dispatched: false };
      let confirmed = false;
      async function readback(after) {
        const token = process.env.DAEDLO_GITHUB_TOKEN?.trim();
        if (!token || !testSlug) return {};
        const shown = after.facts;
        let count = 0;
        let number = null;
        for (let attempt = 1; attempt <= readbackAttempts; attempt++) {
          const issues = await listIssues(
            api,
            testSlug,
            expectedAccount,
            run.startedAt - clockTolerance,
            token,
          );
          if (!issues) return {};
          const matches = issues.filter(
            (issue) =>
              issue &&
              !issue.pull_request &&
              issue.title === run.title &&
              typeof issue.user?.login === "string" &&
              issue.user.login.toLowerCase() === expectedAccount &&
              Date.parse(issue.created_at) >= run.startedAt - clockTolerance,
          );
          count = matches.length;
          number =
            count === 1 && Number.isSafeInteger(matches[0].number)
              ? matches[0].number
              : null;
          if (count > 0 || attempt === readbackAttempts) break;
          await delay(readbackInterval);
        }
        confirmed =
          number !== null &&
          number === shown.issue_number &&
          shown.issue_route === testSlug &&
          shown.repository_marker === testSlug &&
          shown.issue_title === run.title;
        return { count, matching: confirmed, number };
      }
      return {
        model: { id: "github_session_check", version: "4" },
        beginRun() {
          run = { startedAt: Date.now(), title: null, dispatched: false };
          confirmed = false;
        },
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
            // Network and API failures leave the readback unavailable.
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
            await x.click(controls.newIssue);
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
