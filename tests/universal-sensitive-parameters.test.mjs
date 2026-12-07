// Universal recorder privacy contract for explicit password parameters.
// Generated values stay in memory; the assertions read every public output and
// the persisted run journal to prove none of them carries the submitted bytes.
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  initializeWorkspace,
  openWorkspace,
} from "../packages/universal/vendor/tools/lib/workspace.mjs";
import {
  openRunJournal,
  readRunJournal,
} from "../packages/universal/vendor/tools/lib/run-journal.mjs";
import {
  validateDescriptor,
  validateParams,
} from "../packages/universal-runtime/src/catalog.mjs";
import { createDriverSession } from "../packages/universal-runtime/src/session.mjs";

async function filesUnder(directory) {
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name));
}

test("Universal accepts explicit password parameters with text semantics", () => {
  const descriptor = (type) => ({
    id: "sensitive-fixture",
    version: "1",
    label: "Sensitive parameter fixture",
    states: [
      { id: "ready", label: "Ready", parent: null, support: "supported" },
    ],
    commands: [
      {
        id: "submit",
        label: "Submit",
        params: {
          value: { type, label: "Private input", required: true, maxLength: 3 },
        },
      },
    ],
    recipes: [],
  });
  const adapter = {
    model: { id: "sensitive-fixture", version: "1" },
    handlers: { submit() {} },
  };
  const validated = validateDescriptor(descriptor("password"), adapter);
  assert.equal(validated.commands[0].params.value.type, "password");
  for (const value of ["", "é🙂", " a "])
    assert.deepEqual(validateParams(validated.commands[0], { value }), {
      value,
    });
  for (const value of [undefined, null, 3, false, {}, "four"])
    assert.throws(() => validateParams(validated.commands[0], { value }), {
      code: "invalid_parameters",
    });
});

test("Universal keeps submitted passwords out of reports, snapshots and the run journal", async (t) => {
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), "recorder-sensitive-")),
  );
  let writer, session;
  t.after(async () => {
    await session?.close();
    await writer?.close();
    await rm(directory, { recursive: true, force: true });
  });
  const source = await readFile(
    new URL("../packages/runtime/tests/fake-engine.mjs", import.meta.url),
    "utf8",
  );
  const passwordSource = source.replace(
    'type: "text", label: "Text"',
    'type: "password", label: "Text"',
  );
  assert.notEqual(
    passwordSource,
    source,
    "Fixture must declare the password wire type",
  );
  const enginePath = join(directory, "engine.mjs");
  await writeFile(enginePath, passwordSource, { mode: 0o700 });
  const config = {
    schemaVersion: 2,
    workspace: {
      id: "fixture",
      root: join(directory, "workspace"),
      journal: 1,
    },
    store: join(directory, "store"),
    registration: {
      projectId: "recorder",
      sourceRoot: join(directory, "source"),
    },
  };
  writer = await openRunJournal({
    workspace: await initializeWorkspace(config),
    installation: {
      id: "recorder",
      version: "1",
      model: { id: "test", version: "1" },
      sourceSha256: "a".repeat(64),
    },
  });
  const hookCalls = [];
  let received;
  session = await createDriverSession({
    enginePath,
    runJournal: {
      startRun: (run) => {
        hookCalls.push(run);
        return writer.begin(run);
      },
      beforeEffect: (intent) => {
        hookCalls.push(intent);
        return writer.beforeEffect(intent);
      },
    },
    page: { isClosed: () => false },
    adapter: {
      model: { id: "test", version: "1" },
      observe: () => ({
        connected: true,
        session: "recorder-fixture",
        facts: { text: "public fact", saved: false },
      }),
      handlers: {
        edit: async (params, execution) =>
          execution.effect(() => {
            received = params.text;
          }),
        save() {},
      },
    },
  });
  session.setSpeed("fast");
  assert.equal(
    (await session.snapshot()).descriptor.commands.find(
      ({ id }) => id === "edit",
    ).params.text.type,
    "password",
    "Viewer descriptor must carry the explicit password type",
  );
  const privateValue = `private-${randomUUID()}`;
  const result = await session.execute(
    "edit",
    { text: privateValue },
    (await session.snapshot()).revision,
  );
  assert.equal(result.execution, "completed");
  assert.notEqual(result.effect.status, "not_attempted");
  assert.equal(
    received === privateValue,
    true,
    "Handler must receive unchanged private input",
  );
  assert.equal(hookCalls.length >= 2, true, "Both journal barriers ran");
  const report = session.report({ runId: result.runId });
  await writer.finish({ runId: result.runId, report });
  await writer.close();
  writer = undefined;
  const reopened = await readRunJournal({
    workspace: await openWorkspace(config),
    runId: result.runId,
  });
  assert.equal(reopened.historyComplete, true);
  const leaks = [];
  for (const [name, value] of [
    ["result", result],
    ["session report", session.report()],
    ["run report", report],
    ["snapshot", await session.snapshot()],
    ["journal hook metadata", hookCalls],
    ["reopened journal", reopened],
  ])
    if (JSON.stringify(value).includes(privateValue)) leaks.push(name);
  for (const file of await filesUnder(directory)) {
    if (file === enginePath) continue;
    if ((await readFile(file)).includes(privateValue))
      leaks.push(file.slice(directory.length));
  }
  assert.deepEqual(
    leaks,
    [],
    "Submitted password must not appear in any report, snapshot or stored file",
  );
});
