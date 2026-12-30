// What a first user reads in results and reports: a clear passed field (#102),
// page evidence for steps that did not pass (#101), every completed run (#103),
// model-declared writes (#105) and one-step long fills (#104).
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
