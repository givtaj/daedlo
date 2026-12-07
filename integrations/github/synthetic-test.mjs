import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createDriverSession } from "../../packages/runtime/src/index.mjs";
import { createProject } from "./project.mjs";

const fixtureLogin = "daedlo-fixture-account";
delete process.env.DAEDLO_GITHUB_LOGIN;
assert.throws(
  createProject,
  /DAEDLO_GITHUB_LOGIN/,
  "An expected GitHub login is required",
);
for (const invalid of [" ", "not/a/login", "a--b", "x".repeat(40)]) {
  process.env.DAEDLO_GITHUB_LOGIN = invalid;
  assert.throws(createProject, /DAEDLO_GITHUB_LOGIN/, "Invalid expected login");
}
process.env.DAEDLO_GITHUB_LOGIN = fixtureLogin.toUpperCase();
const project = createProject();
const action = "open_all_repositories";
const repositories = new URL("/repos", project.url).href;
const meta = (name) => '<meta name="user-login" content="' + name + '">';
const menu = (name) =>
  '<header><button aria-label="Open user navigation menu"><img alt="@' +
  name +
  '"></button></header>';
const signedOut = '<header><a href="/login">Sign in</a></header>';
const link = '<a href="/repos">All repositories</a>';
const myRepositories = '<a href="/repos">My repositories</a>';
const filter = '<input placeholder="Find a repository...">';
const privateFixture = "synthetic-private-repository-name";
function html(head, body) {
  return (
    "<!doctype html><html><head>" +
    head +
    "</head><body>" +
    body +
    "</body></html>"
  );
}
const browser = await chromium.launch();
async function fixture(homeDocument, destination, exercise, options = {}) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  let session;
  try {
    let visits = 0;
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (options.repositoryPages?.has(url))
        return route.fulfill(options.repositoryPages.get(url));
      switch (url) {
        case project.url:
          return route.fulfill({
            contentType: "text/html",
            body: homeDocument,
          });
        case repositories:
          visits++;
          return route.fulfill(destination);
        case new URL("/unexpected", project.url).href:
          return route.fulfill({
            contentType: "text/html",
            body: html(meta(fixtureLogin), myRepositories + filter),
          });
        default:
          return route.abort();
      }
    });
    const page = await context.newPage();
    await page.goto(options.start ?? project.url);
    session = await createDriverSession({
      page,
      context,
      enginePath: project.enginePath,
      adapter: project.createAdapter({ page, context }),
    });
    await exercise(session, page, () => visits);
  } finally {
    try {
      await session?.close();
    } finally {
      await context.close();
    }
  }
}
const landing = (body, handle = fixtureLogin) => ({
  contentType: "text/html",
  body: html(meta(handle), body),
});
const valid = landing(
  myRepositories + filter + "<p>" + privateFixture + "</p>",
);

