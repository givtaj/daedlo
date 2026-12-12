import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createServer as createSocketServer } from "node:net";
import { chromium } from "playwright";
import { createDriverSession } from "../../packages/runtime/src/index.mjs";
import { createProject } from "./project.mjs";

const fixtureLogin = "daedlo-fixture-account";
delete process.env.DAEDLO_GITHUB_LOGIN;
// Never let a developer's own repository or token reach these fixtures.
delete process.env.DAEDLO_GITHUB_TEST_REPOSITORY;
delete process.env.DAEDLO_GITHUB_TOKEN;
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
// Keep every browser request offline. Playwright does not route the target of a
// fulfilled redirect, so anything that escapes routing must fail here instead
// of reaching the real GitHub.
const offline = createSocketServer((socket) => socket.destroy());
offline.listen(0, "127.0.0.1");
await once(offline, "listening");
const browser = await chromium.launch({
  proxy: { server: "http://127.0.0.1:" + offline.address().port },
});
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
        // A fulfilled redirect would bypass routing. Move after the click is read.
        response: landing(
          '<script>setTimeout(() => location.replace("/' +
            otherRepo +
            '"), 1000)</script>',
        ),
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

// Test issues: synthetic GitHub pages that create issues in memory, and a
// local fake REST API that reads them back with a bearer token.
const testRepo = "fixture-org/private-tests";
const otherTestRepo = "fixture-org/other-tests";
const fakeToken = "fixture-token-" + randomUUID();
const escapeHtml = (value) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );

async function startIssueApi() {
  const api = { issues: new Map(), requests: [], mode: "normal" };
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const match = /^\/repos\/([^/]+\/[^/]+)\/issues$/.exec(url.pathname);
    const authorized = request.headers.authorization === "Bearer " + fakeToken;
    api.requests.push({
      method: request.method,
      repository: match?.[1].toLowerCase(),
      authorized,
      creator: url.searchParams.get("creator"),
      state: url.searchParams.get("state"),
    });
    if (api.mode === "error") {
      response.writeHead(500).end();
      return;
    }
    if (!authorized) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end('{"message":"Bad credentials"}');
      return;
    }
    if (request.method !== "GET" || !match) {
      response.writeHead(404).end();
      return;
    }
    let items = [...(api.issues.get(match[1].toLowerCase()) ?? [])];
    if (api.mode === "duplicate" && items.length)
      items.push({ ...items[0], number: items[0].number + 1 });
    if (api.mode === "other_number")
      items = items.map((issue) => ({ ...issue, number: issue.number + 100 }));
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(items));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  api.origin = "http://127.0.0.1:" + server.address().port;
  api.close = async () => {
    server.close();
    await once(server, "close");
  };
  return api;
}

// The configured value is matched case-insensitively; pass undefined to unset it.
function issueProject(api, ...configured) {
  const repository = configured.length ? configured[0] : testRepo.toUpperCase();
  if (repository === undefined)
    delete process.env.DAEDLO_GITHUB_TEST_REPOSITORY;
  else process.env.DAEDLO_GITHUB_TEST_REPOSITORY = repository;
  return createProject({ githubApi: api.origin });
}

const repositoryPages = (
  repository,
  { account, label, metadata, next = 1 },
) => {
  const head =
    meta(account) +
    '<meta name="octolytics-dimension-repository_nwo" content="' +
    repository +
    '">' +
    (metadata === null
      ? ""
      : '<meta name="octolytics-dimension-repository_public" content="' +
        metadata +
        '">');
  const nav =
    '<nav aria-label="Repository"><a href="/' +
    repository +
    '">Code</a><a href="/' +
    repository +
    '/issues">Issues <span class="Counter">0</span></a></nav>';
  const page = (body) => ({
    contentType: "text/html",
    body: html(head, nav + body),
  });
  return {
    home: page(
      '<div id="repo-title-component"><strong itemprop="name"><a href="/' +
        repository +
        '">' +
        repository.split("/")[1] +
        "</a></strong>" +
        (label ? '<span class="Label">' + label + "</span>" : "") +
        "</div><main>README</main>",
    ),
    issues: page(
      '<main><a href="/' +
        repository +
        '/issues/new">New issue</a><p>No issues yet</p></main>',
    ),
    form: page(
      '<main><h1>Create new issue</h1><form method="post" action="/' +
        repository +
        "/issues/" +
        next +
        '"><label for="title">Add a title</label>' +
        '<input id="title" name="title">' +
        '<textarea aria-label="Add a description" name="body"></textarea>' +
        '<button type="submit">Create</button></form></main>',
    ),
    issue: (issue) =>
      page(
        '<main><h1><bdi data-testid="issue-title">' +
          escapeHtml(issue.title) +
          "</bdi> <span>#" +
          issue.number +
          "</span></h1></main>",
      ),
  };
};

