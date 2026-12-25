// What a first user reads in results and reports: a clear passed field (#102),
// flows that name the result they expect, page evidence for steps that did not
// pass (#101), every completed run (#103), model-declared writes (#105) and
// one-step long fills (#104).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDriverSession } from "../src/session.mjs";

const engineSource = await readFile(
  new URL("./fake-engine.mjs", import.meta.url),
  "utf8",
);

async function fixture(
  t,
  { config = {}, adapter: extra = {}, page = {}, ...options } = {},
) {
  const folder = await mkdtemp(join(tmpdir(), "daedlo-first-run-"));
  const enginePath = join(folder, "engine.mjs");
  await writeFile(enginePath, engineSource, { mode: 0o755 });
  await writeFile(join(folder, "fixture-config.json"), JSON.stringify(config));
  const facts = { text: "original", saved: false };
  const calls = { effectStatus: 0 };
  const adapter = {
    model: { id: "test", version: "1" },
    observe: async () => ({
      connected: true,
      session: "alpha",
      facts: { ...facts },
    }),
    handlers: {
      edit: async (params, x) =>
        x.effect(() => {
          facts.text = params.text;
          facts.saved = false;
        }),
      // Clicks Save, but the application does not save: recoverable_error.
      save: async (_, x) => x.effect(() => {}),
    },
    ...extra,
  };
  if (extra.effectStatus) {
    const hook = extra.effectStatus;
    adapter.effectStatus = (context) => {
      calls.effectStatus++;
      return hook(context);
    };
  }
  const driver = await createDriverSession({
    page: { isClosed: () => false, ...page },
    enginePath,
    adapter,
    ...options,
  });
  t.after(async () => {
    await driver.close();
    await rm(folder, { recursive: true, force: true });
  });
  const command = async (id, params = {}) =>
    driver.execute(id, params, (await driver.snapshot()).revision);
  return { driver, facts, calls, command };
}

test("passed is true only when a step completed with a success outcome", async (t) => {
  const f = await fixture(t);
  const edited = await f.command("edit", { text: "draft" });
  assert.equal(edited.ok, true);
  assert.equal(edited.passed, true);
  const unsaved = await f.command("save");
  assert.equal(unsaved.ok, true, "ok still means the step ran");
  assert.equal(unsaved.execution, "completed");
  assert.equal(unsaved.outcome.kind, "recoverable_error");
  assert.equal(unsaved.passed, false, "a step that did not succeed");
  assert.equal(
    f.driver.report({ runId: unsaved.runId }).lastResult.passed,
    false,
  );
  const refused = await f.driver.execute("save", {}, "");
  assert.equal(refused.execution, "rejected");
  assert.equal(refused.passed, false);
  const unknown = await f.driver.startPresentation("missing", "x");
  assert.equal(unknown.passed, false);
});

test("passed is false when a step fails or its cleanup is incomplete", async (t) => {
  let failCleanup = false;
  const f = await fixture(t, {
    adapter: {
      endRun() {
        if (failCleanup) throw Error("cleanup failed");
      },
      handlers: {
        edit: async (params, x) =>
          x.effect(() => {
            if (params.text === "fail") throw Error("handler failed");
          }),
        save: async (_, x) => x.effect(() => {}),
      },
    },
  });
  const failed = await f.command("edit", { text: "fail" });
  assert.equal(failed.execution, "failed");
  assert.equal(failed.passed, false);
  failCleanup = true;
  const incomplete = await f.command("edit", { text: "fine" });
  assert.equal(incomplete.outcome.kind, "success");
  assert.equal(incomplete.cleanupFailed, true);
  assert.equal(incomplete.passed, false);
});

const refusal = { kind: "validation", label: "Write a note before saving" };
const flow = async (f) =>
  f.driver.runRecipe("sample", (await f.driver.snapshot()).revision);

