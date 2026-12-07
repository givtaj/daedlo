import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  initializeWorkspace,
  openWorkspace,
} from "../packages/universal/vendor/tools/lib/workspace.mjs";
import {
  openRunJournal,
  readRunJournal,
} from "../packages/universal/vendor/tools/lib/run-journal.mjs";
import { DriverError } from "../packages/universal-runtime/src/errors.mjs";
import { createDriverSession } from "../packages/universal-runtime/src/session.mjs";

const enginePath = fileURLToPath(
  new URL("../packages/runtime/tests/fake-engine.mjs", import.meta.url),
);
const terminal = (events) =>
  events.filter(({ type }) => ["run_completed", "run_finished"].includes(type));

for (const missing of ["code", "presentation message"]) {
  test(`Universal retains a rejected run with a missing adapter error ${missing}`, async (t) => {
    const failure = new DriverError(null, "Declined");
    if (missing === "presentation message") {
      failure.code = "fixture_refusal";
      failure.message = undefined;
    }
    const directory = await realpath(
      await mkdtemp(join(tmpdir(), "recorder-error-")),
    );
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
    let writer, session;
    t.after(async () => {
      await session?.close();
      await writer?.close();
      await rm(directory, { recursive: true, force: true });
    });
    writer = await openRunJournal({
      workspace: await initializeWorkspace(config),
      installation: {
        id: "recorder",
        version: "1",
        model: { id: "test", version: "1" },
        sourceSha256: "a".repeat(64),
      },
    });
    let attempts = 0;
    session = await createDriverSession({
      enginePath,
      runJournal: {
        startRun: (run) => writer.begin(run),
        beforeEffect: (intent) => writer.beforeEffect(intent),
      },
      page: { isClosed: () => false },
      presentations: [
        {
          id: "show-save",
          title: "Save",
          command: "save",
          stages: [{ title: "Save" }],
        },
      ],
      adapter: {
        model: { id: "test", version: "1" },
        observe: () => ({
          connected: true,
          session: "recorder-fixture",
          facts: { saved: false },
        }),
        handlers: { edit() {}, save() {} },
        beginRun() {
          if (++attempts === 1) throw failure;
        },
      },
    });
    const revision = (await session.snapshot()).revision;
    const result =
      missing === "code"
        ? await session.execute("save", {}, revision)
        : await session.startPresentation("show-save", revision);
    assert.equal(result.ok, false);
    assert.equal(result.execution, "rejected");
    assert.equal(result.error_code, failure.code);
    assert.equal(result.error, failure.message);
    assert.equal(result.effect.status, "not_attempted");
    if (missing === "presentation message")
      assert.equal(result.presentation.status, "halted");
    const report = session.report({ runId: result.runId });
    assert.deepEqual(report.lastResult, result);
    assert.deepEqual(
      terminal(report.events).map(({ type }) => type),
      ["run_finished"],
    );
    assert.equal((await session.snapshot()).busy, false);
    await writer.finish({ runId: result.runId, report });
    const next = await session.execute("edit", { text: "next" }, revision);
    assert.equal(next.ok, true);
    await writer.finish({
      runId: next.runId,
      report: session.report({ runId: next.runId }),
    });
    await writer.close();
    const reopened = await readRunJournal({
      workspace: await openWorkspace(config),
      runId: result.runId,
    });
    assert.equal(reopened.historyComplete, true);
    assert.deepEqual(reopened.report, report);
  });
}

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