async function issueFixture(api, project, exercise, options = {}) {
  const {
    start = "home",
    repository = testRepo,
    account = fixtureLogin,
    label = "Private",
    metadata = "false",
  } = options;
  const context = await browser.newContext({ serviceWorkers: "block" });
  const posts = [];
  let session;
  try {
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const [, owner, name, section, item, ...extra] = url.pathname.split("/");
      const slug = owner + "/" + name;
      if (
        url.origin !== new URL(project.url).origin ||
        ![testRepo, otherTestRepo].includes(slug) ||
        extra.length
      )
        return route.abort();
      const issues = api.issues.get(slug) ?? [];
      const pages = repositoryPages(slug, {
        account,
        label,
        metadata,
        next: issues.length + 1,
      });
      // The form posts to the next issue's URL: a fulfilled redirect would
      // bypass routing.
      if (request.method() === "POST") {
        if (section !== "issues" || item !== String(issues.length + 1))
          return route.abort();
        const title = new URLSearchParams(request.postData() ?? "").get(
          "title",
        );
        const issue = {
          number: issues.length + 1,
          title: title.trim(),
          user: { login: account },
          created_at: new Date().toISOString(),
        };
        api.issues.set(slug, [...issues, issue]);
        posts.push(slug);
        return route.fulfill(pages.issue(issue));
      }
      if (request.method() !== "GET") return route.abort();
      if (section === undefined) return route.fulfill(pages.home);
      if (section === "issues" && item === undefined)
        return route.fulfill(pages.issues);
      if (section === "issues" && item === "new")
        return route.fulfill(pages.form);
      const issue = issues.find((i) => String(i.number) === item);
      if (section === "issues" && issue)
        return route.fulfill(pages.issue(issue));
      return route.abort();
    });
    const page = await context.newPage();
    const paths = { home: "", issues: "/issues", form: "/issues/new" };
    await page.goto(new URL("/" + repository + paths[start], project.url).href);
    session = await createDriverSession({
      page,
      context,
      enginePath: project.enginePath,
      adapter: project.createAdapter({ page, context }),
    });
    session.setSpeed("fast");
    await exercise(session, page, posts);
  } finally {
    try {
      await session?.close();
    } finally {
      await context.close();
    }
  }
}

const enabled = (snapshot, id) =>
  snapshot.commands.find((c) => c.id === id) ??
  snapshot.recipes.find((r) => r.id === id);

function assertNoPrivateValues(value, name) {
  const text = JSON.stringify(value).toLowerCase();
  assert.equal(text.includes(fakeToken.toLowerCase()), false, name + ": token");
  assert.equal(text.includes(testRepo), false, name + ": repository");
  assert.equal(text.includes(fixtureLogin), false, name + ": login");
}

