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
  if (url.pathname === "/repos" && !url.search) return "repositories";
  return "unsupported";
}

function validLogin(name) {
  return (
    typeof name === "string" && name.length <= 39 && loginPattern.test(name)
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
  const route = routeOf(page.url());
  if (route === "unsupported")
    throw Error(
      "Open the GitHub homepage or All repositories in the selected tab.",
    );
  const controls = navigationControls(page);
  const list = repositoryList(page);
  try {
    const facts = {
      ...(await readIdentity(page, expectedAccount)),
      home_route: route === "home",
      all_repositories_control:
        route === "home" && (await usableControl(page, controls)),
      repositories_route: route === "repositories",
      repositories_marker:
        route === "repositories" &&
        (await list.mine.count()) > 0 &&
        (await list.search.count()) > 0,
    };
    if (routeOf(page.url()) === route) return facts;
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
          "Select the GitHub homepage or All repositories. Matching tab numbers: " +
            (choices.join(", ") || "none"),
        );
      }
      return {
        model: { id: "github_session_check", version: "2" },
        observe: async () => ({
          connected: true,
          session: "github-home",
          facts: await readFacts(page, expectedAccount),
        }),
        handlers: {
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
