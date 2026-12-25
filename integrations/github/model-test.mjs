import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const binary =
  process.platform === "win32"
    ? "daedlo-github-model.exe"
    : "daedlo-github-model";
const engine = fileURLToPath(
  new URL(`./engine/target/debug/${binary}`, import.meta.url),
);
const action = "open_all_repositories";
const openRepository = "open_repository";
const openIssues = "open_issues";
const openNewIssue = "open_new_issue";
const createIssue = "create_issue";
function request(op, body = {}) {
  const input = JSON.stringify({ protocol: 1, id: 1, op, ...body }) + "\n";
  return JSON.parse(execFileSync(engine, { input, encoding: "utf8" }));
}
const hello = request("hello");
assert.equal(hello.ok, true);
assert.deepEqual(
  hello.descriptor.commands.map(({ id }) => id),
  [
    "verify_account",
    action,
    openRepository,
    openIssues,
    openNewIssue,
    createIssue,
  ],
  "GitHub exposes the account, repository and test-issue actions",
);
assert.deepEqual(
  hello.descriptor.commands.filter((c) => c.recipeOnly).map(({ id }) => id),
  [openNewIssue, createIssue],
  "Steps 2 and 3 run only in the recipe, after the Private label of step 1",
);

const home = {
  metadata: "expected",
  menu_identity: "expected",
  menu: true,
  sign_in: false,
  logged_out: false,
  home_route: true,
  all_repositories_control: true,
  repositories_route: false,
  repositories_marker: false,
  repository_route: null,
  repository_marker: null,
  test_repository: null,
  issues_route: null,
  new_issue_route: null,
  issue_route: null,
  issue_number: null,
  issue_title: null,
  visibility_label: "absent",
  visibility_metadata: "absent",
  visibility_lock: "absent",
  issues_control: false,
  new_issue_control: false,
  title_field: false,
  create_control: false,
};
const list = {
  ...home,
  home_route: false,
  all_repositories_control: false,
  repositories_route: true,
  repositories_marker: true,
};
const observation = (facts) => ({
  connected: true,
  session: "github-home",
  facts,
});
function snapshot(facts) {
  const result = request("observe", { observation: observation(facts) });
  assert.equal(result.ok, true);
  return result;
}
// Steps 2 and 3 of the recipe run only with its context.
const recipeSteps = { open_new_issue: 1, create_issue: 2 };
const recipeContext = (command) =>
  command in recipeSteps
    ? {
        recipeContext: {
          recipe: "create_test_issue",
          step: recipeSteps[command],
          session: "github-home",
        },
      }
    : {};
function execute(facts, command = action, params = {}) {
  const { fingerprint } = snapshot(facts);
  return request("command", {
    observation: observation(facts),
    fingerprint,
    command,
    params,
    ...recipeContext(command),
  });
}
function verify(
  after,
  command = action,
  before = home,
  params = {},
  evidence = {},
) {
  return request("verify", {
    before: observation(before),
    observation: observation(after),
    command,
    params,
    evidence,
    ...recipeContext(command),
  });
}

for (const [changes, state, kind] of [
  [{}, "github.signed_in_as_expected", "success"],
  [{ metadata: "absent" }, "github.signed_in_as_expected", "success"],
  [
    { metadata: "different", menu_identity: "different" },
    "github.different_account",
    "validation",
  ],
  [
    { metadata: "absent", menu_identity: "absent", menu: false, sign_in: true },
    "github.signed_out",
    "validation",
  ],
  [{ menu_identity: "different" }, "github.unverified", "unknown"],
]) {
  const facts = { ...home, ...changes };
  assert.equal(snapshot(facts).state.id, state);
  assert.equal(execute(facts, "verify_account").ok, true);
  assert.equal(verify(facts, "verify_account", facts).outcome.kind, kind);
}
assert.equal(
  snapshot(home).commands.find((c) => c.id === action).enabled,
  true,
);
assert.equal(execute(home).ok, true);
assert.equal(verify(list).outcome.kind, "success");