async function checkTestIssues() {
  const api = await startIssueApi();
  try {
    const project = issueProject(api);

    // Saved: the recipe clicks Issues, New issue and Create, then reads back.
    process.env.DAEDLO_GITHUB_TOKEN = fakeToken;
    await issueFixture(api, project, async (session, page, posts) => {
      const before = await session.snapshot();
      assert.equal(before.state.id, "github.signed_in_as_expected");
      assert.equal(enabled(before, "open_issues").enabled, true);
      assert.equal(enabled(before, "create_test_issue").enabled, true);
      const result = await session.runRecipe(
        "create_test_issue",
        before.revision,
      );
      assert.equal(result.ok, true, result.error);
      assert.equal(result.execution, "completed");
      assert.equal(result.outcome.kind, "success");
      assert.equal(
        result.outcome.label,
        "Exactly one matching issue confirmed",
      );
      assert.equal(result.effect.status, "saved");
      assert.deepEqual(posts, [testRepo]);
      assert.deepEqual(
        api.issues.get(testRepo).map((issue) => issue.title),
        ["Daedlo check"],
      );
      assert.equal(new URL(page.url()).pathname, "/" + testRepo + "/issues/1");
      assert.ok(api.requests.length >= 1);
      for (const request of api.requests) {
        assert.equal(request.authorized, true);
        assert.equal(request.repository, testRepo);
        assert.equal(request.creator, fixtureLogin);
        assert.equal(request.state, "all");
      }
      assertNoPrivateValues(
        [
          result,
          await session.snapshot(),
          session.report({ runId: result.runId }),
          session.report(),
        ],
        "saved recipe",
      );
    });

    // Saved from separate commands; GitHub stores the trimmed title.
    api.requests.length = 0;
    await issueFixture(api, project, async (session, page, posts) => {
      for (const [command, params] of [
        ["open_issues", {}],
        ["open_new_issue", {}],
        ["create_issue", { title: "  Second check  " }],
      ]) {
        const { revision } = await session.snapshot();
        const result = await session.execute(command, params, revision);
        assert.equal(result.outcome?.kind, "success", command);
        assert.equal(
          result.effect.status,
          command === "create_issue" ? "saved" : "not_attempted",
          command,
        );
      }
      assert.equal(posts.length, 1);
      assert.equal(api.issues.get(testRepo).at(-1).title, "Second check");
    });
    console.log(
      "PASS test issue saved through Issues, New issue and Create with one matching readback",
    );

    // An empty title is refused by the model: nothing is typed or clicked.
    for (const title of ["", "   "]) {
      api.requests.length = 0;
      const stored = api.issues.get(testRepo).length;
      await issueFixture(
        api,
        project,
        async (session, page, posts) => {
          const before = await session.snapshot();
          assert.equal(enabled(before, "create_issue").enabled, true);
          const result = await session.execute(
            "create_issue",
            { title },
            before.revision,
          );
          assert.equal(result.ok, false);
          assert.equal(result.execution, "rejected");
          assert.equal(result.error_code, "title_required");
          assert.equal(result.effect.status, "not_attempted");
          assert.deepEqual(posts, []);
          assert.equal(api.issues.get(testRepo).length, stored);
          assert.equal(api.requests.length, 0);
          assert.equal(await page.locator("#title").inputValue(), "");
          assert.equal(
            new URL(page.url()).pathname,
            "/" + testRepo + "/issues/new",
          );
        },
        { start: "form" },
      );
    }
    console.log("PASS empty issue title rejected before any input or write");

    // Guards: wrong repository, public repository and wrong account.
    for (const [name, options, code] of [
      ["wrong repository", { repository: otherTestRepo }, "wrong_repository"],
      [
        "public repository",
        { label: "Public", metadata: "true" },
        "not_private",
      ],
      ["no visibility metadata", { metadata: null }, "not_private"],
      ["wrong account", { account: "other-account" }, "wrong_account"],
    ]) {
      for (const [start, command, params] of [
        ["home", "open_issues", {}],
        ["issues", "open_new_issue", {}],
        ["form", "create_issue", { title: "Daedlo check" }],
      ]) {
        const stored = (api.issues.get(options.repository ?? testRepo) ?? [])
          .length;
        await issueFixture(
          api,
          project,
          async (session, page, posts) => {
            const before = await session.snapshot();
            const address = page.url();
            assert.equal(enabled(before, command).enabled, false, name);
            if (start === "home")
              assert.equal(
                enabled(before, "create_test_issue").enabled,
                false,
                name,
              );
            const result = await session.execute(
              command,
              params,
              before.revision,
            );
            assert.equal(result.execution, "rejected", name);
            assert.equal(result.error_code, code, name + " " + command);
            assert.equal(result.effect.status, "not_attempted", name);
            assert.deepEqual(posts, [], name);
            assert.equal(page.url(), address, name);
            assert.equal(
              (api.issues.get(options.repository ?? testRepo) ?? []).length,
              stored,
              name,
            );
          },
          { ...options, start },
        );
      }
    }
    // On its own page the test repository must show the Private label.
    await issueFixture(
      api,
      project,
      async (session) => {
        const before = await session.snapshot();
        assert.equal(enabled(before, "open_issues").enabled, false);
        const result = await session.execute(
          "open_issues",
          {},
          before.revision,
        );
        assert.equal(result.error_code, "not_private");
        assert.equal(result.effect.status, "not_attempted");
      },
      { label: null },
    );
    console.log(
      "PASS wrong repository, public repository and wrong account refused before any click",
    );

    // Readback that disagrees, fails or is impossible is never success.
    for (const [name, mode, token] of [
      ["two matching issues", "duplicate", fakeToken],
      ["other issue number", "other_number", fakeToken],
      ["API failure", "error", fakeToken],
      ["token rejected", "normal", "wrong-" + fakeToken],
      ["missing token", "normal", undefined],
    ]) {
      api.mode = mode;
      api.requests.length = 0;
      if (token === undefined) delete process.env.DAEDLO_GITHUB_TOKEN;
      else process.env.DAEDLO_GITHUB_TOKEN = token;
      const stored = api.issues.get(testRepo).length;
      await issueFixture(
        api,
        project,
        async (session, page, posts) => {
          const before = await session.snapshot();
          const result = await session.execute(
            "create_issue",
            { title: "Daedlo check" },
            before.revision,
          );
          assert.equal(result.execution, "completed", name);
          assert.equal(result.outcome.kind, "unknown", name);
          assert.equal(result.effect.status, "uncertain", name);
          assert.deepEqual(posts, [testRepo], name);
          assert.equal(api.issues.get(testRepo).length, stored + 1, name);
          assert.equal(
            new URL(page.url()).pathname,
            "/" + testRepo + "/issues/" + (stored + 1),
            name,
          );
          if (token === undefined) assert.equal(api.requests.length, 0, name);
          else assert.ok(api.requests.length >= 1, name);
          assertNoPrivateValues(
            [result, session.report({ runId: result.runId })],
            name,
          );
        },
        { start: "form" },
      );
    }
    api.mode = "normal";
    console.log(
      "PASS readback disagreement, API failure and missing token give unknown",
    );

    // Configuration: issue actions need owner/name; account actions do not.
    process.env.DAEDLO_GITHUB_TOKEN = fakeToken;
    for (const value of [undefined, "not-a-repository", "a/b/c"]) {
      const configured = issueProject(api, value);
      await issueFixture(api, configured, async (session, page, posts) => {
        const before = await session.snapshot();
        assert.equal(before.state.id, "github.signed_in_as_expected");
        for (const id of ["open_issues", "create_test_issue"]) {
          assert.equal(enabled(before, id).enabled, false, String(value));
          assert.match(
            enabled(before, id).reason,
            /DAEDLO_GITHUB_TEST_REPOSITORY/,
          );
        }
        const verified = await session.execute(
          "verify_account",
          {},
          before.revision,
        );
        assert.equal(verified.outcome.kind, "success");
        const refused = await session.execute(
          "open_issues",
          {},
          before.revision,
        );
        assert.equal(refused.execution, "rejected");
        assert.match(refused.error_code, /^test_repository_(unset|invalid)$/);
        assert.deepEqual(posts, []);
      });
    }
    console.log(
      "PASS issue actions unavailable without a valid DAEDLO_GITHUB_TEST_REPOSITORY",
    );
  } finally {
    delete process.env.DAEDLO_GITHUB_TOKEN;
    delete process.env.DAEDLO_GITHUB_TEST_REPOSITORY;
    await api.close();
  }
}

try {
  await checkTestIssues();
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
  try {
    await browser.close();
  } finally {
    offline.close();
  }
}
