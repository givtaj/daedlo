// A customer-owned integration for the R6 Linux notebook model. The only
// product code used for both registration and execution is inside the image.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { createDriverSession, createResourceScope } from "/opt/daedlo/packages/recorder/src/index.mjs";
import { openCatalog } from "/opt/daedlo/universal/src/catalog.mjs";
import { assertTargetRegistration } from "/opt/daedlo/universal/src/registration.mjs";
import { loadTools } from "/opt/daedlo/universal/src/tools.mjs";

const targetId = "d1-notebook";
const root = "/workspace/data";
const project = "/workspace/notebook";
const source = join(project, "source");
const configPath = join(project, "config.json");
const origin = "http://fixture:4181";
const engine = "/integration/notebook-engine";
const recorderPackage = "/opt/daedlo/packages/recorder/package.json";
const model = { id: "notebook", version: "1" };
const json = (value) => JSON.stringify(value) + "\n";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const exclusive = (path, data) => writeFile(path, data, { flag: "wx", mode: 0o600 });

async function register() {
  const store = join(project, "store");
  await mkdir(store, { recursive: true });
  const files = {
    "package.json": json({ name: targetId, version: "1.0.0", private: true, type: "module" }),
    "package-lock.json": json({ name: targetId, lockfileVersion: 3, packages: { "": {} } }),
    "runner.mjs": await readFile(new URL(import.meta.url)),
    "adapter.mjs": await readFile("/integration/adapter.mjs"),
    "engine.json": json({ sha256: hash(await readFile(engine)) }),
  };
  for (const name of ["Cargo.toml", "Cargo.lock", "crates/daedlo-engine/Cargo.toml",
    "crates/daedlo-engine/src/lib.rs", "crates/daedlo-engine/src/protocol.rs",
    "examples/notebook-engine/Cargo.toml", "examples/notebook-engine/src/lib.rs", "examples/notebook-engine/src/main.rs"]) {
    files[name] = await readFile(join("/integration/model-source", name));
  }
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(source, name);
    await mkdir(dirname(path), { recursive: true });
    await exclusive(path, bytes);
  }
  const config = {
    schemaVersion: 2, workspace: { id: "d1-container", root, journal: 1 }, store,
    frontend: { name: "D1 Notebook", targetOrigin: origin },
    registration: {
      schemaVersion: 1, projectId: targetId, sourceRoot: source, files: Object.keys(files), model,
      interfaces: { launcher: 1, nodeAdapter: 1, rustModel: 1, protocol: 1, capabilities: [] },
      node: { packageJson: "package.json", packageLock: "package-lock.json" },
      rust: { manifest: "Cargo.toml", lock: "Cargo.lock", binary: "notebook-engine" },
      launcher: "runner.mjs", hooks: { acceptance: "runner.mjs", health: "runner.mjs" },
    },
  };
  await exclusive(configPath, json(config));
  await promisify(execFile)("daedlo-universal", ["register", "--config", configPath, "--id", targetId,
    "--name", "D1 Notebook", "--environment", "Container proof", "--auth-profile", "d1-synthetic"]);
  return { targetId, workspace: root };
}

async function save() {
  // Refuse a second dispatch even if a previous attempt lost its response.
  await exclusive(join(project, "save.claim"), "save_example\n");
  const catalog = await openCatalog({ root });
  let captured;
  try { captured = await assertTargetRegistration(await catalog.getTarget(targetId), root); }
  finally { await catalog.close(); }
  assert.deepEqual(await readFile(new URL(import.meta.url)), await readFile(join(source, "runner.mjs")));
  const expected = JSON.parse(await readFile(join(source, "engine.json")));
  assert.equal(hash(await readFile(engine)), expected.sha256);
  const { openWorkspace } = await loadTools("workspace");
  const { openRunJournal } = await loadTools("run-journal");
  const { createNotebookAdapter } = await import(join(source, "adapter.mjs"));
  const { chromium } = createRequire(recorderPackage)("playwright");
  const pkg = JSON.parse(await readFile(recorderPackage));
  const scope = createResourceScope();
  const own = (resource, label) => scope.own(resource, { label, close: (owned) => owned.close() });
  try {
    const browser = own(await chromium.launch({ headless: true }), "Chromium");
    const context = own(await browser.newContext(), "context");
    await context.addCookies([{ name: "notebook_session", value: "alpha", url: origin, httpOnly: true, sameSite: "Strict" }]);
    const page = await context.newPage();
    await page.goto(origin);
    await page.locator('body[data-session="alpha"][data-phase="ready"]').waitFor();
    const installation = { id: "d1-recorder", version: pkg.version, sourceSha256: captured.target.sourceSha256, model };
    const writer = own(await openRunJournal({ workspace: await openWorkspace(captured.config), installation }), "journal");
    const driver = own(await createDriverSession({ page, context, enginePath: engine, adapter: createNotebookAdapter(page),
      runJournal: { startRun: (run) => writer.begin(run), beforeEffect: (intent) => writer.beforeEffect(intent) },
    }), "notebook driver");
    driver.setSpeed("fast");
    const before = await driver.observe();
    assert.equal(before.identity.runtime, `${pkg.name}@${pkg.version}`);
    const result = await driver.runRecipe("save_example", before.revision);
    const report = driver.report({ runId: result.runId });
    await writer.finish({ runId: result.runId, report });
    await exclusive(join(project, "report.json"), json(report));
    assert.equal(result.execution, "completed");
    assert.equal(result.outcome.kind, "success");
    assert.equal(result.effect.status, "saved");
    assert.equal(report.lastResult.runId, result.runId);
    return { runId: result.runId, targetId, execution: result.execution, effect: result.effect.status };
  } finally { await scope.close(); }
}

const [operation, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0);
assert.ok(["init", "save"].includes(operation));
console.log(json(await (operation === "init" ? register() : save())).trim());