for (const facts of [
  { ...home, metadata: "different", menu_identity: "different" },
  { ...home, metadata: "absent", menu_identity: "absent" },
  { ...home, all_repositories_control: false },
  { ...home, home_route: false },
  list,
]) {
  assert.equal(
    snapshot(facts).commands.find((c) => c.id === action).enabled,
    false,
  );
  assert.equal(execute(facts).ok, false);
  assert.equal(
    verify(list, action, facts).ok,
    false,
    "Verification must recheck the starting conditions",
  );
}
for (const facts of [
  home,
  { ...list, repositories_route: false },
  { ...list, repositories_marker: false },
  { ...list, metadata: "different", menu_identity: "different" },
  { ...list, metadata: "absent", menu_identity: "absent" },
]) {
  const report = verify(facts);
  assert.equal(report.ok, true);
  assert.notEqual(report.outcome.kind, "success");
}
const descriptor = hello.descriptor.commands.find(
  (c) => c.id === openRepository,
);
assert.equal(hello.descriptor.version, "4");
assert.equal(descriptor.params.repository.type, "text");
assert.equal(descriptor.params.repository.required, true);
const requested = { repository: "Example-Team/My.Repo_v1" };
const destination = {
  ...list,
  repositories_route: false,
  repositories_marker: false,
  repository_route: "example-team/my.repo_v1",
  repository_marker: "Example-Team/My.Repo_v1",
};
assert.equal(
  snapshot(list).commands.find((c) => c.id === openRepository).enabled,
  true,
);
assert.equal(execute(list, openRepository, requested).ok, true);
assert.equal(
  execute(list, openRepository, { repository: "demo/.github" }).ok,
  true,
);
const opened = verify(destination, openRepository, list, requested);
assert.equal(opened.outcome.kind, "success");
assert.equal(opened.outcome.label, "Opened the requested repository");

for (const repository of [
  "",
  "only-owner",
  "/missing",
  "missing/",
  "owner/.",
  "owner/..",
  "../name",
  "demo/repo/more",
  "https://github.com/demo/repo",
  "demo/repo?x",
  "demo/repo#section",
  "demo/%2E%2E",
  "demo/repo\\more",
  "demo/repo name",
  " demo/repo",
  "demo/repo\n",
  "-demo/repo",
  "a".repeat(40) + "/repo",
  "demo/" + "a".repeat(101),
]) {
  assert.equal(execute(list, openRepository, { repository }).ok, false);
}
assert.equal(execute(list, openRepository).ok, false);
assert.equal(execute(list, openRepository, { repository: 10 }).ok, false);
for (const facts of [
  home,
  destination,
  { ...list, repositories_route: false },
  { ...list, repositories_marker: false },
  { ...list, metadata: "different", menu_identity: "different" },
  { ...list, metadata: "absent", menu_identity: "absent" },
]) {
  assert.equal(
    snapshot(facts).commands.find((c) => c.id === openRepository).enabled,
    false,
  );
  assert.equal(execute(facts, openRepository, requested).ok, false);
  assert.equal(verify(destination, openRepository, facts, requested).ok, false);
}
for (const [facts, kind] of [
  [list, "unknown"],
  [{ ...destination, repository_route: null }, "unknown"],
  [{ ...destination, repository_marker: null }, "unknown"],
  [{ ...destination, repository_route: "other-team/My.Repo_v1" }, "unknown"],
  [{ ...destination, repository_marker: "other-team/My.Repo_v1" }, "unknown"],
  [
    {
      ...destination,
      repository_route: "Example-Team/Other",
      repository_marker: "Example-Team/Other",
    },
    "unknown",
  ],
  [{ ...destination, home_route: true }, "unknown"],
  [
    { ...destination, metadata: "different", menu_identity: "different" },
    "validation",
  ],
  [{ ...destination, metadata: "absent", menu_identity: "absent" }, "unknown"],
]) {
  assert.equal(
    verify(facts, openRepository, list, requested).outcome.kind,
    kind,
  );
}
console.log(
  "PASS account checks, repository-list navigation, and parameterized repository selection",
);

