import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [packagesArg, consumerArg] = process.argv.slice(2);
if (!packagesArg || !consumerArg)
  throw new Error(
    "Usage: node tests/universal-installed-recorder.mjs PACKAGES CONSUMER",
  );
const root = fileURLToPath(new URL("../", import.meta.url));
const packages = resolve(packagesArg);
const consumer = await realpath(consumerArg);
const json = async (path) => JSON.parse(await readFile(path));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const receipt = await json(
  join(packages, "UNIVERSAL_RUNTIME_VERIFICATION.json"),
);
assert.equal(receipt.kind, "daedlo-standalone-recorder");
assert.equal(receipt.name, "@daedlo/universal-runtime");
assert.equal(receipt.version, "0.1.0-alpha.7");
const head = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).trim();
assert.equal(receipt.sourceCommit, head);
assert.equal(
  receipt.archive.file,
  "daedlo-universal-runtime-0.1.0-alpha.7.tgz",
);
const archive = await readFile(join(packages, receipt.archive.file));
assert.equal(hash(archive), receipt.archive.sha256);
const approved = await json(
  join(root, "docs/verification/recorder-alpha7.json"),
);
for (const lane of [approved.node22, approved.node24]) {
  assert.equal(lane.status, "PASS");
  assert.equal(
    receipt.archive.sha256,
    lane.sha256,
    "The hosted pack must reproduce the accepted tarball",
  );
}
assert.equal(archive.length, receipt.archive.bytes);

const installed = join(
  consumer,
  "node_modules",
  "@daedlo",
  "universal-runtime",
);
for (const item of receipt.files) {
  const path = join(installed, item.file);
  assert.equal(await realpath(path), path);
  const bytes = await readFile(path);
  assert.equal(bytes.length, item.bytes, item.file);
  assert.equal(hash(bytes), item.sha256, item.file);
}
const cli = join(consumer, "node_modules", ".bin", "daedlo-universal-runtime");
assert.equal(await realpath(cli), join(installed, "src", "cli.mjs"));
assert.match(
  execFileSync(process.execPath, [cli, "--help"], {
    cwd: consumer,
    encoding: "utf8",
  }),
  /^daedlo --project/,
);

const deps = (await json(join(root, "package-lock.json"))).packages;
const consumerDeps = (await json(join(consumer, "package-lock.json"))).packages;
for (const name of ["playwright", "playwright-core"]) {
  const key = "node_modules/" + name;
  assert.equal(consumerDeps[key].version, deps[key].version, name);
  assert.equal(consumerDeps[key].integrity, deps[key].integrity, name);
}

// The viewer tests normally import the source checkout. Stage only those tests
// and replace that one import with the installed package's public export.
const fixture = join(consumer, "stop-acceptance");
await mkdir(fixture);
const viewerTests = [
  "universal-stop-run-browser.test.mjs",
  "universal-viewer-slow-recovery.test.mjs",
];
const sourceImport = '"../packages/universal-runtime/src/viewer/server.mjs"';
for (const name of viewerTests) {
  const original = await readFile(join(root, "tests", name), "utf8");
  assert.equal(original.split(sourceImport).length, 2, name);
  await writeFile(
    join(fixture, name),
    original.replace(sourceImport, '"@daedlo/universal-runtime"'),
    { flag: "wx" },
  );
}
for (const name of [
  "cli-stop-browser.mjs",
  "cli-stop-project.mjs",
  "fake-engine.mjs",
]) {
  await copyFile(
    join(root, "packages/runtime/tests", name),
    join(fixture, name),
  );
}
execFileSync(
  process.execPath,
  ["--test", "--test-concurrency=1", ...viewerTests, "cli-stop-browser.mjs"],
  {
    cwd: fixture,
    env: { ...process.env, CLI_TEST_BINARY: cli },
    stdio: "inherit",
  },
);
