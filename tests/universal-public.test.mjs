import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("hosted Node lanes build, exercise and retain the isolated Universal HTTPS assets", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );
  const build = workflow.indexOf("node scripts/release/universal-public.mjs");
  const sdk = workflow.indexOf(
    "$RUNNER_TEMP/universal-https/daedlo-engine-0.1.4-alpha.9.crate",
  );
  const live = workflow.indexOf(
    'node "$RUNNER_TEMP/universal-model/examples/universal-live/record.mjs"',
  );
  const upload = workflow.indexOf("name: daedlo-universal-");
  assert.ok(
    build > 0,
    "Universal release files must be assembled by the hosted consumer checks",
  );
  assert.ok(
    sdk > build && live > sdk,
    "Build the recipient model from the distributed crate before recording with the assembled packages",
  );
  assert.ok(
    upload > live,
    "Retain distributable files only after the installed live flow passes",
  );
  assert.match(
    workflow.slice(live, upload),
    /record\.mjs[^\n]*>"\$RUNNER_TEMP\/universal-smoke\.json"/,
    "Keep raw workspace paths and run identifiers out of public job output",
  );
});

test("the hosted recipient installs the frozen components, checks both npm shortcuts and uploads the nine release assets", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );
  const start = workflow.indexOf(
    "- name: Exercise the packaged Universal live recording example",
  );
  const end = workflow.indexOf(
    "- name: Build an immutable candidate bundle",
    start,
  );
  const job = workflow.slice(start, end);
  assert.match(
    job,
    /npm install --prefix[^\n]+daedlo-universal-0\.1\.0-alpha\.7\.tgz[^\n]+daedlo-universal-runtime-0\.1\.0-alpha\.6\.tgz/,
  );
  assert.match(
    job,
    /npm install --global[^\n]+daedlo-universal-0\.1\.0-alpha\.7\.tgz/,
  );
  assert.match(job, /daedlo-universal --help/);
  assert.match(
    job,
    /node tests\/universal-installed-cli\.mjs "\$RUNNER_TEMP\/universal-smoke\.json"/,
  );
  assert.match(job, /name: daedlo-universal-0\.1\.0-alpha\.7-node/);
  const assets = Array.from(
    job.matchAll(/\$\{\{ runner\.temp \}\}\/universal-https\/(\S+)/g),
    (match) => match[1],
  );
  assert.deepEqual(
    assets.sort(),
    [
      "INSTALL.md",
      "SHA256SUMS",
      "UNIVERSAL_RUNTIME_VERIFICATION.json",
      "UNIVERSAL_SHA256SUMS",
      "UNIVERSAL_VERIFICATION.json",
      "daedlo-engine-0.1.4-alpha.9.crate",
      "daedlo-universal-0.1.0-alpha.7.tgz",
      "daedlo-universal-runtime-0.1.0-alpha.6.tgz",
      "release.json",
    ].sort(),
  );
});

test("the matrix tests the PR recorder installation separately from the verified release tag", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );
  const frozen = workflow.indexOf(
    "git fetch --depth=1 --no-tags origin refs/tags/universal-v0.1.0-alpha.7",
  );
  assert.ok(
    frozen > 0,
    "Verify the immutable alpha.7 tag before reproducing its kit",
  );
  const section = workflow.slice(
    frozen,
    workflow.indexOf(
      "- name: Exercise the packaged Universal live recording example",
      frozen,
    ),
  );
  assert.match(
    section,
    /git rev-parse 'FETCH_HEAD\^\{commit\}'\)" = "dddcecc37a7b5823c3d46b260b2b2fb73bd55679"/,
  );
  assert.match(
    section,
    /git worktree add --detach "\$RUNNER_TEMP\/universal-alpha7-source" FETCH_HEAD/,
  );
  assert.match(
    section,
    /cd "\$RUNNER_TEMP\/universal-alpha7-source"[\s\S]+node scripts\/release\/universal\.mjs --output/,
  );
  const current = workflow.indexOf(
    "- name: Verify the standalone recorder from this checkout",
  );
  assert.ok(current > 0);
  const candidate = workflow.slice(
    current,
    workflow.indexOf("\n      - name:", current + 1),
  );
  assert.match(
    candidate,
    /if: needs\.public-metadata\.outputs\.full == 'true'\n/,
  );
  assert.match(
    candidate,
    /node scripts\/release\/universal\.mjs --recorder-only/,
  );
  // The checkout ships the shared runtime, so the published recorder is
  // reproduced from its own tag rather than from the current source.
  assert.match(
    candidate,
    /git rev-parse 'FETCH_HEAD\^\{commit\}'\)" = "22004a5bb488ba0b54070799b94dbd9b52ed347e"/,
  );
  assert.match(
    candidate,
    /cd "\$RUNNER_TEMP\/recorder-alpha7-source"[\s\S]+node scripts\/release\/universal\.mjs --recorder-only --output "\$RUNNER_TEMP\/recorder-alpha7-pack"/,
  );
  assert.match(
    candidate,
    /a4199e7bbcacbdac2644f5e22f3c17bd1275af13665ad48ba3b86e8d05b773a2  daedlo-universal-runtime-0\.1\.0-alpha\.7\.tgz/,
  );
  assert.match(
    candidate,
    /archive="\$packages\/daedlo-universal-runtime-\$version\.tgz"/,
  );
  assert.match(candidate, /npm install --prefix "\$consumer"[^\n]*"\$archive"/);
  assert.match(
    candidate,
    /node tests\/universal-installed-recorder\.mjs "\$packages" "\$consumer"/,
  );
  assert.match(
    candidate,
    /node tests\/universal-installed-stop-timing\.mjs "\$consumer"/,
  );
  // The published kit bundles an older recorder, so the candidate must also
  // record into the published workspace and reopen that run from history.
  const recording = candidate.indexOf(
    'node examples/universal-live/record.mjs --install "$live"',
  );
  assert.ok(
    recording > candidate.indexOf("universal-installed-stop-timing.mjs"),
    "Record with the candidate recorder after its installed checks",
  );
  assert.match(
    candidate,
    /npm install --prefix "\$live"[^\n]*universal-https\/daedlo-universal-0\.1\.0-alpha\.7\.tgz" "\$archive"/,
  );
  assert.match(
    candidate.slice(recording),
    /record\.mjs[^\n]*>"\$RUNNER_TEMP\/standalone-recorder-smoke\.json"/,
    "Keep raw workspace paths and run identifiers out of public job output",
  );
  assert.match(
    candidate.slice(recording),
    /attemptedWrites !== 1 \|\| serverWrites !== 1 \|\| savedRows !== 1[^\n]*historyComplete !== true/,
  );
});
