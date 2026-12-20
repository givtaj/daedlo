import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer as createSocketServer } from "node:net";
import { chromium } from "playwright";
import { createDriverSession } from "../../packages/runtime/src/index.mjs";
import { createProject } from "./project.mjs";

const fixtureLogin = "daedlo-fixture-account";
delete process.env.DAEDLO_GITHUB_LOGIN;
// Never let a developer's own repository reach these fixtures.
delete process.env.DAEDLO_GITHUB_TEST_REPOSITORY;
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

// Test issues: synthetic GitHub pages that create issues in memory. The adapter
// reads them back only through GitHub pages opened in the same browser context.
const testRepo = "fixture-org/private-tests";
const otherTestRepo = "fixture-org/other-tests";
const listQuery = "is:issue sort:created-desc";
// The adapter's bounded wait for GitHub's issues list.
const listAttempts = 6;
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

// The fake GitHub keeps issues per repository and every request its pages get.
function createGitHub() {
  return {
    issues: new Map(),
    // normal | duplicate | issue_unavailable | list_unavailable | foreign_link
    mode: "normal",
    // List reads that still omit a newly created issue, as GitHub's list can.
    lag: 0,
    // The author issue pages show, when it differs from the creator.
    pageAuthor: null,
    requests: [],
  };
}

// The configured value is matched case-insensitively; pass undefined to unset it.
function issueProject(...configured) {
  const repository = configured.length ? configured[0] : testRepo.toUpperCase();
  if (repository === undefined)
    delete process.env.DAEDLO_GITHUB_TEST_REPOSITORY;
  else process.env.DAEDLO_GITHUB_TEST_REPOSITORY = repository;
  return createProject();
}

