import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createDriverSession } from "../src/session.mjs";

const enginePath = fileURLToPath(new URL("./fake-engine.mjs", import.meta.url));

function gate() {
  let arrive, release;
  const entered = new Promise((resolve) => (arrive = resolve));
  const waiting = new Promise((resolve) => (release = resolve));
  return {
    entered,
    release,
    hold() {
      arrive();
      return waiting;
    },
  };
}

async function fixture(t) {
  const begin = gate(),
    handler = gate(),
    end = gate();
  const facts = { text: "original", saved: false };
  let observationFailed = false,
    cleanupFailed = false;
  const driver = await createDriverSession({
    page: { isClosed: () => false },
    enginePath,
    adapter: {
      model: { id: "test", version: "1" },
      observe: async () => {
        if (observationFailed) throw Error("Private observation detail");
        return { connected: true, session: "alpha", facts };
      },
      beginRun: () => begin.hold(),
      handlers: {
        edit: async (params, context) => {
          await handler.hold();
          await context.effect(() => {
            facts.text = params.text;
          });
        },
        save: async (_, context) => {
          await context.effect(() => {
            facts.saved = true;
          });
        },
      },
      endRun: async () => {
        await end.hold();
        if (cleanupFailed) throw Error("Private cleanup detail");
      },
    },
  });
  driver.setSpeed("fast");
  t.after(async () => {
    begin.release();
    handler.release();
    end.release();
    await driver.close();
  });
  return {
    driver,
    begin,
    handler,
    end,
    failObservation(value) {
      observationFailed = value;
    },
    failCleanup() {
      cleanupFailed = true;
    },
  };
}

test("run-scoped Stop interrupts the observed run synchronously through observation loss", async (t) => {
  const f = await fixture(t);
  const revision = (await f.driver.snapshot()).revision;
  const run = f.driver.execute("edit", { text: "pending" }, revision);
  f.begin.release();
  await f.handler.entered;
  f.failObservation(true);
  const lost = await f.driver.snapshot();
  assert.equal(lost.connected, false);
  assert.equal(lost.busy, true);
  const decision = f.driver.stopRun?.(lost.runId);
  assert.deepEqual(
    decision,
    { ok: true },
    "Stop must accept the observed busy run immediately",
  );
  assert.deepEqual(f.driver.stopRun(lost.runId), { ok: true });
  assert.equal(
    f.driver.report().events.filter((event) => event.type === "stop_requested")
      .length,
    1,
    "Repeated delivery must leave one stop request for the run",
  );
  f.handler.release();
  f.end.release();
  const result = await run;
  assert.equal(result.execution, "stopped");
  assert.equal(result.effect.status, "not_attempted");
  assert.deepEqual(f.driver.report({ runId: lost.runId }).lastResult, result);
});

test("a stale or malformed scoped Stop leaves completed and replacement runs alone", async (t) => {
  const f = await fixture(t);
  const prior = f.driver.execute(
    "save",
    {},
    (await f.driver.snapshot()).revision,
  );
  f.begin.release();
  f.end.release();
  const result = await prior;
  const priorReport = f.driver.report({ runId: result.runId });
  const assertRefused = (id) => {
    const decision = f.driver.stopRun?.(id);
    assert.deepEqual(decision, {
      ok: false,
      error_code: "run_not_active",
      error: "The requested run is no longer active.",
    });
  };
  assertRefused(result.runId);
  const next = f.driver.execute(
    "edit",
    { text: "replacement" },
    (await f.driver.snapshot()).revision,
  );
  await f.handler.entered;
  const replacementId = f.driver.report().runId;
  for (const id of [result.runId, undefined, null, "", 42, {}])
    assertRefused(id);
  assert.equal(
    f.driver.report().events.some((event) => event.type === "stop_requested"),
    false,
  );
  f.handler.release();
  const replacement = await next;
  assert.equal(replacement.runId, replacementId);
  assert.equal(replacement.execution, "completed");
  assert.equal(
    f.driver
      .report({ runId: replacementId })
      .events.filter((event) => event.type === "effect_started").length,
    1,
  );
  assertRefused(replacementId);
  assert.deepEqual(f.driver.report({ runId: result.runId }), priorReport);
});

