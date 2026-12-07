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
async function fixture(homeDocument, destination, exercise) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  let session;
  try {
    let visits = 0;
    await context.route("**/*", (route) => {
      switch (route.request().url()) {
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
    await page.goto(project.url);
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

try {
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
