// Independent synthetic container conformance. Never use customer workspaces.
// Only the optional notebook-acceptance image includes this helper.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

const base = resolve(process.env.DAEDLO_R6_DATA ?? "/workspace"),
  root = join(base, "data"),
  output = join(base, "acceptance"),
  universal = process.env.DAEDLO_R6_UNIVERSAL ?? "/opt/daedlo/universal",
  runtimePath =
    process.env.DAEDLO_R6_RUNTIME ??
    "/opt/daedlo/packages/runtime/src/index.mjs",
  enginePath =
    process.env.DAEDLO_R6_ENGINE ?? "/opt/daedlo/models/notebook-engine",
  fixture = process.env.DAEDLO_R6_FIXTURE ?? "/opt/daedlo/examples/notebook",
  modelSource =
    process.env.DAEDLO_R6_MODEL_SOURCE ?? "/opt/daedlo/model-source",
  contextPath = process.env.DAEDLO_R6_CONTEXT ?? "/opt/daedlo/CONTEXT.json",
  origin = process.env.DAEDLO_R6_TARGET_ORIGIN ?? "http://fixture:4181";
const moduleAt = (path) => import(pathToFileURL(path));
const api = (name) => moduleAt(join(universal, "src", `${name}.mjs`));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (value) => JSON.parse(JSON.stringify(value));
const writeJson = (path, value) =>
  fs.writeFile(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
const readJson = async (path) => JSON.parse(await fs.readFile(path));
const baselinePath = join(output, "baseline.json");
const summary = (value) => process.stdout.write(JSON.stringify(value) + "\n");

async function assertOwnership(initialize = false) {
  const { assertContainerOwnership } = await moduleAt(
    process.env.DAEDLO_R6_OWNERSHIP_GUARD ??
      "/opt/daedlo/container/universal/ownership-guard.mjs",
  );
  return assertContainerOwnership({
    ownershipDirectory:
      process.env.DAEDLO_R6_OWNERSHIP_DIRECTORY ?? "/ownership",
    workspaceDirectory: base,
    initialize,
  });
}

async function closeAll(resources) {
  const failures = [];
  for (const resource of resources) {
    try {
      await resource?.close();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length)
    throw new AggregateError(
      failures,
      "Owned acceptance cleanup incomplete; retain all data and handles",
    );
}

async function metrics() {
  const response = await fetch(`${origin}/__acceptance/metrics`);
  assert.equal(response.status, 200, "Attached fixture must expose metrics");
  return response.json();
}

async function fixtureSnapshot() {
  const response = await fetch(`${origin}/__acceptance/snapshot`);
  assert.equal(
    response.status,
    200,
    "Attached fixture snapshot must be preserved",
  );
  const value = await response.json();
  assert.equal(value.format, "daedlo-notebook-conformance-snapshot/1");
  assert.ok(
    Array.isArray(value.notes.alpha) && Array.isArray(value.notes.beta),
  );
  return value;
}
const fixtureContents = ({ capturedAt, ...value }) => value;

async function fileSnapshot(directory) {
  const files = [];
  async function visit(path, relative) {
    const stat = await fs.lstat(path);
    assert.ok(!stat.isSymbolicLink(), "Synthetic data must not contain links");
    if (stat.isDirectory()) {
      for (const child of (await fs.readdir(path)).sort())
        await visit(join(path, child), join(relative, child));
    } else {
      assert.ok(stat.isFile());
      files.push({
        path: relative,
        bytes: stat.size,
        sha256: hash(await fs.readFile(path)),
      });
    }
  }
  await visit(directory, "");
  return files;
}

function authoritativeRows(directory = root) {
  const db = new DatabaseSync(join(directory, "workspace.sqlite"), {
    readOnly: true,
  });
  try {
    return json(
      Object.fromEntries(
        [
          "catalog_meta",
          "catalog_migrations",
          "targets",
          "target_revisions",
          "archive_imports",
          "evidence",
          "knowledge_records",
          "knowledge_revisions",
          "knowledge_reviews",
          "journal_compressions",
        ].map((table) => [
          table,
          db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(),
        ]),
      ),
    );
  } finally {
    db.close();
  }
}

async function reviewedSources() {
  const contextBytes = await fs.readFile(contextPath),
    context = JSON.parse(contextBytes),
    files = {};
  for (const expected of context.files.filter(
    (file) =>
      ["Cargo.toml", "Cargo.lock"].includes(file.path) ||
      file.path.startsWith("crates/daedlo-engine/") ||
      file.path.startsWith("examples/notebook-engine/"),
  )) {
    const bytes = await fs.readFile(join(modelSource, expected.path));
    assert.equal(
      hash(bytes),
      expected.sha256,
      `Actual Linux model build input ${expected.path}`,
    );
    files[expected.path] = bytes;
  }
  for (const required of [
    "Cargo.toml",
    "Cargo.lock",
    "examples/notebook-engine/Cargo.toml",
    "examples/notebook-engine/src/lib.rs",
    "crates/daedlo-engine/src/lib.rs",
  ])
    assert.ok(files[required], `Missing reviewed source ${required}`);
  for (const [local, source] of [
    ["adapter.mjs", "examples/notebook/adapter.mjs"],
    ["runner.mjs", "tests/fixtures/r6/runner.mjs"],
  ]) {
    const bytes =
      local === "runner.mjs"
        ? await fs.readFile(new URL("./runner.mjs", import.meta.url))
        : await fs.readFile(join(fixture, local));
    assert.equal(
      hash(bytes),
      context.files.find((file) => file.path === source)?.sha256,
      `Reviewed runner input ${source}`,
    );
    files[local] = bytes;
  }
  files["engine-identity.json"] = JSON.stringify({
    engineSha256: hash(await fs.readFile(enginePath)),
    contextSha256: hash(contextBytes),
  });
  return { files, context, contextSha256: hash(contextBytes) };
}

async function register(targetId, reviewed) {
  const { loadTools } = await api("tools"),
    { initializeWorkspace } = await loadTools("workspace"),
    { captureTargetRegistration, assertTargetRegistration } =
      await api("registration"),
    customer = join(base, "customer", targetId),
    sourceRoot = join(customer, "source"),
    store = join(customer, "manager"),
    configPath = join(customer, "config.json"),
    files = {
      "package.json": JSON.stringify({
        name: `r6-${targetId}`,
        version: "1.0.0",
        type: "module",
      }),
      "package-lock.json": JSON.stringify({
        lockfileVersion: 3,
        packages: { "": {} },
      }),
      ...reviewed.files,
    };
  for (const [name, bytes] of Object.entries(files)) {
    await fs.mkdir(dirname(join(sourceRoot, name)), { recursive: true });
    await fs.writeFile(join(sourceRoot, name), bytes, { flag: "wx" });
  }
  await fs.mkdir(store);
  const config = {
    schemaVersion: 2,
    workspace: { id: "container-conformance", root, journal: 1 },
    store,
    frontend: { name: "Notebook", targetOrigin: origin },
    catalog: {
      channel: "preview",
      trustedKeys: [{ id: "fixture", publicKeyFile: "publisher.pem" }],
    },
    registration: {
      schemaVersion: 1,
      projectId: targetId,
      sourceRoot,
      files: Object.keys(files),
      model: { id: "notebook", version: "1" },
      interfaces: {
        launcher: 1,
        nodeAdapter: 1,
        rustModel: 1,
        protocol: 1,
        capabilities: [],
      },
      node: { packageJson: "package.json", packageLock: "package-lock.json" },
      rust: {
        manifest: "Cargo.toml",
        lock: "Cargo.lock",
        binary: "notebook-engine",
      },
      launcher: "runner.mjs",
      hooks: { acceptance: "runner.mjs", health: "runner.mjs" },
    },
  };
  await writeJson(configPath, config);
  const workspace = await initializeWorkspace(config),
    { target } = await captureTargetRegistration({
      configPath,
      id: targetId,
      label: "Notebook",
      environment: targetId === "target-a" ? "Development" : "Separate review",
      authProfileRef: `isolated-${targetId}`,
    });
  await assertTargetRegistration(target, root);
  return { target, workspace };
}

async function seed() {
  assert.equal(
    process.platform,
    "linux",
    "Acceptance must execute the real Linux artifacts",
  );
  assert.notEqual(process.getuid(), 0, "Acceptance must run as non-root");
  const engineBytes = await fs.readFile(enginePath);
  assert.deepEqual(
    [...engineBytes.subarray(0, 4)],
    [127, 69, 76, 70],
    "Engine must be ELF, never a host macOS binary",
  );
  await fs.mkdir(output, { recursive: true });
  await assert.rejects(fs.stat(baselinePath), { code: "ENOENT" });
  assert.deepEqual(await metrics(), { writes: 0, postRequests: 0 });
  const { loadTools } = await api("tools"),
    { openRunJournal } = await loadTools("run-journal"),
    { createNinjaEvidence } = await moduleAt(
      join(universal, "vendor/tools/lib/ninja-evidence.mjs"),
    ),
    { openCatalog, upgradeCatalog } = await api("catalog"),
    { createEvidenceStore } = await api("evidence"),
    { compressJournal } = await api("journal-compression"),
    runtime = await moduleAt(runtimePath),
    reviewed = await reviewedSources(),
    { chromium } = createRequire(runtimePath)("playwright"),
    runtimePackage = await readJson(
      resolve(dirname(runtimePath), "../package.json"),
    ),
    browser = await chromium.launch({ headless: true }),
    fixtures = [];
  let catalog, evidence, passed;
  try {
    async function save(f, journal) {
      const writer = journal
        ? await openRunJournal({
            workspace: f.workspace,
            installation: f.installation,
          })
        : null;
      let driver;
      try {
        const { createContainerDriverSession } = await moduleAt(
          join(f.target.sourceRoot, "runner.mjs"),
        );
        driver = await createContainerDriverSession({
          runtime,
          page: f.page,
          context: f.context,
          enginePath,
          ...(writer
            ? {
                runJournal: {
                  startRun: (v) => writer.begin(v),
                  beforeEffect: (v) => writer.beforeEffect(v),
                },
              }
            : {}),
        });
        driver.setSpeed("fast");
        const result = await driver.runRecipe(
            "save_example",
            (await driver.snapshot()).revision,
          ),
          report = driver.report({ runId: result.runId });
        await writeJson(join(output, `run-${result.runId}.json`), {
          targetId: f.target.id,
          result,
          report,
          metrics: await metrics(),
        });
        assert.equal(result.execution, "completed");
        assert.equal(result.outcome.kind, "success");
        assert.equal(result.effect.status, "saved");
        if (writer) await writer.finish({ runId: result.runId, report });
        return { runId: result.runId, result, report };
      } finally {
        await driver?.close();
        await writer?.close();
      }
    }
    for (const [id, session] of [
      ["target-a", "alpha"],
      ["target-b", "beta"],
    ]) {
      const f = {
        ...(await register(id, reviewed)),
        context: await browser.newContext(),
      };
      f.installation = {
        id: `linux-${id}`,
        version: runtimePackage.version,
        sourceSha256: f.target.sourceSha256,
        model: f.target.model,
      };
      await f.context.addCookies([
        {
          name: "notebook_session",
          value: session,
          url: origin,
          httpOnly: true,
          sameSite: "Strict",
        },
      ]);
      f.page = await f.context.newPage();
      await f.page.goto(origin);
      await f.page.waitForFunction(
        (value) => document.body.dataset.session === value,
        session,
      );
      f.legacy = await save(f, false);
      const archiveRoot = join(base, "customer", id, "reports"),
        archive = createNinjaEvidence({
          root: archiveRoot,
          installation: f.installation,
        });
      await archive.retain(f.legacy.result, () => f.legacy.report);
      await archive.drain();
      f.sourceFile = join(archiveRoot, (await fs.readdir(archiveRoot))[0]);
      f.journal = await save(f, true);
      f.image = await f.page.screenshot();
      fixtures.push(f);
    }
    assert.deepEqual(await metrics(), { writes: 4, postRequests: 4 });
    catalog = await openCatalog({ root, create: true });
    evidence = await createEvidenceStore({ root, catalog });
    for (const f of fixtures) {
      f.target = await catalog.registerTarget(f.target);
      await catalog.indexTarget(f.target.id);
      await catalog.importManagedArchive({
        targetId: f.target.id,
        expectedTargetRevision: 1,
        sourceFile: f.sourceFile,
      });
      f.attached = await evidence.put({
        targetId: f.target.id,
        runId: f.journal.runId,
        label: `Linux saved note ${f.target.id}`,
        mediaType: "image/png",
        bytes: f.image,
        expectedTargetRevision: 1,
      });
      const refs = [
        {
          runId: f.journal.runId,
          eventSequence: null,
          evidenceId: f.attached.id,
        },
      ];
      f.knowledge = await catalog.createRecord({
        targetId: f.target.id,
        expectedTargetRevision: 1,
        kind: "knowledge",
        title: `Linux save guidance ${f.target.id}`,
        body: "Independent synthetic save readback passed.",
        refs,
      });
      await catalog.reviewRecord({
        targetId: f.target.id,
        recordId: f.knowledge.id,
        expectedRevision: 1,
        expectedTargetRevision: 1,
        decision: "accepted",
        note: "Reviewed against retained Linux browser evidence.",
      });
      await catalog.reviseRecord({
        targetId: f.target.id,
        recordId: f.knowledge.id,
        expectedRevision: 1,
        expectedTargetRevision: 1,
        title: `Linux save guidance ${f.target.id}`,
        body: "Current reviewed guidance with retained prior review.",
        refs,
      });
      await catalog.reviewRecord({
        targetId: f.target.id,
        recordId: f.knowledge.id,
        expectedRevision: 2,
        expectedTargetRevision: 1,
        decision: "accepted",
        note: "Second reviewed revision.",
      });
      f.history = await catalog.getRun({
        targetId: f.target.id,
        runId: f.journal.runId,
      });
    }
    await evidence.close();
    evidence = null;
    await catalog.close();
    catalog = null;
    await upgradeCatalog({ root, toVersion: 4 });
    for (const f of fixtures) {
      const result = await compressJournal({
        root,
        targetId: f.target.id,
        runId: f.journal.runId,
        replace: true,
      });
      assert.equal(result.state, "active");
      assert.ok(result.plainBytesRemoved > 0);
    }
    fixtures[0].latest = await save(fixtures[0], true);
    assert.deepEqual(await metrics(), { writes: 5, postRequests: 5 });
    catalog = await openCatalog({ root });
    evidence = await createEvidenceStore({ root, catalog });
    const targets = [];
    for (const f of fixtures) {
      await catalog.indexTarget(f.target.id, { rebuild: true });
      assert.deepEqual(
        await catalog.getRun({ targetId: f.target.id, runId: f.journal.runId }),
        f.history,
      );
      const entry = {
        target: f.target,
        workspace: f.workspace,
        installation: f.installation,
        history: f.history,
        legacy: await catalog.getImportedRun({
          targetId: f.target.id,
          runId: f.legacy.runId,
        }),
        evidenceId: f.attached.id,
        evidenceSha256: hash(f.image),
        knowledge: await catalog.getRecord({
          targetId: f.target.id,
          recordId: f.knowledge.id,
        }),
        oldKnowledge: await catalog.getRecord({
          targetId: f.target.id,
          recordId: f.knowledge.id,
          revision: 1,
        }),
        ...(f.latest
          ? {
              latest: await catalog.getRun({
                targetId: f.target.id,
                runId: f.latest.runId,
              }),
            }
          : {}),
      };
      assert.equal(entry.knowledge.state, "accepted");
      assert.equal(entry.oldKnowledge.state, "superseded");
      targets.push(entry);
    }
    await evidence.close();
    evidence = null;
    await catalog.close();
    catalog = null;
    const baseline = {
      format: "daedlo-container-conformance/1",
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      uid: process.getuid(),
      engineSha256: hash(engineBytes),
      browser: browser.version(),
      context: reviewed.context,
      contextSha256: reviewed.contextSha256,
      metrics: await metrics(),
      fixtureSnapshot: await fixtureSnapshot(),
      targets,
      rows: authoritativeRows(),
      files: await fileSnapshot(root),
      customerFiles: await fileSnapshot(join(base, "customer")),
    };
    await writeJson(baselinePath, baseline);
    passed = {
      status: "PASS",
      stage: "seed",
      platform: baseline.platform,
      arch: baseline.arch,
      deliberateWrites: 5,
      targets: targets.map((v) => v.target.id),
    };
  } finally {
    await closeAll([evidence, catalog, browser]);
  }
  summary(passed);
}

async function check() {
  const baseline = await readJson(baselinePath),
    { openCatalog } = await api("catalog"),
    { createEvidenceStore } = await api("evidence"),
    catalog = await openCatalog({ root }),
    evidence = await createEvidenceStore({ root, catalog });
  try {
    assert.deepEqual(
      await metrics(),
      baseline.metrics,
      "History and replacement must issue no application POST, including deduplicated attempts",
    );
    assert.deepEqual(
      fixtureContents(await fixtureSnapshot()),
      fixtureContents(baseline.fixtureSnapshot),
      "Every independently saved application note and POST counter remains identical",
    );
    assert.deepEqual(
      authoritativeRows(),
      baseline.rows,
      "Authoritative rows and compressed BLOBs must survive unchanged",
    );
    for (const f of baseline.targets) {
      const targetId = f.target.id;
      assert.deepEqual(json(await catalog.getTarget(targetId)), f.target);
      await catalog.indexTarget(targetId, { rebuild: true });
      for (const expected of [f.history, f.latest].filter(Boolean))
        assert.deepEqual(
          json(await catalog.getRun({ targetId, runId: expected.runId })),
          expected,
        );
      assert.deepEqual(
        json(await catalog.getImportedRun({ targetId, runId: f.legacy.runId })),
        f.legacy,
      );
      assert.equal(
        hash(
          (await evidence.read({ targetId, evidenceId: f.evidenceId })).bytes,
        ),
        f.evidenceSha256,
      );
      assert.deepEqual(
        json(await catalog.getRecord({ targetId, recordId: f.knowledge.id })),
        f.knowledge,
      );
      assert.deepEqual(
        json(
          await catalog.getRecord({
            targetId,
            recordId: f.knowledge.id,
            revision: 1,
          }),
        ),
        f.oldKnowledge,
      );
      await assert.rejects(
        evidence.read({
          targetId: targetId === "target-a" ? "target-b" : "target-a",
          evidenceId: f.evidenceId,
        }),
      );
    }
    assert.deepEqual(authoritativeRows(), baseline.rows);
    const after = await fileSnapshot(root);
    for (const file of baseline.files.filter(
      (v) => !v.path.startsWith("workspace.sqlite"),
    ))
      assert.deepEqual(
        after.find((v) => v.path === file.path),
        file,
        `Retain ${file.path}`,
      );
    assert.deepEqual(
      await fileSnapshot(join(base, "customer")),
      baseline.customerFiles,
    );
    assert.deepEqual(await metrics(), baseline.metrics);
  } finally {
    await closeAll([evidence, catalog]);
  }
  summary({
    status: "PASS",
    stage: "check",
    targets: 2,
    replayedPosts: 0,
    originalFilesRetained: true,
  });
}

async function backupRestore() {
  const baseline = await readJson(baselinePath),
    { backupWorkspace, verifyWorkspaceBackup, restoreWorkspace } =
      await api("workspace-backup"),
    { openCatalog } = await api("catalog"),
    { createEvidenceStore } = await api("evidence"),
    backup = join(output, "full-backup"),
    restored = join(base, "restored"),
    originalRows = authoritativeRows(),
    before = await fileSnapshot(root),
    db = new DatabaseSync(join(root, "workspace.sqlite"), { readOnly: true });
  let runIds;
  try {
    runIds = db
      .prepare("SELECT target_id,run_id FROM runs ORDER BY target_id,run_id")
      .all();
  } finally {
    db.close();
  }
  const histories = [],
    source = await openCatalog({ root });
  try {
    for (const row of runIds)
      histories.push({
        targetId: row.target_id,
        history: json(
          await source.getRun({ targetId: row.target_id, runId: row.run_id }),
        ),
      });
  } finally {
    await source.close();
  }
  assert.equal(
    (await backupWorkspace({ root, output: backup })).catalogVersion,
    4,
  );
  const verified = await verifyWorkspaceBackup({ backup });
  assert.equal(verified.catalogVersion, 4);
  const backupBefore = await fileSnapshot(backup);
  assert.equal(
    (await restoreWorkspace({ backup, root: restored, catalogVersion: 4 }))
      .restored,
    true,
  );
  const logicalRows = (rows) => ({
    ...rows,
    journal_compressions: rows.journal_compressions.map(
      ({ binding_dev, binding_ino, ...value }) => value,
    ),
  });
  const restoredRows = authoritativeRows(restored);
  assert.deepEqual(
    logicalRows(restoredRows),
    logicalRows(originalRows),
    "Only current compression bindings may differ after copy; exact BLOB, metadata and all other authoritative rows remain identical",
  );
  for (const row of restoredRows.journal_compressions) {
    const stat = await fs.stat(
      join(
        restored,
        "projects",
        row.target_id,
        "run-journals",
        row.run_id + ".jsonl",
      ),
      { bigint: true },
    );
    assert.equal(row.binding_dev, String(stat.dev));
    assert.equal(row.binding_ino, String(stat.ino));
    assert.equal(row.replacement, null);
  }
  const catalog = await openCatalog({ root: restored }),
    evidence = await createEvidenceStore({ root: restored, catalog });
  try {
    for (const expected of histories)
      assert.deepEqual(
        json(
          await catalog.getRun({
            targetId: expected.targetId,
            runId: expected.history.runId,
          }),
        ),
        expected.history,
      );
    for (const f of baseline.targets) {
      const targetId = f.target.id;
      assert.deepEqual(json(await catalog.getTarget(targetId)), f.target);
      assert.deepEqual(
        json(await catalog.getImportedRun({ targetId, runId: f.legacy.runId })),
        f.legacy,
      );
      assert.equal(
        hash(
          (await evidence.read({ targetId, evidenceId: f.evidenceId })).bytes,
        ),
        f.evidenceSha256,
      );
      assert.deepEqual(
        json(await catalog.getRecord({ targetId, recordId: f.knowledge.id })),
        f.knowledge,
      );
      assert.deepEqual(
        json(
          await catalog.getRecord({
            targetId,
            recordId: f.knowledge.id,
            revision: 1,
          }),
        ),
        f.oldKnowledge,
      );
      await catalog.indexTarget(targetId, { rebuild: true });
    }
    for (const expected of histories)
      assert.deepEqual(
        json(
          await catalog.getRun({
            targetId: expected.targetId,
            runId: expected.history.runId,
          }),
        ),
        expected.history,
      );
  } finally {
    await closeAll([evidence, catalog]);
  }
  assert.deepEqual(
    await fileSnapshot(root),
    before,
    "Backup/restore must preserve every original workspace file byte",
  );
  assert.deepEqual(
    await fileSnapshot(backup),
    backupBefore,
    "Restore must preserve every backup file byte",
  );
  assert.deepEqual(
    await fileSnapshot(join(base, "customer")),
    baseline.customerFiles,
  );
  assert.deepEqual(await metrics(), baseline.metrics);
  assert.deepEqual(
    fixtureContents(await fixtureSnapshot()),
    fixtureContents(baseline.fixtureSnapshot),
  );
  const result = {
    status: "PASS",
    stage: "backup-restore",
    backup,
    restored,
    catalogVersion: 4,
    originalBytesPreserved: true,
    backupsRetained: true,
    compressedProvenanceRetained: true,
    replayedPosts: 0,
    restoredJournals: histories.length,
  };
  await writeJson(join(output, "backup-restore.json"), result);
  summary(result);
}

async function crashWriter() {
  const baseline = await readJson(baselinePath),
    f = baseline.targets[0],
    { loadTools } = await api("tools"),
    { openRunJournal } = await loadTools("run-journal"),
    { initializeWorkspace } = await loadTools("workspace"),
    { assertTargetRegistration } = await api("registration"),
    verified = await assertTargetRegistration(f.target, root),
    workspace = await initializeWorkspace(verified.config),
    writer = await openRunJournal({
      workspace,
      installation: f.installation,
    }),
    first = f.history.events[0].payload,
    runId = process.env.DAEDLO_R6_CRASH_RUN ?? "container-interrupted";
  await writer.begin({
    runId,
    command: first.command,
    recipe: first.recipe,
    startedAt: new Date().toISOString(),
    identity: first.identity,
  });
  await writer.beforeEffect({ runId, command: "save", effectIndex: 1 });
  const journalPath = join(f.workspace.journalRoot, runId + ".jsonl"),
    receipt = {
      pid: process.pid,
      runId,
      targetId: f.target.id,
      journalPath,
      sha256: hash(await fs.readFile(journalPath)),
      metrics: await metrics(),
    };
  await writeJson(join(output, runId + ".json"), receipt);
  summary({ status: "READY", stage: "crash-writer", pid: process.pid, runId });
  // Intentionally remain open for the owning test to SIGKILL this process or its
  // container. Never install a signal handler which would hide the crash cut.
  setInterval(() => {}, 60000);
}

async function recover() {
  const runId = process.env.DAEDLO_R6_CRASH_RUN ?? "container-interrupted",
    receipt = await readJson(join(output, runId + ".json")),
    { inspectJournalRecovery, recoverJournal } = await api("backup-recovery"),
    { openCatalog } = await api("catalog"),
    options = { root, targetId: receipt.targetId };
  assert.equal(hash(await fs.readFile(receipt.journalPath)), receipt.sha256);
  const inspected = await inspectJournalRecovery(options);
  assert.equal(inspected.status, "recoverable");
  assert.equal(
    (await recoverJournal({ ...options, receipt: inspected.receipt }))
      .recovered,
    1,
  );
  assert.equal((await inspectJournalRecovery(options)).status, "complete");
  assert.equal(hash(await fs.readFile(receipt.journalPath)), receipt.sha256);
  const catalog = await openCatalog({ root });
  try {
    await catalog.indexTarget(receipt.targetId);
    const history = await catalog.getRun({ targetId: receipt.targetId, runId });
    assert.equal(history.status, "incomplete");
    assert.equal(history.recovery.execution, "interrupted");
    assert.equal(history.recovery.effect.status, "uncertain");
  } finally {
    await catalog.close();
  }
  assert.deepEqual(await metrics(), receipt.metrics);
  summary({
    status: "PASS",
    stage: "recover",
    journalBytesUnchanged: true,
    replayedPosts: 0,
  });
}

// This is an explicit read-only diagnostic after the normal entrypoint refuses.
// It must not open SQLite, index, migrate, retire locks or invoke R2 recovery.
async function refuseOwnership(code) {
  const before = await fileSnapshot(base),
    baseline = await readJson(baselinePath),
    runId = process.env.DAEDLO_R6_CRASH_RUN ?? "container-interrupted",
    receipt = await readJson(join(output, runId + ".json")),
    original = await fs.readFile(receipt.journalPath);
  assert.equal(hash(original), receipt.sha256);
  await assert.rejects(assertOwnership(false), { code });
  assert.deepEqual(await fs.readFile(receipt.journalPath), original);
  const events = original
    .toString("utf8")
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    events.map((event) => event.type),
    ["run_started", "effect_intent"],
  );
  assert.ok(events.every((event) => event.runId === runId));
  assert.deepEqual(await metrics(), baseline.metrics);
  assert.deepEqual(
    fixtureContents(await fixtureSnapshot()),
    fixtureContents(baseline.fixtureSnapshot),
  );
  assert.deepEqual(
    await fileSnapshot(base),
    before,
    "Lost or unready ownership inspection must preserve every workspace byte, including catalog, lock and generation binding",
  );
  summary({
    status: "PASS",
    stage:
      code === "container_ownership_changed"
        ? "foreign-owner-refused"
        : "unready-owner-refused",
    code,
    wholeWorkspaceUnchanged: true,
    journalBytesUnchanged: true,
    retainedUnfinishedIntent: true,
    replayedPosts: 0,
  });
}

async function serveFixture() {
  const { createNotebookServer } = await moduleAt(join(fixture, "server.mjs")),
    app = await createNotebookServer(),
    port = Number(process.env.DAEDLO_R6_FIXTURE_PORT ?? 4181);
  assert.ok(Number.isInteger(port) && port >= 0 && port <= 65535);
  let postRequests = 0;
  const proxy = http.createServer(async (req, res) => {
    if (!req.url?.startsWith("/") || req.url.startsWith("//")) {
      res.writeHead(400);
      res.end();
      return;
    }
    if (req.method === "GET" && req.url === "/__acceptance/snapshot") {
      try {
        const notes = {};
        for (const session of ["alpha", "beta"]) {
          const response = await fetch(new URL("/api/notes", app.url), {
            headers: { Cookie: `notebook_session=${session}` },
          });
          assert.equal(response.status, 200);
          notes[session] = (await response.json()).items;
        }
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(
          JSON.stringify({
            format: "daedlo-notebook-conformance-snapshot/1",
            capturedAt: new Date().toISOString(),
            metrics: { writes: app.writes, postRequests },
            notes,
          }),
        );
      } catch {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "fixture_snapshot_failed" }));
      }
      return;
    }
    if (req.method === "GET" && req.url === "/__acceptance/metrics") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ writes: app.writes, postRequests }));
      return;
    }
    if (req.method === "POST" && req.url === "/api/notes") postRequests++;
    const upstream = http.request(
      new URL(req.url, app.url),
      { method: req.method, headers: req.headers },
      (response) => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      },
    );
    upstream.on("error", () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(port, "0.0.0.0", resolve);
  });
  summary({ status: "READY", stage: "fixture", port: proxy.address().port });
  process.once("SIGTERM", async () => {
    await new Promise((done) => {
      proxy.close(done);
      proxy.closeAllConnections();
    });
    await app.close();
  });
}

const commands = {
  seed,
  check,
  "backup-restore": backupRestore,
  fixture: serveFixture,
  "crash-writer": crashWriter,
  recover,
  "refuse-foreign": () => refuseOwnership("container_ownership_changed"),
  "refuse-unready": () => refuseOwnership("container_ownership_unproven"),
};
const command = process.argv[2];
assert.ok(
  Object.hasOwn(commands, command),
  "Use seed, check, backup-restore, fixture, crash-writer, recover, refuse-foreign or refuse-unready",
);
if (!["fixture", "refuse-foreign", "refuse-unready"].includes(command))
  await assertOwnership(command === "seed");
await commands[command]();