// Test issues: a configured private repository, three guarded steps and an
// independent browser readback. Rust enforces every guard, including the title.
const testRepository = "Example-Team/Private.Tests";
const otherRepository = "example-team/other-tests";
const repository = {
  ...home,
  home_route: false,
  all_repositories_control: false,
  test_repository: testRepository,
  repository_route: "example-team/private.tests",
  repository_marker: "Example-Team/Private.Tests",
  // As on GitHub's private pages: a lock in the breadcrumb, the Private label
  // on the Code page, and no repository_public metadata.
  visibility_label: "private",
  visibility_lock: "private",
  issues_control: true,
};
const issues = {
  ...repository,
  repository_route: null,
  issues_route: "example-team/private.tests",
  visibility_label: "absent",
  issues_control: false,
  new_issue_control: true,
};
const form = {
  ...issues,
  issues_route: null,
  new_issue_route: "example-team/private.tests",
  new_issue_control: false,
  title_field: true,
  create_control: true,
};
const created = {
  ...form,
  new_issue_route: null,
  issue_route: "example-team/private.tests",
  issue_number: 7,
  issue_title: "Daedlo check",
  title_field: false,
  create_control: false,
};
const title = { title: "Daedlo check" };
const readback = { count: 1, matching: true, number: 7 };
const enabled = (facts, id) =>
  snapshot(facts).commands.find((c) => c.id === id);
const errorCode = (facts, id, params = {}) => {
  const result = execute(facts, id, params);
  assert.equal(result.ok, false, id);
  return result.error_code;
};

const createDescriptor = hello.descriptor.commands.find(
  (c) => c.id === createIssue,
);
assert.deepEqual(createDescriptor.params, {
  title: { type: "text", label: "Issue title", required: true, maxLength: 256 },
});
assert.deepEqual(hello.descriptor.recipes, [
  {
    id: "create_test_issue",
    label: "Create a test issue",
    steps: [
      { command: openIssues, params: {} },
      { command: openNewIssue, params: {} },
      { command: createIssue, params: title },
    ],
  },
]);

// Configuration: issue actions need owner/name; account actions do not.
for (const [value, code] of [
  [null, "test_repository_unset"],
  ["not-a-repository", "test_repository_invalid"],
  ["owner/name/extra", "test_repository_invalid"],
  [" owner/name", "test_repository_invalid"],
]) {
  for (const [facts, id, params] of [
    [repository, openIssues, {}],
    [issues, openNewIssue, {}],
    [form, createIssue, title],
  ]) {
    const configured = { ...facts, test_repository: value };
    if (id === openIssues) {
      const command = enabled(configured, id);
      assert.equal(command.enabled, false, `${id} without a valid repository`);
      assert.match(command.reason, /DAEDLO_GITHUB_TEST_REPOSITORY/);
    }
    assert.equal(errorCode(configured, id, params), code);
  }
  const account = { ...home, test_repository: value };
  assert.equal(enabled(account, "verify_account").enabled, true);
  assert.equal(enabled(account, action).enabled, true);
  assert.equal(
    verify(account, "verify_account", account).outcome.kind,
    "success",
  );
}

// open_issues: the configured repository's own page with the Private label.
assert.equal(enabled(repository, openIssues).enabled, true);
assert.equal(execute(repository, openIssues).ok, true);
assert.equal(
  request("recipe", {
    observation: observation(repository),
    fingerprint: snapshot(repository).fingerprint,
    recipe: "create_test_issue",
  }).plan.length,
  3,
);
for (const [name, changes, code] of [
  [
    "wrong repository",
    {
      repository_route: otherRepository,
      repository_marker: otherRepository,
    },
    "wrong_repository",
  ],
  ["mismatched marker", { repository_marker: otherRepository }, "wrong_page"],
  ["missing marker", { repository_marker: null }, "wrong_page"],
  ["no Private label", { visibility_label: "absent" }, "not_private"],
  ["Public label", { visibility_label: "public" }, "not_private"],
  ["ambiguous label", { visibility_label: "ambiguous" }, "not_private"],
  ["no lock", { visibility_lock: "public" }, "not_private"],
  ["no breadcrumb link", { visibility_lock: "absent" }, "not_private"],
  ["conflicting locks", { visibility_lock: "ambiguous" }, "not_private"],
  ["public metadata", { visibility_metadata: "public" }, "not_private"],
  ["ambiguous metadata", { visibility_metadata: "ambiguous" }, "not_private"],
  [
    "metadata false without the lock",
    { visibility_metadata: "private", visibility_lock: "absent" },
    "not_private",
  ],
  ["no Issues tab", { issues_control: false }, "control_unavailable"],
  [
    "wrong account",
    { metadata: "different", menu_identity: "different" },
    "wrong_account",
  ],
  [
    "signed out",
    { metadata: "absent", menu_identity: "absent", menu: false, sign_in: true },
    "wrong_account",
  ],
  ["home page", { home_route: true }, "wrong_page"],
]) {
  const facts = { ...repository, ...changes };
  assert.equal(enabled(facts, openIssues).enabled, false, name);
  assert.equal(errorCode(facts, openIssues), code, name);
  assert.equal(
    request("recipe", {
      observation: observation(facts),
      fingerprint: snapshot(facts).fingerprint,
      recipe: "create_test_issue",
    }).ok,
    false,
    name,
  );
  assert.equal(verify(issues, openIssues, facts).ok, false, name);
}
// Metadata that agrees changes nothing.
assert.equal(
  enabled({ ...repository, visibility_metadata: "private" }, openIssues)
    .enabled,
  true,
);
// A refusal names each reason.
for (const [changes, reasons] of [
  [{ visibility_lock: "public" }, "its breadcrumb link shows no lock"],
  [
    { visibility_lock: "absent", visibility_label: "absent" },
    "its breadcrumb shows no link to it, and no Private label is shown beside its name",
  ],
  [
    { visibility_metadata: "public" },
    "its page metadata says repository_public is true",
  ],
]) {
  assert.equal(
    enabled({ ...repository, ...changes }, openIssues).reason,
    `GitHub does not identify the test repository as private: ${reasons}`,
  );
}
assert.equal(verify(issues, openIssues, repository).outcome.kind, "success");
for (const [after, kind] of [
  [repository, "unknown"],
  [{ ...issues, issues_route: otherRepository }, "unknown"],
  [{ ...issues, repository_marker: otherRepository }, "unknown"],
  [{ ...issues, new_issue_control: false }, "unknown"],
  [
    { ...issues, metadata: "different", menu_identity: "different" },
    "validation",
  ],
]) {
  assert.equal(verify(after, openIssues, repository).outcome.kind, kind);
}