test("a flow that expects a refusal passes when its last step is refused that way", async (t) => {
  const f = await fixture(t, {
    config: { expects: "validation", verifyOutcomes: { save: refusal } },
    presentations: [
      {
        id: "refused-save",
        title: "An empty note is refused",
        recipe: "sample",
        stages: [
          { title: "Edit", holdMs: 0 },
          { title: "Refused", holdMs: 0 },
        ],
      },
    ],
  });
  const result = await flow(f);
  assert.equal(result.passed, true);
  assert.equal(result.expected, "validation");
  assert.equal(result.execution, "completed");
  assert.deepEqual(result.outcome, refusal, "The outcome stays as observed");
  const { progress } = await f.driver.snapshot();
  assert.deepEqual([progress.step, progress.total], [2, 2]);
  assert.deepEqual(
    f.driver.report({ runId: result.runId }).lastResult,
    result,
    "The report says the same",
  );
  const presented = await f.driver.startPresentation(
    "refused-save",
    (await f.driver.snapshot()).revision,
  );
  assert.equal(presented.passed, true);
  assert.equal(presented.presentation.status, "completed");
});

for (const [name, verifyOutcomes, step] of [
  ["the application accepts", { save: { kind: "success", label: "Saved" } }, 1],
  ["the result is unknown", { save: { kind: "unknown", label: "Unseen" } }, 1],
  [
    "it is refused another way",
    { save: { kind: "recoverable_error", label: "Try again" } },
    1,
  ],
  ["an earlier step is refused", { edit: refusal, save: refusal }, 0],
])
  test(`a flow that expects a refusal does not pass when ${name}`, async (t) => {
    const f = await fixture(t, {
      config: { expects: "validation", verifyOutcomes },
    });
    const result = await flow(f);
    assert.equal(result.execution, "completed");
    assert.equal(result.passed, false);
    assert.equal(result.expected, "validation");
    assert.equal(
      (await f.driver.snapshot()).progress.step,
      step,
      "The step that ended the flow is not a finished step",
    );
  });

test("a rejected, stopped or uncleaned run is never the expected refusal", async (t) => {
  let during = () => {};
  let failCleanup = false;
  const f = await fixture(t, {
    config: { expects: "validation", verifyOutcomes: { save: refusal } },
    adapter: {
      handlers: {
        edit: async (_, x) => x.effect(() => {}),
        save: async (_, x) => x.effect(() => during()),
      },
      endRun() {
        if (failCleanup) throw Error("cleanup failed");
      },
    },
  });
  const rejected = await f.driver.runRecipe("sample", "stale");
  assert.equal(rejected.execution, "rejected");
  assert.equal(rejected.passed, false);
  assert.equal(rejected.expected, "validation");
  during = () => f.driver.stop();
  const stopped = await flow(f);
  assert.equal(stopped.execution, "stopped");
  assert.equal(stopped.passed, false);
  during = () => {};
  failCleanup = true;
  const uncleaned = await flow(f);
  assert.equal(uncleaned.outcome.kind, "validation");
  assert.equal(uncleaned.cleanupFailed, true);
  assert.equal(uncleaned.passed, false);
});

test("a flow without a named result, and a single command, pass on success only", async (t) => {
  const f = await fixture(t, {
    config: { verifyOutcomes: { save: refusal } },
  });
  const refused = await flow(f);
  assert.equal(refused.passed, false);
  assert.equal("expected" in refused, false);
  const named = await fixture(t, {
    config: { expects: "validation", verifyOutcomes: { save: refusal } },
  });
  const command = await named.command("save");
  assert.equal(command.passed, false, "Only the flow expects the refusal");
  assert.equal("expected" in command, false);
});

test("a flow can expect success, validation or a recoverable error, nothing else", async (t) => {
  await fixture(t, { config: { expects: "success" } });
  const f = await fixture(t, { config: { expects: "recoverable_error" } });
  assert.equal((await flow(f)).passed, true);
  for (const expects of ["unknown", "refused", true])
    await assert.rejects(fixture(t, { config: { expects } }), {
      code: "invalid_descriptor",
    });
});

