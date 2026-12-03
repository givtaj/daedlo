import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createDriverSession } from "../packages/universal-runtime/src/session.mjs";

const enginePath = fileURLToPath(
  new URL("../packages/runtime/tests/fake-engine.mjs", import.meta.url),
);
const terminal = (events) =>
  events.filter(({ type }) => ["run_completed", "run_finished"].includes(type));

for (const scenario of ["pause", "stop", "failed presentation cleanup"]) {
  test(`Universal publishes one settled report after ${scenario}`, async (t) => {
    const entered = Promise.withResolvers();
    const cleanup = Promise.withResolvers();
    const intents = [];
    let rows = 0;
    let running;
    let inspectFinalResources;
    let reportDuringCapture;
    const presenting = scenario === "failed presentation cleanup";
    const session = await createDriverSession({
      enginePath,
      page: { isClosed: () => false },
      resources: {
        snapshot() {
          if (inspectFinalResources) {
            inspectFinalResources = false;
            reportDuringCapture = session.report();
          }
          return [];
        },
        close() {},
      },
      presentations: [
        {
          id: "show-save",
          title: "Save",
          command: "save",
          stages: [{ title: "Save", holdMs: 0 }],
        },
      ],
      runJournal: {
        startRun() {},
        beforeEffect(info) {
          intents.push(info);
        },
      },
      adapter: {
        model: { id: "test", version: "1" },
        observe: () => ({
          connected: true,
          session: "recorder-fixture",
          facts: { saved: rows === 1 },
        }),
        handlers: {
          edit() {},
          save: (_, execution) =>
            execution.effect(() => {
              rows++;
            }),
        },
        effectStatus: () => ({ status: rows === 1 ? "saved" : "uncertain" }),
        async endRun({ command, signal }) {
          if (command === "save") {
            entered.resolve(signal);
            await cleanup.promise;
          }
        },
      },
    });
    t.after(async () => {
      cleanup.resolve();
      await running;
      await session.close();
    });
    const prior = await session.execute(
      "edit",
      { text: "prior" },
      (await session.snapshot()).revision,
    );
    const revision = (await session.snapshot()).revision;
    running = presenting
      ? session.startPresentation("show-save", revision)
      : session.execute("save", {}, revision);
    const signal = await entered.promise;
    const active = await session.snapshot();
    assert.equal(active.finalization.phase, "run_cleanup");
    assert.equal(active.busy, true);
    assert.equal(
      active.execution,
      "running",
      "Cleanup still owns this active run",
    );
    assert.deepEqual(active.lastResult, prior);
    const report = session.report();
    assert.deepEqual(report.lastResult, prior);
    assert.deepEqual(report.completedRunIds, [prior.runId]);
    assert.equal(session.report({ runId: active.runId }), null);
    const activeEvents = report.events.filter(
      ({ runId }) => runId === active.runId,
    );
    assert.deepEqual(terminal(activeEvents), []);
    assert.equal(rows, 1);
    if (presenting) {
      assert.equal(active.presentation.status, "running");
      assert.equal(
        activeEvents.some(({ type }) => type === "presentation_finished"),
        false,
      );
      assert.equal(
        session.advancePresentation(active.presentation.stageId).ok,
        false,
      );
      inspectFinalResources = true;
      cleanup.reject(Error("Private cleanup detail"));
    } else {
      session.pause();
      assert.equal((await session.snapshot()).execution, "paused");
      if (scenario === "stop") {
        session.resume();
        assert.equal((await session.snapshot()).execution, "running");
        session.pause();
        session.stop();
        const stopping = await session.snapshot();
        assert.equal(stopping.paused, false);
        assert.equal(stopping.execution, "running");
        assert.equal(signal.aborted, true);
        assert.equal(session.report().finalization.stopRequested, true);
        assert.equal(session.report({ runId: active.runId }), null);
      }
      inspectFinalResources = true;
      cleanup.resolve();
    }
    const result = await running;
    assert.deepEqual(
      reportDuringCapture.lastResult,
      prior,
      "A resource snapshot callback cannot observe a result before its report exists",
    );
    assert.deepEqual(reportDuringCapture.completedRunIds, [prior.runId]);
    assert.deepEqual(
      terminal(
        reportDuringCapture.events.filter(
          ({ runId }) => runId === active.runId,
        ),
      ),
      [],
    );
    assert.equal(result.ok, !presenting);
    assert.equal(result.execution, "completed");
    assert.equal(result.effect.status, "saved");
    assert.equal(result.outcome.kind, "success");
    assert.equal(result.runId, active.runId);
    const settled = session.report({ runId: active.runId });
    assert.deepEqual(settled.lastResult, result);
    assert.deepEqual(session.report().lastResult, result);
    assert.deepEqual(session.report().completedRunIds, [
      prior.runId,
      active.runId,
    ]);
    const finalEvents = terminal(settled.events);
    assert.equal(finalEvents.length, 1);
    const cleanupSettled = settled.events.find(
      ({ type, phase }) =>
        type === "finalization_settled" && phase === "run_cleanup",
    );
    assert.ok(finalEvents[0].sequence > cleanupSettled.sequence);
    if (presenting) {
      assert.equal(result.cleanupFailed, true);
      assert.equal(result.cleanupError.error_code, "cleanup_incomplete");
      assert.equal(finalEvents[0].type, "run_finished");
      assert.equal(finalEvents[0].error_code, "cleanup_incomplete");
      assert.equal(settled.events.at(-1).type, "cleanup_failed");
      assert.equal(result.presentation.status, "halted");
      assert.deepEqual(
        settled.events
          .filter(({ type }) => type === "presentation_finished")
          .map(({ status }) => status),
        ["halted"],
      );
      assert.doesNotMatch(JSON.stringify(settled), /Private cleanup detail/);
    } else assert.equal(finalEvents[0].type, "run_completed");
    assert.equal(intents.length, 1);
    assert.equal(intents[0].runId, active.runId);
    assert.equal(rows, 1);
    const idle = await session.snapshot();
    assert.equal(idle.busy, false);
    assert.equal(idle.paused, scenario === "pause");
    assert.equal(idle.execution, idle.paused ? "paused" : "completed");
    session.resume();
    assert.equal((await session.snapshot()).execution, "completed");
  });
}