const repositoryAction = "open_repository";
const repositoryFilter = '<input placeholder="Search repositories">';
const requestedRepo = "fixture-org/sample-project";
const otherRepo = "another-org/sample-project";
const repoLink = (slug) => '<a href="/' + slug + '">' + slug + "</a>";
const repoPage = (slug, account = fixtureLogin) => ({
  contentType: "text/html",
  body: html(
    meta(account) +
      '<meta name="octolytics-dimension-repository_nwo" content="' +
      slug +
      '">',
    "<main>Repository</main>",
  ),
});
function repositoryFixture(
  content,
  exercise,
  {
    response = repoPage(requestedRepo),
    account = fixtureLogin,
    otherResponse = repoPage(otherRepo),
  } = {},
) {
  const repositoryPages = new Map([
    [new URL("/" + requestedRepo, project.url).href, response],
    [new URL("/" + otherRepo, project.url).href, otherResponse],
  ]);
  return fixture(
    html(meta(account), link),
    landing(content, account),
    exercise,
    {
      start: repositories,
      repositoryPages,
    },
  );
}
async function checkExactRepository() {
  const list =
    "<main>" +
    myRepositories +
    repositoryFilter +
    repoLink(otherRepo) +
    repoLink(requestedRepo) +
    "</main>";
  await repositoryFixture(list, async (session, page) => {
    const panel = await page.context().newPage();
    await panel.bringToFront();
    const order = [];
    const foreground = page.bringToFront.bind(page);
    page.bringToFront = async () => {
      await foreground();
      order.push("foreground");
    };
    await page.exposeFunction("recordClick", () => order.push("clicked"));
    await page
      .getByRole("link", { name: requestedRepo, exact: true })
      .evaluate((node) =>
        node.addEventListener("click", (event) => {
          if (event.isTrusted) window.recordClick();
        }),
      );
    const before = await session.snapshot();
    assert.equal(
      before.commands.find((c) => c.id === repositoryAction)?.enabled,
      true,
      "A signed-in repositories list offers Open repository",
    );
    const result = await session.execute(
      repositoryAction,
      { repository: requestedRepo.toUpperCase() },
      before.revision,
    );
    assert.equal(result.outcome?.kind, "success", result.error_code);
    assert.deepEqual(order, ["foreground", "clicked"]);
    assert.equal(
      page.url(),
      new URL("/" + requestedRepo, project.url).href,
      "The exact owner/name wins",
    );
    const evidence = JSON.stringify([
      result,
      await session.snapshot(),
    ]).toLowerCase();
    assert.equal(evidence.includes(requestedRepo), false);
    assert.equal(evidence.includes(otherRepo), false);
  });
}

async function checkRepositoryFilter(requiresSubmission) {
  const script = `<script>
    const search = document.querySelector("main input");
    function applyFilter() {
      history.replaceState(null, "", "/repos?q=" + encodeURIComponent(search.value));
      document.getElementById("match").hidden = search.value !== "sample-project";
    }
    search.form.addEventListener("submit", event => {
      event.preventDefault();
      if (event.isTrusted) applyFilter();
    });
    if (!${requiresSubmission}) search.addEventListener("input", applyFilter);
  </script>`;
  const content =
    repoLink(requestedRepo) +
    "<main>" +
    myRepositories +
    "<form>" +
    repositoryFilter +
    "</form>" +
    repoLink(otherRepo) +
    '<span id="match" hidden>' +
    repoLink(requestedRepo) +
    "</span></main>" +
    script;
  await repositoryFixture(content, async (session, page) => {
    let submits = 0;
    await page.exposeFunction("recordSubmission", () => {
      submits++;
    });
    await page.locator("form").evaluate((form) =>
      form.addEventListener("submit", (event) => {
        if (event.isTrusted) window.recordSubmission();
      }),
    );
    const before = await session.snapshot();
    const result = await session.execute(
      repositoryAction,
      { repository: requestedRepo },
      before.revision,
    );
    assert.equal(
      result.outcome?.kind,
      "success",
      requiresSubmission
        ? "A repository search that requires Enter must open the exact result"
        : result.error_code,
    );
    assert.equal(submits, requiresSubmission ? 1 : 0);
    assert.equal(page.url(), new URL("/" + requestedRepo, project.url).href);
  });
}
async function checkRepositoryFailures() {
  const listWith = (rows) =>
    "<main>" + myRepositories + repositoryFilter + rows + "</main>";
  for (const [name, content, options, expected, staysOnList] of [
    [
      "wrong account before click",
      listWith(repoLink(requestedRepo)),
      { account: "other-account" },
      undefined,
      true,
    ],
    [
      "ambiguous match",
      listWith(repoLink(requestedRepo) + repoLink(requestedRepo)),
      {},
      undefined,
      true,
    ],
    [
      "missing match",
      repoLink(requestedRepo) + listWith(repoLink(otherRepo)),
      {},
      undefined,
      true,
    ],
    [
      "changed account on arrival",
      listWith(repoLink(requestedRepo)),
      { response: repoPage(requestedRepo, "other-account") },
      "validation",
      false,
    ],
    [
      "different repository metadata",
      listWith(repoLink(requestedRepo)),
      { response: repoPage(otherRepo) },
      "unknown",
      false,
    ],
    [
      "correct metadata on wrong route",
      listWith(repoLink(requestedRepo)),
      {
        response: { status: 302, headers: { location: "/" + otherRepo } },
        otherResponse: repoPage(requestedRepo),
      },
      "unknown",
      false,
    ],
  ]) {
    await repositoryFixture(
      content,
      async (session, page) => {
        const before = await session.snapshot();
        const result = await session.execute(
          repositoryAction,
          { repository: requestedRepo },
          before.revision,
        );
        assert.equal(result.outcome?.kind, expected, name);
        if (!expected) assert.equal(result.ok, false, name);
        if (staysOnList)
          assert.equal(new URL(page.url()).pathname, "/repos", name);
        if (name === "correct metadata on wrong route")
          assert.equal(new URL(page.url()).pathname, "/" + otherRepo, name);
        if (name === "wrong account before click")
          assert.equal(result.effect.status, "not_attempted", name);
      },
      options,
    );
  }
}

