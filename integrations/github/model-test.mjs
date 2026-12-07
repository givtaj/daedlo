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
function request(op, body = {}) {
  const input = JSON.stringify({ protocol: 1, id: 1, op, ...body }) + "\n";
  return JSON.parse(execFileSync(engine, { input, encoding: "utf8" }));
}
const hello = request("hello");
assert.equal(hello.ok, true);
assert.deepEqual(
  hello.descriptor.commands.map(({ id }) => id),
  ["verify_account", action, openRepository],
  "GitHub exposes the account, all-repositories, and single-repository actions",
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
function execute(facts, command = action, params = {}) {
  const { fingerprint } = snapshot(facts);
  return request("command", {
    observation: observation(facts),
    fingerprint,
    command,
    params,
  });
}
function verify(after, command = action, before = home, params = {}) {
  return request("verify", {
    before: observation(before),
    observation: observation(after),
    command,
    params,
    evidence: {},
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
assert.equal(hello.descriptor.version, "3");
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