test("a session says how many completed reports it evicted and hands each run to listeners", async (t) => {
  const f = await fixture(t);
  const heard = [];
  const stop = f.driver.onRunCompleted((report) => {
    heard.push(report);
    report.lastResult.execution = "mutated by a listener";
  });
  f.driver.onRunCompleted(() => {
    throw Error("A failing listener cannot affect the run");
  });
  const runs = [];
  for (let i = 0; i < 18; i++)
    runs.push(await f.command("edit", { text: `draft-${i}` }));
  const view = f.driver.report();
  assert.equal(view.completedRunIds.length, 16);
  assert.equal(view.completedRunsEvicted, 2);
  assert.equal(f.driver.report({ runId: runs[0].runId }), null);
  assert.deepEqual(
    heard.map((report) => report.runId),
    runs.map((result) => result.runId),
    "Every completed run reaches the listener, in order",
  );
  assert.equal(heard[0].format, "browser-driver-report/1");
  assert.equal(heard[0].lastResult.passed, true);
  assert.equal(
    f.driver.report({ runId: runs[17].runId }).lastResult.execution,
    "completed",
    "Listeners receive copies",
  );
  stop();
  await f.command("edit", { text: "after" });
  assert.equal(heard.length, 18);
  assert.throws(() => f.driver.onRunCompleted("not a function"), {
    code: "invalid_listener",
  });
});

test("effects only from commands declared writes:false report not_attempted without the hook", async (t) => {
  const f = await fixture(t, {
    config: { writes: { edit: false, save: true } },
    adapter: { effectStatus: () => ({ status: "saved" }) },
  });
  const edited = await f.command("edit", { text: "navigation only" });
  assert.equal(edited.outcome.kind, "success");
  assert.deepEqual(edited.effect, { status: "not_attempted" });
  assert.equal(f.calls.effectStatus, 0);
  const saved = await f.command("save");
  assert.equal(saved.effect.status, "saved");
  assert.equal(f.calls.effectStatus, 1);
});

test("a declared write that was attempted cannot be reported as not attempted", async (t) => {
  const f = await fixture(t, {
    config: { writes: { edit: false, save: true } },
    adapter: {
      effectStatus: () => ({
        status: "not_attempted",
        operations: [{ id: "save", label: "Save", status: "not_attempted" }],
      }),
    },
  });
  const result = await f.command("save");
  assert.deepEqual(result.effect, { status: "uncertain" });
  const events = f.driver.report({ runId: result.runId }).events;
  assert.ok(
    events.some(
      (event) =>
        event.type === "effect_status_corrected" &&
        event.command === "save" &&
        event.status === "uncertain",
    ),
    "The correction is visible in the run's events",
  );
});

test("commands without a writes declaration keep asking the hook", async (t) => {
  const f = await fixture(t, {
    adapter: { effectStatus: () => ({ status: "not_attempted" }) },
  });
  const result = await f.command("edit", { text: "undeclared" });
  assert.equal(result.effect.status, "not_attempted");
  assert.equal(f.calls.effectStatus, 1);
});

test("a non-boolean writes declaration is refused", async (t) => {
  await assert.rejects(fixture(t, { config: { writes: { save: "yes" } } }), {
    code: "invalid_descriptor",
  });
});

test("x.fill with instant enters the whole value in one guarded step", async (t) => {
  const typed = [];
  const locator = {
    evaluate: async () => true,
    fill: async (value) => typed.push(["fill", value]),
    pressSequentially: async (value) => typed.push(["press", value]),
  };
  const long = "x".repeat(4001);
  const f = await fixture(t, {
    adapter: {
      handlers: {
        edit: async ({ text }, x) =>
          x.fill(locator, text, { instant: text.length > 3 }),
        save: async (_, x) => x.effect(() => {}),
      },
    },
  });
  const short = await f.command("edit", { text: "abc" });
  assert.deepEqual(typed.splice(0), [
    ["fill", ""],
    ["press", "a"],
    ["press", "b"],
    ["press", "c"],
  ]);
  assert.equal(
    f.driver
      .report({ runId: short.runId })
      .events.filter((event) => event.type === "effect_started").length,
    4,
  );
  const instant = await f.command("edit", { text: long });
  assert.deepEqual(typed, [["fill", long]]);
  const events = f.driver.report({ runId: instant.runId }).events;
  assert.equal(
    events.filter((event) => event.type === "effect_started").length,
    1,
  );
  assert.ok(
    events.some(
      (event) => event.type === "instant_fill" && event.characters === 4001,
    ),
  );
});

