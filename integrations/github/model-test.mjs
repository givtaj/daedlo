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
function request(op, body = {}) {
  const input = JSON.stringify({ protocol: 1, id: 1, op, ...body }) + "\n";
  return JSON.parse(execFileSync(engine, { input, encoding: "utf8" }));
}
const hello = request("hello");
assert.equal(hello.ok, true);
assert.deepEqual(
  hello.descriptor.commands.map(({ id }) => id),
  ["verify_account", action],
  "GitHub exposes both account verification and opening all repositories in the panel",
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
function execute(facts, command = action) {
  const { fingerprint } = snapshot(facts);
  return request("command", {
    observation: observation(facts),
    fingerprint,
    command,
    params: {},
  });
}
function verify(after, command = action, before = home) {
  return request("verify", {
    before: observation(before),
    observation: observation(after),
    command,
    params: {},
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
console.log(
  "PASS model descriptor, account states, repository click guards and verified read-back",
);