// markup: "earlier" is the markup the adapter was first written for; "current"
// copies the structure of GitHub's public pages on 20 Dec 2026; "unknown" is an
// issues list the adapter does not recognize.
const repositoryPages = (
  repository,
  { account, label, metadata, next = 1, markup = "earlier" },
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
  const lists = {
    earlier: {
      row: (issue) =>
        '<li><h3><a data-testid="issue-pr-title-link" href="/' +
        repository +
        "/issues/" +
        issue.number +
        '">' +
        escapeHtml(issue.title) +
        "</a></h3><span>#" +
        issue.number +
        ' · <a data-testid="created-by-login" href="/' +
        issue.author +
        '">' +
        issue.author +
        "</a> opened</span></li>",
      rows: (rows) => '<ul aria-label="Issues">' + rows + "</ul>",
      empty: '<div class="blankslate"><h3>No results</h3></div>',
    },
    // Absolute title links, and the author in a filter button whose text
    // starts with a visually hidden label.
    current: {
      row: (issue) =>
        '<li><div><h3><a href="https://github.com/' +
        repository +
        "/issues/" +
        issue.number +
        '" data-testid="issue-listitem-title-link"><span>' +
        escapeHtml(issue.title) +
        "</span></a></h3></div><div><span>" +
        repository +
        "#" +
        issue.number +
        '</span><span> · <button type="button" data-testid="author-filter-link">' +
        '<span class="sr-only">Filter by author </span>' +
        issue.author +
        "</button> <span>opened</span></span></div></li>",
      rows: (rows) =>
        '<ul role="list" data-listview-component="items-list">' +
        rows +
        "</ul>",
      empty:
        '<div data-listview-component="items-list"><div role="status">' +
        '<div data-component="Blankslate"><h2>No results matched your search</h2>' +
        "</div></div></div>",
    },
    unknown: {
      row: (issue) =>
        '<li><h3><a href="/' +
        repository +
        "/issues/" +
        issue.number +
        '">' +
        escapeHtml(issue.title) +
        "</a></h3></li>",
      rows: (rows) => "<ul>" + rows + "</ul>",
      empty: "<p>No results</p>",
    },
  };
  const list = lists[markup];
  const name = repository.split("/")[1];
  return {
    home: page(
      markup === "current"
        ? '<div id="repo-title-component"><div><img alt="' +
            repository.split("/")[0] +
            '"><div itemprop="name"><strong><a href="/' +
            repository +
            '">' +
            name +
            "</a></strong></div>" +
            (label
              ? '<span data-testid="repo-visibility-label" data-component="Label">' +
                label +
                "</span>"
              : "") +
            "</div></div><main>README</main>"
        : '<div id="repo-title-component"><strong itemprop="name"><a href="/' +
            repository +
            '">' +
            name +
            "</a></strong>" +
            (label ? '<span class="Label">' + label + "</span>" : "") +
            "</div><main>README</main>",
    ),
    // Newest first, as the adapter's query asks.
    issues: (issues) =>
      page(
        '<main><a href="/' +
          repository +
          '/issues/new">New issue</a>' +
          (issues.length
            ? list.rows(
                issues
                  .toSorted((a, b) => b.number - a.number)
                  .map(list.row)
                  .join(""),
              )
            : list.empty) +
          "</main>",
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
    issue: (issue, author) =>
      page(
        '<main><h1><bdi data-testid="issue-title">' +
          escapeHtml(issue.title) +
          "</bdi> <span>#" +
          issue.number +
          '</span></h1><div><a data-testid="issue-body-header-author" href="/' +
          author +
          '">' +
          author +
          "</a> opened this issue</div></main>",
      ),
    missing: {
      status: 404,
      contentType: "text/html",
      body: html(meta(account), "<main>Page not found</main>"),
    },
  };
};

// The list omits an issue for its first `lag` reads.
function listed(issues) {
  return issues.filter((issue) => {
    if (issue.lag <= 0) return true;
    issue.lag--;
    return false;
  });
}

async function issueFixture(github, project, exercise, options = {}) {
  const {
    start = "home",
    repository = testRepo,
    account = fixtureLogin,
    label = "Private",
    metadata = "false",
    markup,
  } = options;
  const context = await browser.newContext({ serviceWorkers: "block" });
  const posts = [];
  const first = github.requests.length;
  let session, flowTab;
  try {
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      let tab = null;
      try {
        tab = request.frame().page();
      } catch {}
      github.requests.push({
        host: url.host,
        method: request.method(),
        path: url.pathname,
        query: url.searchParams.get("q"),
        // Requests from any tab other than the one the flow drives.
        readback: tab !== flowTab,
      });
      const [, owner, name, section, item, ...extra] = url.pathname.split("/");
      const slug = owner + "/" + name;
      if (
        url.origin !== new URL(project.url).origin ||
        ![testRepo, otherTestRepo].includes(slug) ||
        extra.length
      )
        return route.abort();
      const issues = github.issues.get(slug) ?? [];
      const pages = repositoryPages(slug, {
        account,
        label,
        metadata,
        next: issues.length + 1,
        markup,
      });
      // The form posts to the next issue's URL: a fulfilled redirect would
      // bypass routing.
      if (request.method() === "POST") {
        if (section !== "issues" || item !== String(issues.length + 1))
          return route.abort();
        const title = new URLSearchParams(request.postData() ?? "").get(
          "title",
        );
        const created = [
          {
            number: issues.length + 1,
            title: title.trim(),
            author: account,
            lag: github.lag,
          },
        ];
        if (github.mode === "duplicate")
          created.push({ ...created[0], number: created[0].number + 1 });
        github.issues.set(slug, [...issues, ...created]);
        posts.push(slug);
        return route.fulfill(pages.issue(created[0], account));
      }
      if (request.method() !== "GET") return route.abort();
      if (section === undefined) return route.fulfill(pages.home);
      if (section === "issues" && item === undefined) {
        if (github.mode === "list_unavailable") return route.abort();
        const list = pages.issues(listed(issues));
        // The first row links to another repository's issue.
        if (github.mode === "foreign_link")
          list.body = list.body.replace(
            "https://github.com/" + slug + "/issues/",
            "https://github.com/" + otherTestRepo + "/issues/",
          );
        return route.fulfill(list);
      }
      if (section === "issues" && item === "new")
        return route.fulfill(pages.form);
      const issue = issues.find((i) => String(i.number) === item);
      if (section === "issues" && issue)
        return route.fulfill(
          github.mode === "issue_unavailable"
            ? pages.missing
            : pages.issue(issue, github.pageAuthor ?? issue.author),
        );
      return route.abort();
    });
    flowTab = await context.newPage();
    const paths = { home: "", issues: "/issues", form: "/issues/new" };
    await flowTab.goto(
      new URL("/" + repository + paths[start], project.url).href,
    );
    session = await createDriverSession({
      page: flowTab,
      context,
      enginePath: project.enginePath,
      adapter: project.createAdapter({ page: flowTab, context }),
    });
    session.setSpeed("fast");
    await exercise(session, flowTab, {
      posts,
      requests: () => github.requests.slice(first),
    });
    const tabs = context.pages();
    assert.equal(tabs.length, 1, "Every readback tab is closed");
    assert.equal(tabs[0], flowTab);
  } finally {
    try {
      await session?.close();
    } finally {
      await context.close();
      // A later fixture starts with every stored issue listed.
      for (const issues of github.issues.values())
        for (const issue of issues) issue.lag = 0;
    }
  }
}