// Steps 2 and 3 are not offered on their own and are refused outside the recipe.
for (const [facts, id, params] of [
  [issues, openNewIssue, {}],
  [form, createIssue, title],
]) {
  assert.equal(enabled(facts, id), undefined, id);
  const { fingerprint } = snapshot(facts);
  assert.equal(
    request("command", {
      observation: observation(facts),
      fingerprint,
      command: id,
      params,
    }).error_code,
    "recipe_scope_required",
    id,
  );
}

// open_new_issue: the configured repository's issues list.
assert.equal(execute(issues, openNewIssue).ok, true);
for (const [name, facts, code] of [
  ["repository page", repository, "wrong_page"],
  [
    "wrong repository",
    {
      ...issues,
      issues_route: otherRepository,
      repository_marker: otherRepository,
    },
    "wrong_repository",
  ],
  [
    "public metadata",
    { ...issues, visibility_metadata: "public" },
    "not_private",
  ],
  ["no lock", { ...issues, visibility_lock: "public" }, "not_private"],
  [
    "no breadcrumb link",
    { ...issues, visibility_lock: "absent" },
    "not_private",
  ],
  [
    "conflicting locks",
    { ...issues, visibility_lock: "ambiguous" },
    "not_private",
  ],
  ["Public label", { ...issues, visibility_label: "public" }, "not_private"],
  [
    "no New issue link",
    { ...issues, new_issue_control: false },
    "control_unavailable",
  ],
  [
    "wrong account",
    { ...issues, metadata: "different", menu_identity: "different" },
    "wrong_account",
  ],
]) {
  assert.equal(errorCode(facts, openNewIssue), code, name);
}
const formOpened = verify(form, openNewIssue, issues);
assert.equal(formOpened.outcome.kind, "success");
assert.equal(formOpened.outcome.label, "Opened the new-issue form");
for (const after of [
  issues,
  { ...form, title_field: false },
  { ...form, create_control: false },
  { ...form, new_issue_route: otherRepository },
  { ...form, repository_marker: otherRepository },
  { ...form, repository_marker: null },
]) {
  assert.equal(verify(after, openNewIssue, issues).outcome.kind, "unknown");
}