for (const recipe of [false, true]) {
  test(`${recipe ? "recipe" : "command"} identity remains detached and attributable through startup, effects and cleanup`, async (t) => {
    const f = await fixture(t);
    const command = recipe ? "sample" : "edit";
    const expected = { command, recipe };
    const revision = (await f.driver.snapshot()).revision;
    const run = recipe
      ? f.driver.runRecipe(command, revision)
      : f.driver.execute(command, { text: "private-command-input" }, revision);
    await f.begin.entered;
    const beginning = await f.driver.snapshot();
    assert.deepEqual(
      beginning.activeRun,
      expected,
      "A viewer joining during beginRun must identify the active authored flow",
    );
    assert.equal(beginning.busy, true);
    assert.equal(beginning.lastResult, null);
    assert.doesNotMatch(
      JSON.stringify(beginning.activeRun),
      /private-command-input/,
    );

    beginning.activeRun.command = "caller-mutation";
    const snapshots = await Promise.all([
      f.driver.snapshot(),
      f.driver.snapshot(),
    ]);
    for (const snapshot of snapshots) {
      assert.deepEqual(snapshot.activeRun, expected);
      assert.equal(snapshot.runId, beginning.runId);
    }
    const refused = await f.driver.execute("save", {}, revision);
    assert.equal(refused.error_code, "busy");
    assert.deepEqual(
      (await f.driver.snapshot()).activeRun,
      expected,
      "A refused competing command cannot replace the active flow",
    );

    f.begin.release();
    await f.handler.entered;
    const executing = await f.driver.snapshot();
    assert.deepEqual(executing.activeRun, expected);
    assert.equal(executing.progress.lastAction, "edit");
    f.failObservation(true);
    const unavailable = await f.driver.snapshot();
    assert.equal(unavailable.connected, false);
    assert.deepEqual(
      unavailable.activeRun,
      expected,
      "Observation failure must not erase run ownership",
    );
    f.failObservation(false);

    f.handler.release();
    await f.end.entered;
    const finalizing = await f.driver.snapshot();
    assert.equal(finalizing.busy, true);
    assert.deepEqual(
      finalizing.activeRun,
      expected,
      "The active flow remains identifiable until cleanup has completed",
    );
    assert.equal(finalizing.lastResult, null);
    assert.equal(finalizing.execution, "running");
    assert.equal(f.driver.report({ runId: beginning.runId }), null);
    f.end.release();
    const result = await run;
    assert.equal(result.execution, "completed");
    const finished = await f.driver.snapshot();
    assert.equal(finished.busy, false);
    assert.equal(finished.activeRun, null);
    assert.equal(finished.lastResult.command, command);
    assert.equal(finished.lastResult.recipe, recipe);
  });
}

for (const recipe of [false, true]) {
  test(`unknown ${recipe ? "recipe" : "command"} input is never published as an active flow ID`, async (t) => {
    const f = await fixture(t);
    const revision = (await f.driver.snapshot()).revision;
    const run = recipe
      ? f.driver.runRecipe("private-unknown-input", revision)
      : f.driver.execute("private-unknown-input", {}, revision);
    await f.begin.entered;
    const snapshot = await f.driver.snapshot();
    assert.deepEqual(snapshot.activeRun, { command: null, recipe });
    assert.doesNotMatch(
      JSON.stringify(snapshot.activeRun),
      /private-unknown-input/,
    );
    f.begin.release();
    await f.end.entered;
    const pending = await f.driver.snapshot();
    assert.deepEqual(pending.activeRun, {
      command: null,
      recipe,
    });
    assert.equal(pending.lastResult, null);
    assert.equal(pending.execution, "running");
    assert.equal(
      f.driver.report().events.some((e) => e.type === "run_finished"),
      false,
    );
    f.end.release();
    assert.equal((await run).execution, "rejected");
    assert.equal((await f.driver.snapshot()).activeRun, null);
  });
}

test("idle refusals never create active flow metadata and failed cleanup clears it only when final", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.driver.snapshot()).activeRun, null);
  assert.equal(
    (await f.driver.execute("save", {}, "")).error_code,
    "revision_required",
  );
  assert.equal((await f.driver.snapshot()).activeRun, null);
  f.driver.pause();
  const revision = (await f.driver.snapshot()).revision;
  assert.equal(
    (await f.driver.execute("save", {}, revision)).error_code,
    "paused",
  );
  assert.equal((await f.driver.snapshot()).activeRun, null);
  f.driver.resume();

  f.failCleanup();
  const run = f.driver.execute("save", {}, revision);
  f.begin.release();
  await f.end.entered;
  assert.deepEqual((await f.driver.snapshot()).activeRun, {
    command: "save",
    recipe: false,
  });
  f.end.release();
  const result = await run;
  assert.equal(result.cleanupFailed, true);
  assert.equal(result.execution, "completed");
  assert.equal((await f.driver.snapshot()).activeRun, null);
});