const enabled = (snapshot, id) =>
  snapshot.commands.find((c) => c.id === id) ??
  snapshot.recipes.find((r) => r.id === id);

function assertNoPrivateValues(value, name) {
  const text = JSON.stringify(value).toLowerCase();
  assert.equal(text.includes(testRepo), false, name + ": repository");
  assert.equal(text.includes(fixtureLogin), false, name + ": login");
}

const listPath = "/" + testRepo + "/issues";
// Readback requests around the create POST: the list before it, then the issue
// page and the list after it, all from tabs other than the flow's.
function readbackRequests(requests) {
  const post = requests.findIndex((r) => r.method === "POST");
  const reads = (from, to, test) =>
    requests.slice(from, to).filter((r) => r.readback && test(r));
  const list = (r) => r.method === "GET" && r.path === listPath;
  const issue = (r) =>
    r.method === "GET" && r.path.startsWith(listPath + "/") && !list(r);
  return {
    post,
    listBefore: reads(0, post < 0 ? undefined : post, list),
    listAfter: post < 0 ? [] : reads(post + 1, undefined, list),
    issueAfter: post < 0 ? [] : reads(post + 1, undefined, issue),
    all: requests.filter((r) => r.readback),
  };
}

// What GitHub's issues list shows, read from a separate page of the fixture.
async function listedIssues(page) {
  const tab = await page.context().newPage();
  try {
    await tab.goto(
      new URL(listPath + "?q=" + encodeURIComponent(listQuery), project.url)
        .href,
    );
    return await tab
      .locator('[data-testid="issue-pr-title-link"]')
      .evaluateAll((links) =>
        links.map((link) => link.getAttribute("href") + " " + link.textContent),
      );
  } finally {
    await tab.close();
  }
}

async function createAndExpectUnknown(github, project, name, markup) {
  const stored = github.issues.get(testRepo).length;
  let reads;
  await issueFixture(
    github,
    project,
    async (session, page, { posts, requests }) => {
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
      assert.ok(github.issues.get(testRepo).length > stored, name);
      assert.equal(
        new URL(page.url()).pathname,
        listPath + "/" + (stored + 1),
        name,
      );
      reads = readbackRequests(requests());
      assert.ok(reads.listBefore.length >= 1, name + ": list before");
      assert.equal(reads.issueAfter.length, 1, name + ": issue page");
      assertNoPrivateValues(
        [result, session.report({ runId: result.runId })],
        name,
      );
    },
    { start: "form", markup },
  );
  return reads;
}