function evidencePage(text = "Lots of people are trying the demo.") {
  const calls = { evidence: 0, screenshots: [] };
  return {
    calls,
    page: {
      evaluate: async (fn, arg) => {
        // The visible-cursor decoration also evaluates; only count evidence.
        if (arg?.limit === undefined) return;
        calls.evidence++;
        return { text, truncated: false };
      },
      screenshot: async (options) => {
        calls.screenshots.push(options);
        return Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
      },
      locator: (selector) => ({ selector }),
    },
  };
}

test("a step that did not pass keeps the page text and a masked screenshot", async (t) => {
  const { page, calls } = evidencePage();
  const f = await fixture(t, { page, pageEvidence: true });
  const passed = await f.command("edit", { text: "fine" });
  assert.equal(passed.page, undefined, "Passing steps keep no page evidence");
  assert.equal(calls.evidence, 0);
  const unsaved = await f.command("save");
  assert.equal(unsaved.passed, false);
  assert.deepEqual(unsaved.page, {
    text: "Lots of people are trying the demo.",
    truncated: false,
    screenshot: true,
  });
  const report = f.driver.report({ runId: unsaved.runId });
  assert.deepEqual(report.lastResult.page, unsaved.page);
  assert.deepEqual(report.screenshot, {
    type: "image/jpeg",
    data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64"),
  });
  assert.equal(calls.screenshots.length, 1);
  assert.equal(calls.screenshots[0].type, "jpeg");
  assert.ok(
    calls.screenshots[0].mask?.[0]?.selector.includes("input"),
    "Form fields are masked",
  );
  assert.equal(
    f.driver.report().lastResult.screenshot,
    undefined,
    "The image stays out of results and snapshots",
  );
  const refused = await f.driver.execute("save", {}, "");
  assert.equal(refused.page, undefined, "Immediate refusals read nothing");
});

test("a flow that expects a refusal keeps page evidence only when it did not pass", async (t) => {
  for (const [kind, passed] of [
    ["validation", true],
    ["success", false],
  ]) {
    const { page, calls } = evidencePage();
    const f = await fixture(t, {
      page,
      pageEvidence: true,
      config: {
        expects: "validation",
        verifyOutcomes: { save: { kind, label: "Observed" } },
      },
    });
    const result = await flow(f);
    assert.equal(result.passed, passed);
    assert.equal(result.page?.screenshot, passed ? undefined : true);
    assert.equal(calls.evidence, passed ? 0 : 1);
  }
});

test("page evidence text is bounded and stripped of control characters", async (t) => {
  const { page } = evidencePage("a\u0000b\u001bc" + "y".repeat(700));
  const f = await fixture(t, { page, pageEvidence: true });
  const result = await f.command("save");
  assert.equal([...result.page.text].length, 500);
  assert.equal(result.page.truncated, true);
  assert.doesNotMatch(result.page.text, /[\u0000-\u001f]/);
});

test("page evidence is off unless the session asks for it", async (t) => {
  const { page, calls } = evidencePage();
  const f = await fixture(t, { page });
  const result = await f.command("save");
  assert.equal(result.passed, false);
  assert.equal(result.page, undefined);
  assert.equal(calls.evidence, 0);
  assert.equal(calls.screenshots.length, 0);
  await assert.rejects(
    createDriverSession({
      page: { isClosed: () => false },
      enginePath: "unused",
      adapter: { model: {}, observe: async () => ({}) },
      pageEvidence: "yes",
    }),
    { code: "invalid_page_evidence" },
  );
});