try {
  await checkExactRepository();
  await checkRepositoryFilter(true);
  await checkRepositoryFilter(false);
  await checkRepositoryFailures();
  console.log(
    "PASS exact repository navigation, search, source guards and destination checks",
  );
  await fixture(
    html(meta(fixtureLogin), link),
    valid,
    async (session, page, visits) => {
      const panel = await page.context().newPage();
      await panel.bringToFront();
      const order = [];
      const bringToFront = page.bringToFront.bind(page);
      page.bringToFront = async () => {
        await bringToFront();
        order.push("target foregrounded");
      };
      // Observe the browser's trusted click independently of the handler and the resulting route.
      await page.exposeFunction("recordRepositoryClick", () =>
        order.push("trusted link clicked"),
      );
      await page
        .getByRole("link", { name: "All repositories" })
        .evaluate((node) => {
          node.addEventListener("click", (event) => {
            if (event.isTrusted) window.recordRepositoryClick();
          });
        });
      const before = await session.snapshot();
      assert.equal(
        (await session.execute("verify_account", {}, before.revision)).outcome
          .kind,
        "success",
      );
      assert.deepEqual(
        order,
        [],
        "Reading identity leaves the foreground tab alone",
      );
      const opened = await session.execute(action, {}, before.revision);
      assert.deepEqual(
        order,
        ["target foregrounded", "trusted link clicked"],
        "Opening repositories from the panel foregrounds the selected GitHub tab before its click",
      );
      assert.equal(opened.outcome?.kind, "success", opened.error_code);
      assert.equal(page.url(), repositories);
      assert.equal(visits(), 1);
    },
  );
  console.log("PASS foreground GitHub before clicking from another tab");

  for (const [name, head, body, state, kind] of [
    [
      "metadata and menu",
      meta(fixtureLogin),
      menu(fixtureLogin),
      "github.signed_in_as_expected",
      "success",
    ],
    [
      "metadata only",
      meta(fixtureLogin.toUpperCase()),
      "",
      "github.signed_in_as_expected",
      "success",
    ],
    [
      "menu only",
      "",
      menu(fixtureLogin),
      "github.signed_in_as_expected",
      "success",
    ],
    [
      "different account",
      meta("somebody-else"),
      "<p>" + fixtureLogin + "</p>",
      "github.different_account",
      "validation",
    ],
    [
      "public mention",
      "",
      "<p>@" + fixtureLogin + "</p>",
      "github.unverified",
      "unknown",
    ],
    [
      "signed out",
      "",
      signedOut + "<p>" + fixtureLogin + "</p>",
      "github.signed_out",
      "validation",
    ],
    [
      "identity conflict",
      meta(fixtureLogin),
      menu("other-user"),
      "github.unverified",
      "unknown",
    ],
    [
      "sign-in conflict",
      meta(fixtureLogin),
      signedOut,
      "github.unverified",
      "unknown",
    ],
  ]) {
    await fixture(html(head, body), valid, async (session, _, visits) => {
      const before = await session.snapshot();
      assert.equal(before.state.id, state, name);
      const result = await session.execute(
        "verify_account",
        {},
        before.revision,
      );
      assert.equal(result.outcome.kind, kind, name);
      assert.equal(result.effect.status, "not_attempted", name);
      assert.equal(visits(), 0, name);
    });
  }
  console.log("PASS eight existing account observations and verification");

  await fixture(
    html(meta(fixtureLogin), link),
    valid,
    async (session, page, visits) => {
      const before = await session.snapshot();
      assert.equal(before.commands.find((c) => c.id === action)?.enabled, true);
      const result = await session.execute(action, {}, before.revision);
      assert.equal(result.outcome?.kind, "success", result.error_code);
      assert.equal(page.url(), repositories);
      assert.equal(
        await page.getByText(privateFixture, { exact: true }).isVisible(),
        true,
      );
      const after = await session.snapshot();
      assert.equal(after.state.id, "github.signed_in_as_expected");
      assert.equal(after.commands.find((c) => c.id === action)?.enabled, false);
      const panelEvidence = JSON.stringify([result, after]);
      assert.equal(panelEvidence.includes(privateFixture), false);
      assert.equal(panelEvidence.toLowerCase().includes(fixtureLogin), false);
      assert.equal(visits(), 1);
    },
  );
  console.log(
    "PASS guarded same-tab click and verified repository-list outcome",
  );

  for (const [name, head, body] of [
    ["wrong identity", meta("different-account"), link],
    ["unknown identity", "", link],
    ["missing link", meta(fixtureLogin), "All repositories"],
    ["ambiguous link", meta(fixtureLogin), link + link],
    [
      "wrong href",
      meta(fixtureLogin),
      '<a href="/unexpected">All repositories</a>',
    ],
    ["hidden link", meta(fixtureLogin), "<div hidden>" + link + "</div>"],
    [
      "new tab",
      meta(fixtureLogin),
      '<a href="/repos" target="_blank">All repositories</a>',
    ],
  ]) {
    await fixture(html(head, body), valid, async (session, page, visits) => {
      const before = await session.snapshot();
      assert.equal(
        before.commands.find((c) => c.id === action)?.enabled,
        false,
        name,
      );
      const result = await session.execute(action, {}, before.revision);
      assert.equal(result.effect.status, "not_attempted", name);
      assert.equal(result.ok, false, name);
      assert.equal(visits(), 0, name);
      assert.equal(page.url(), project.url, name);
    });
  }
  console.log("PASS account and source control guards");

  for (const [name, destination, kind] of [
    ["missing input", landing(myRepositories), "unknown"],
    ["missing link", landing(filter), "unknown"],
    [
      "different account on arrival",
      landing(myRepositories + filter, "other-account"),
      "validation",
    ],
    [
      "unexpected path with list controls",
      landing('<script>location.replace("/unexpected")</script>'),
      undefined,
    ],
  ]) {
    await fixture(
      html(meta(fixtureLogin), link),
      destination,
      async (session, page, visits) => {
        const before = await session.snapshot();
        assert.equal(
          before.commands.find((c) => c.id === action)?.enabled,
          true,
          name,
        );
        const result = await session.execute(action, {}, before.revision);
        assert.equal(visits(), 1, name);
        assert.equal(result.outcome?.kind, kind, name);
        if (!kind) {
          assert.equal(result.ok, false, name);
          assert.equal(
            page.url(),
            new URL("/unexpected", project.url).href,
            name,
          );
        }
      },
    );
  }
  console.log(
    "PASS missing destination witnesses, changed account and unexpected route",
  );
} finally {
  await browser.close();
}