// A list that loads with the right address and repository but whose rows the
// adapter does not recognize gives no baseline: nothing is typed or clicked.
async function checkUnrecognizedList(github, project) {
  assert.ok(github.issues.get(testRepo).length > 0, "the list has rows");
  await issueFixture(
    github,
    project,
    async (session, page, { posts, requests }) => {
      const before = await session.snapshot();
      const result = await session.execute(
        "create_issue",
        { title: "Daedlo check" },
        before.revision,
      );
      assert.ok(
        readbackRequests(requests()).listBefore.length >= 1,
        "the list was loaded",
      );
      assert.deepEqual(posts, [], "nothing created");
      assert.equal(await page.locator("#title").inputValue(), "");
      assert.equal(result.ok, false);
      assert.equal(result.execution, "rejected");
      assert.equal(result.effect.status, "not_attempted");
      assert.equal(result.firstFailure?.check, "issues_list_before_create");
      assert.equal(result.firstFailure?.write, "not_dispatched");
    },
    { start: "form", markup: "unknown" },
  );
  console.log(
    "PASS issues list loaded with unrecognized rows before the click: nothing typed",
  );
}

// GitHub's Code page on 20 Dec 2026: its Private label passes the step-1
// check; a Public label is refused.
async function checkCurrentLabel(github, project) {
  await issueFixture(
    github,
    project,
    async (session, page) => {
      const before = await session.snapshot();
      const step = enabled(before, "open_issues");
      assert.equal(step.enabled, true, step.reason);
      const result = await session.execute("open_issues", {}, before.revision);
      assert.equal(result.outcome?.kind, "success", result.error_code);
      assert.equal(result.effect.status, "not_attempted");
      assert.equal(new URL(page.url()).pathname, listPath);
    },
    { markup: "current" },
  );
  await issueFixture(
    github,
    project,
    async (session, page) => {
      const before = await session.snapshot();
      const result = await session.execute("open_issues", {}, before.revision);
      assert.equal(result.error_code, "not_private");
      assert.equal(result.effect.status, "not_attempted");
      assert.equal(new URL(page.url()).pathname, "/" + testRepo);
    },
    { markup: "current", label: "Public" },
  );
  console.log(
    "PASS current Code page markup: Private label passes step 1, Public is refused",
  );
}

// GitHub's issues list on 20 Dec 2026, from an empty repository: the readback
// finds the new issue and reports saved only when both pages agree.
async function checkCurrentList(github, project) {
  github.issues.delete(testRepo);
  // First from the empty list, then with a row to note as the baseline.
  for (const title of ["Daedlo check", "Second check"]) {
    await issueFixture(
      github,
      project,
      async (session, page, { posts, requests }) => {
        const before = await session.snapshot();
        const result = await session.execute(
          "create_issue",
          { title },
          before.revision,
        );
        assert.equal(result.outcome?.kind, "success", title);
        assert.equal(result.effect.status, "saved", title);
        assert.deepEqual(posts, [testRepo], title);
        assert.equal(
          readbackRequests(requests()).listAfter.length,
          1,
          title + ": listed on the first read",
        );
      },
      { start: "form", markup: "current" },
    );
  }
  for (const [name, change] of [
    ["two matching issues", { mode: "duplicate" }],
    ["issue page shows another author", { pageAuthor: "other-account" }],
  ]) {
    Object.assign(github, change);
    await createAndExpectUnknown(github, project, name, "current");
    Object.assign(github, { mode: "normal", pageAuthor: null });
  }
  // Only links to this repository's issues are read: a row that links to
  // another repository's issue makes the list unreadable, so nothing is typed.
  github.mode = "foreign_link";
  await issueFixture(
    github,
    project,
    async (session, page, { posts }) => {
      const before = await session.snapshot();
      const result = await session.execute(
        "create_issue",
        { title: "Daedlo check" },
        before.revision,
      );
      assert.equal(result.firstFailure?.check, "issues_list_before_create");
      assert.equal(result.effect.status, "not_attempted");
      assert.deepEqual(posts, []);
      assert.equal(await page.locator("#title").inputValue(), "");
    },
    { start: "form", markup: "current" },
  );
  github.mode = "normal";
  // The whole recipe from the Code page.
  await issueFixture(
    github,
    project,
    async (session) => {
      const before = await session.snapshot();
      const result = await session.runRecipe(
        "create_test_issue",
        before.revision,
      );
      assert.equal(result.ok, true, result.error);
      assert.equal(
        result.outcome.label,
        "Exactly one matching issue confirmed",
      );
      assert.equal(result.effect.status, "saved");
    },
    { markup: "current" },
  );
  console.log(
    "PASS current issues list markup: saved when both pages agree, unknown when not; a row linking elsewhere is refused",
  );
}

