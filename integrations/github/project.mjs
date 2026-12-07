import { fileURLToPath } from "node:url";

const home = "https://github.com/";
const origin = new URL(home).origin;
const loginPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const indicatorTimeout = 1_500;
const navigationTimeout = 10_000;

function isGitHub(url) {
  return url?.origin === origin && !url.username && !url.password;
}

function routeOf(address) {
  const url = URL.parse(address);
  if (!isGitHub(url)) return "unsupported";
  if (url.pathname === "/") return "home";
  if (url.pathname === "/repos") return "repositories";
  if (repositoryAt(address)) return "repository";
  return "unsupported";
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

const repositoryMetadata =
  'head meta[name="octolytics-dimension-repository_nwo"]';

async function readRepositoryMarker(page) {
  const marker = page.locator(repositoryMetadata);
  if ((await marker.count()) !== 1) return null;
  return repositorySlug(
    await marker.getAttribute("content", { timeout: indicatorTimeout }),
  );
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

async function readFacts(page, expectedAccount) {
  const address = page.url();
  const route = routeOf(address);
  if (route === "unsupported")
    throw Error(
      "Open the GitHub homepage, repositories list or a repository in the selected tab.",
    );
  const controls = navigationControls(page);
  const list = repositoryList(page);
  try {
    const facts = {
      ...(await readIdentity(page, expectedAccount)),
      repository_route: repositoryAt(address),
      repository_marker:
        route === "repository" ? await readRepositoryMarker(page) : null,
      home_route: route === "home",
      all_repositories_control:
        route === "home" && (await usableControl(page, controls)),
      repositories_route: route === "repositories",
      repositories_marker:
        route === "repositories" &&
        (await list.mine.count()) > 0 &&
        (await list.search.count()) > 0,
    };
    const current = page.url();
    if (
      routeOf(current) === route &&
      repositoryAt(current) === facts.repository_route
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

export function createProject() {
  const login = process.env.DAEDLO_GITHUB_LOGIN?.trim();
  if (!validLogin(login))
    throw Error("Set DAEDLO_GITHUB_LOGIN to the expected GitHub username.");
  const expectedAccount = login.toLowerCase();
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
          "Select the GitHub homepage, repositories list or a repository. Matching tab numbers: " +
            (choices.join(", ") || "none"),
        );
      }
      return {
        model: { id: "github_session_check", version: "3" },
        observe: async () => ({
          connected: true,
          session: "github-home",
          facts: await readFacts(page, expectedAccount),
        }),
        handlers: {
          open_repository: ({ repository }, x) =>
            openRepository(page, x, repository),
          verify_account: async () => {
            await readFacts(page, expectedAccount);
          },
          open_all_repositories: async (_params, x) => {
            // Chrome can pause animation frames needed for click actionability on a background tab.
            await page.bringToFront();
            await x.click(navigationControls(page).link);
            await waitForList(page);
          },
        },
      };
    },
  };
}
