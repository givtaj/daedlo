import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { isDeepStrictEqual, promisify } from "node:util";
import { buildStarterModel } from "../examples/starter/build-model.mjs";
import { createEngineClient } from "../packages/runtime/src/index.mjs";

// One browser run of the starter that passed: each question that the runtime
// asked the engine, with the answer it got.
const recorded = new URL("./fixtures/starter-run.jsonl", import.meta.url);
const run = (await readFile(recorded, "utf8"))
  .trimEnd()
  .split("\n")
  .map((line) => JSON.parse(line));

let folder, enginePath, model;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "daedlo-starter-run-"));
  ({ enginePath, model } = await buildStarterModel({
    output: folder,
    offline: true,
  }));
});
after(() => rm(folder, { recursive: true, force: true }));

// Names every field that differs by its path, and an item of a list by its id.
function differences(old, now, path = []) {
  if (isDeepStrictEqual(old, now)) return [];
  const isObject = (value) => value !== null && typeof value === "object";
  const isList = Array.isArray(old);
  if (!isObject(old) || !isObject(now) || isList !== Array.isArray(now))
    return [
      `${path.join(" ")}: ${JSON.stringify(old)} -> ${JSON.stringify(now)}`,
    ];
  return Object.keys({ ...old, ...now }).flatMap((key) => {
    const name = isList ? ((old[key] ?? now[key])?.id ?? key) : key;
    return differences(old[key], now[key], [...path, name]);
  });
}

// Asks the engine each recorded question again. The result has one entry for
// each changed answer: its line number in the file, and what changed.
async function changedAnswers() {
  const engine = createEngineClient(enginePath);
  const changed = new Map();
  try {
    for (const [index, { asked, answered }] of run.entries()) {
      const { op, observation } = asked;
      let question = asked;
      if (op === "command" || op === "recipe") {
        // As the runtime does, observe first and pass the fingerprint on. The
        // recorded question has its own only where that one was outdated.
        const observed = await engine.request({ op: "observe", observation });
        question = { fingerprint: observed.fingerprint, ...asked };
      }
      const { protocol, id, fingerprint, ...now } =
        await engine.request(question);
      const fields = differences(answered, now);
      if (fields.length) {
        const what = [op, asked.command ?? asked.recipe].join(" ").trimEnd();
        const line = index + 1;
        changed.set(line, `line ${line}, ${what}: ${fields.join("; ")}`);
      }
    }
  } finally {
    await engine.close();
  }
  return changed;
}

test("every answer of the recorded starter run is still the same", async () => {
  const changed = await changedAnswers();
  assert.ok(
    changed.size === 0,
    `${changed.size} of ${run.length} answers in tests/fixtures/starter-run.jsonl changed:\n` +
      [...changed.values()].join("\n") +
      "\nIf you meant this change, record a new run with `npm run test:starter -- --record` and commit it with the change.",
  );
});

test("a changed rule lists its own answers and nothing else, also in a new model version", async () => {
  // The rule goes last in `authorize`, so that a Save that was refused before
  // keeps its old reason.
  const source = join(model, "src/lib.rs");
  let text = await readFile(source, "utf8");
  for (const [old, now] of [
    [/"version":"[^"]*"/, '"version":"changed"'],
    [
      /"Edit a draft first"\)\);\s*\}/,
      `$&
        if matches!(command, Command::Save) && observation.facts.text.is_empty() {
            return Err(DriverError::new("command_disabled", "Write a note first"));
        }`,
    ],
  ]) {
    assert.match(
      text,
      old,
      "The starter's model no longer has the text that this test changes. Update the test.",
    );
    text = text.replace(old, now);
  }
  await writeFile(source, text);
  await promisify(execFile)("cargo", [
    "build",
    "--offline",
    "--bins",
    "--manifest-path",
    join(model, "Cargo.toml"),
    "--target-dir",
    join(folder, "target"),
  ]);

  // The hello answer carries the version. Beyond that, the rule changes every
  // answer that offered, allowed or checked Save while the note was empty.
  const expected = run.flatMap(({ asked, answered }, index) => {
    const { op, command } = asked;
    const emptyNote = (asked.before ?? asked.observation)?.facts.text === "";
    const save =
      op === "observe"
        ? answered.commands.find(({ id }) => id === "save").enabled
        : command === "save" && answered.ok;
    return op === "hello" || (emptyNote && save) ? [index + 1] : [];
  });
  assert.deepEqual([...(await changedAnswers()).keys()], expected);
});