async function checkTestIssues() {
  const github = createGitHub();
  // Daedlo's own code must not call any network API in this check.
  const fetches = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    fetches.push(String(input?.url ?? input));
    throw Error("Network requests from Node are blocked in this check.");
  };
  try {
    const project = issueProject();

    // Saved: the recipe clicks Issues, New issue and Create, then reads the
    // issue page and the issues list back in another tab.
    await issueFixture(
      github,
      project,
      async (session, page, { posts, requests }) => {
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
          github.issues.get(testRepo).map((issue) => issue.title),
          ["Daedlo check"],
        );
        assert.equal(new URL(page.url()).pathname, listPath + "/1");
        const reads = readbackRequests(requests());
        assert.ok(reads.post > 0, "the issue was posted");
        assert.ok(reads.listBefore.length >= 1, "list read before the click");
        assert.deepEqual(
          reads.issueAfter.map((r) => r.path),
          [listPath + "/1"],
          "the new issue page is loaded fresh",
        );
        assert.equal(reads.listAfter.length, 1, "list read after the click");
        for (const read of [...reads.listBefore, ...reads.listAfter])
          assert.equal(read.query, listQuery, "all states, newest first");
        assertNoPrivateValues(
          [
            result,
            await session.snapshot(),
            session.report({ runId: result.runId }),
            session.report(),
          ],
          "saved recipe",
        );
      },
    );

    // Saved from separate commands; GitHub stores the trimmed title.
    await issueFixture(github, project, async (session, page, { posts }) => {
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
      assert.equal(github.issues.get(testRepo).at(-1).title, "Second check");
    });
    console.log(
      "PASS test issue saved; issue page and issues list read back in a separate tab agree",
    );

    // An empty title is refused by the model: nothing is typed, clicked or read.
    for (const title of ["", "   "]) {
      const stored = github.issues.get(testRepo).length;
      await issueFixture(
        github,
        project,
        async (session, page, { posts, requests }) => {
          const listBefore = await listedIssues(page);
          const before = await session.snapshot();
          const from = requests().length;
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
          assert.deepEqual(
            requests()
              .slice(from)
              .filter((r) => r.readback),
            [],
            "no readback tab",
          );
          assert.equal(github.issues.get(testRepo).length, stored);
          assert.equal(await page.locator("#title").inputValue(), "");
          assert.equal(new URL(page.url()).pathname, listPath + "/new");
          assert.deepEqual(await listedIssues(page), listBefore);
        },
        { start: "form" },
      );
    }
    console.log(
      "PASS empty issue title rejected before any input, write or readback; the list is unchanged",
    );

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
        const stored = (github.issues.get(options.repository ?? testRepo) ?? [])
          .length;
        await issueFixture(
          github,
          project,
          async (session, page, { posts, requests }) => {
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
            assert.deepEqual(readbackRequests(requests()).all, [], name);
            assert.equal(page.url(), address, name);
            assert.equal(
              (github.issues.get(options.repository ?? testRepo) ?? []).length,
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
      github,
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

    // The issues list can lag: a new issue listed within the wait is saved.
    github.lag = 2;
    await issueFixture(
      github,
      project,
      async (session, page, { posts, requests }) => {
        const before = await session.snapshot();
        const result = await session.execute(
          "create_issue",
          { title: "Daedlo check" },
          before.revision,
        );
        assert.equal(result.outcome.kind, "success");
        assert.equal(result.effect.status, "saved");
        assert.deepEqual(posts, [testRepo]);
        const { listAfter } = readbackRequests(requests());
        assert.equal(listAfter.length, 3, "two lagging reads, then listed");
        console.log(
          "PASS issues list lagging 2 reads confirmed on list read 3 of " +
            listAttempts,
        );
      },
      { start: "form" },
    );

    // Readback that disagrees or is incomplete is never success.
    github.lag = 1000;
    const started = Date.now();
    const lagging = await createAndExpectUnknown(
      github,
      project,
      "list never catches up",
    );
    assert.equal(lagging.listAfter.length, listAttempts);
    const waited = Date.now() - started;
    assert.ok(waited < 20_000, "bounded wait: " + waited + " ms");
    github.lag = 0;
    console.log(
      "PASS issues list still lagging after " +
        listAttempts +
        " reads gives unknown",
    );
    for (const [name, change] of [
      ["two matching issues", { mode: "duplicate" }],
      ["issue page shows another author", { pageAuthor: "other-account" }],
      ["issue page unavailable", { mode: "issue_unavailable" }],
    ]) {
      Object.assign(github, change);
      await createAndExpectUnknown(github, project, name);
      Object.assign(github, { mode: "normal", pageAuthor: null });
    }
    console.log(
      "PASS duplicate title, another author and a missing issue page give unknown",
    );

    // Without the list read before the click there is no baseline: no click.
    github.mode = "list_unavailable";
    await issueFixture(
      github,
      project,
      async (session, page, { posts }) => {
        const before = await session.snapshot();
        const result = await session.execute(
          "create_issue",
          { title: "Daedlo check" },
          before.revision,
        );
        assert.equal(result.ok, false);
        assert.equal(result.execution, "rejected");
        assert.equal(result.effect.status, "not_attempted");
        assert.equal(result.firstFailure?.check, "issues_list_before_create");
        assert.equal(result.firstFailure?.write, "not_dispatched");
        assert.deepEqual(posts, []);
        assert.equal(await page.locator("#title").inputValue(), "");
      },
      { start: "form" },
    );
    github.mode = "normal";
    console.log("PASS unreadable issues list before the click: nothing typed");
    await checkUnrecognizedList(github, project);

    // Configuration: issue actions need owner/name; account actions do not.
    for (const value of [undefined, "not-a-repository", "a/b/c"]) {
      const configured = issueProject(value);
      await issueFixture(
        github,
        configured,
        async (session, page, { posts }) => {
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
        },
      );
    }
    console.log(
      "PASS issue actions unavailable without a valid DAEDLO_GITHUB_TEST_REPOSITORY",
    );

    await checkCurrentLabel(github, project);
    await checkCurrentList(github, project);

    // No request in any of these runs went to GitHub's API, from the browser
    // or from Node, and the adapter has no API client or token.
    assert.ok(github.requests.some((r) => r.readback));
    assert.deepEqual(
      github.requests.filter((r) => r.host !== "github.com"),
      [],
    );
    assert.deepEqual(fetches, []);
    const adapter = await readFile(
      new URL("./project.mjs", import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(adapter, /api\.github\.com|\bfetch\(|_TOKEN\b/);
    console.log("PASS no request to api.github.com; the save check uses pages");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.DAEDLO_GITHUB_TEST_REPOSITORY;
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