// create_issue: the title is checked before any page guard or click.
assert.equal(execute(form, createIssue, title).ok, true);
for (const value of ["", "   ", "\t", "   "]) {
  assert.equal(
    errorCode(form, createIssue, { title: value }),
    "title_required",
    JSON.stringify(value),
  );
  assert.equal(
    errorCode({ ...form, test_repository: null }, createIssue, {
      title: value,
    }),
    "title_required",
  );
}
for (const value of ["Line one\nline two", "Tab\tinside", "Bell\u0007"]) {
  assert.equal(errorCode(form, createIssue, { title: value }), "title_invalid");
}
// A 256-character title passes the title check; only the recipe's own title
// runs.
assert.equal(
  errorCode(form, createIssue, { title: "x".repeat(256) }),
  "recipe_step_mismatch",
);
assert.equal(
  errorCode(form, createIssue, { title: "x".repeat(257) }),
  "invalid_params",
);
assert.equal(execute(form, createIssue, {}).ok, false);
assert.equal(execute(form, createIssue, { title: 7 }).ok, false);
for (const [name, facts, code] of [
  [
    "wrong repository",
    {
      ...form,
      new_issue_route: otherRepository,
      repository_marker: otherRepository,
    },
    "wrong_repository",
  ],
  [
    "mismatched marker",
    { ...form, repository_marker: otherRepository },
    "wrong_page",
  ],
  [
    "public repository",
    { ...form, visibility_metadata: "public" },
    "not_private",
  ],
  ["no lock", { ...form, visibility_lock: "public" }, "not_private"],
  ["no breadcrumb link", { ...form, visibility_lock: "absent" }, "not_private"],
  [
    "conflicting locks",
    { ...form, visibility_lock: "ambiguous" },
    "not_private",
  ],
  ["Public label", { ...form, visibility_label: "public" }, "not_private"],
  [
    "wrong account",
    { ...form, metadata: "different", menu_identity: "different" },
    "wrong_account",
  ],
  [
    "unverified account",
    { ...form, metadata: "absent", menu_identity: "absent" },
    "wrong_account",
  ],
  ["no title field", { ...form, title_field: false }, "control_unavailable"],
  [
    "no create button",
    { ...form, create_control: false },
    "control_unavailable",
  ],
  ["repository page", repository, "wrong_page"],
  ["issues list", issues, "wrong_page"],
  ["issue page", created, "wrong_page"],
]) {
  assert.equal(errorCode(facts, createIssue, title), code, name);
  assert.equal(
    verify(created, createIssue, facts, title, readback).ok,
    false,
    `${name}: verification rechecks the form`,
  );
}

const saved = verify(created, createIssue, form, title, readback);
assert.equal(saved.outcome.kind, "success");
assert.equal(saved.outcome.label, "Exactly one matching issue confirmed");
assert.equal(
  verify(created, createIssue, form, { title: "  Daedlo check " }, readback)
    .error_code,
  "recipe_step_mismatch",
  "Only the recipe's own title is verified",
);
for (const [name, after, evidence, kind] of [
  ["missing readback", created, {}, "unknown"],
  [
    "two matching issues",
    created,
    { count: 2, matching: false, number: null },
    "unknown",
  ],
  [
    "no matching issue",
    created,
    { count: 0, matching: false, number: null },
    "unknown",
  ],
  ["not matching", created, { ...readback, matching: false }, "unknown"],
  ["other number", created, { ...readback, number: 8 }, "unknown"],
  ["missing number", created, { count: 1, matching: true }, "unknown"],
  ["malformed count", created, { ...readback, count: "1" }, "unknown"],
  ["unexpected field", created, { ...readback, token: "x" }, "unknown"],
  ["still on the form", form, readback, "unknown"],
  [
    "other title shown",
    { ...created, issue_title: "Other" },
    readback,
    "unknown",
  ],
  ["no title shown", { ...created, issue_title: null }, readback, "unknown"],
  ["no number shown", { ...created, issue_number: null }, readback, "unknown"],
  ["other issue shown", { ...created, issue_number: 8 }, readback, "unknown"],
  [
    "other repository shown",
    { ...created, issue_route: otherRepository },
    readback,
    "unknown",
  ],
  [
    "other marker shown",
    { ...created, repository_marker: otherRepository },
    readback,
    "unknown",
  ],
  [
    "account changed",
    { ...created, metadata: "different", menu_identity: "different" },
    readback,
    "validation",
  ],
]) {
  const report = verify(after, createIssue, form, title, evidence);
  assert.equal(report.ok, true, name);
  assert.equal(report.outcome.kind, kind, name);
}
console.log(
  "PASS test-issue configuration, private-repository guards, title refusal and readback verification",
);
