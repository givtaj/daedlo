import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createDriverSession } from "../src/session.mjs";

const enginePath = fileURLToPath(new URL("./fake-engine.mjs", import.meta.url));

async function fixture(t, behavior = "stop", presentations = []) {
  const facts = { text: "original", saved: false };
  let ownedFault = false,
    cleanupCalls = 0,
    writes = 0,
    driver;
  const adapter = {
    model: { id: "test", version: "1" },
    observe: async () => ({ connected: true, session: "alpha", facts }),
    handlers: {
      edit: async () => {},
      save: async (_, x) => {
        await x.effect(() => {
          ownedFault = true;
          writes++;
          facts.saved = true;
        });
        if (behavior === "stop") driver.stop();
        else if (behavior === "fail") throw Error("Private fixture failure");
      },
    },
    effectStatus: () => ({
      status: "uncertain",
      operations: [
        { id: "setup", label: "Setup entry", status: "saved" },
        { id: "target", label: "Requested edit", status: "uncertain" },
      ],
    }),
    endRun: async (info) => {
      assert.equal(info.command, "save");
      assert.equal(info.recipe, false);
      assert.equal(typeof info.runId, "string");
      cleanupCalls++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (behavior === "cleanup-failure")
        throw Error("Private cookie and route payload");
      ownedFault = false;
    },
  };
  driver = await createDriverSession({
    page: { isClosed: () => false },
    enginePath,
    adapter,
    presentations,
  });
  t.after(() => driver.close());
  return {
    driver,
    adapter,
    facts,
    owned: () => ownedFault,
    cleanupCalls: () => cleanupCalls,
    writes: () => writes,
  };
}

for (const behavior of ["stop", "fail", "complete"])
  test(`${behavior} awaits owned transient cleanup before capturing the completed report`, async (t) => {
    const f = await fixture(t, behavior);
    const result = await f.driver.execute(
      "save",
      {},
      (await f.driver.snapshot()).revision,
    );
    assert.equal(
      f.owned(),
      false,
      "Owned fault must be removed before the run returns",
    );
    assert.equal(f.cleanupCalls(), 1);
    assert.equal(f.writes(), 1, "Cleanup must never replay the write");
    assert.equal(
      result.execution,
      { stop: "stopped", fail: "failed", complete: "completed" }[behavior],
    );
    assert.equal(result.effect.status, "uncertain");
    assert.equal(result.cleanupFailed, undefined);
    assert.deepEqual(
      f.driver.report({ runId: result.runId }).lastResult,
      result,
    );
  });

test("initial rejection still finalizes the active adapter run without attempting an effect", async (t) => {
  const f = await fixture(t);
  const revision = (await f.driver.snapshot()).revision;
  f.facts.text = "Human edit";
  const result = await f.driver.execute("save", {}, revision);
  assert.equal(
    f.cleanupCalls(),
    1,
    "Rejected active runs must release per-run resources",
  );
  assert.equal(f.writes(), 0);
  assert.equal(result.execution, "rejected");
  assert.deepEqual(result.effect, { status: "not_attempted" });
});

test("failed cleanup retains truthful effect evidence and exposes only a safe cleanup marker", async (t) => {
  const f = await fixture(t, "cleanup-failure");
  const result = await f.driver.execute(
    "save",
    {},
    (await f.driver.snapshot()).revision,
  );
  assert.equal(
    result.cleanupFailed,
    true,
    "Failed owned cleanup cannot disappear from the result",
  );
  assert.equal(result.ok, false);
  assert.equal(result.execution, "completed");
  assert.equal(result.effect.status, "uncertain");
  assert.equal(f.owned(), true);
  assert.deepEqual(result.cleanupError, {
    error_code: "cleanup_incomplete",
    error: "Owned transient cleanup is incomplete.",
  });
  const report = f.driver.report({ runId: result.runId });
  assert.deepEqual(report.lastResult, result);
  assert.equal(report.events.at(-1).type, "cleanup_failed");
  assert.doesNotMatch(JSON.stringify(report), /Private cookie|route payload/);
  assert.equal((await f.driver.snapshot()).busy, false);
});

for (const mode of ["command", "presentation"]) {
  for (const failCleanup of [false, true]) {
    test(`${mode} publishes one result when held cleanup ${failCleanup ? "fails" : "succeeds"}`, async (t) => {
      const f = await fixture(t, "complete", [
        {
          id: "show-save",
          title: "Save",
          command: "save",
          stages: [{ title: "Save", holdMs: 0 }],
        },
      ]);
      f.adapter.effectStatus = () => ({ status: "saved" });
      const prior = await f.driver.execute(
        "save",
        {},
        (await f.driver.snapshot()).revision,
      );
      const priorReport = f.driver.report({ runId: prior.runId });
      const entered = Promise.withResolvers();
      const release = Promise.withResolvers();
      f.adapter.endRun = async () => {
        entered.resolve();
        await release.promise;
        if (failCleanup) throw Error("private fixture cleanup");
      };
      const revision = (await f.driver.snapshot()).revision;
      const running =
        mode === "presentation"
          ? f.driver.startPresentation("show-save", revision)
          : f.driver.execute("save", {}, revision);
      let runId;
      try {
        await entered.promise;
        const pending = await f.driver.snapshot();
        runId = pending.runId;
        assert.equal(pending.finalization.phase, "run_cleanup");
        assert.equal(pending.busy, true);
        assert.notEqual(runId, prior.runId);
        assert.equal(
          pending.lastResult?.runId,
          prior.runId,
          "Held cleanup must keep the previous completed result",
        );
        assert.deepEqual(f.driver.report().lastResult, prior);
        assert.deepEqual(f.driver.report().completedRunIds, [prior.runId]);
        assert.equal(f.driver.report({ runId }), null);
        assert.equal(pending.execution, "running");
        if (mode === "presentation") {
          assert.equal(pending.presentation.status, "running");
          assert.equal(
            f.driver.advancePresentation(pending.presentation.stageId).ok,
            false,
          );
        }
        assert.equal(
          f.driver
            .report()
            .events.some(
              (e) =>
                e.runId === runId &&
                [
                  "run_completed",
                  "run_finished",
                  "presentation_finished",
                ].includes(e.type),
            ),
          false,
        );
        f.driver.pause();
        f.driver.resume();
        assert.equal((await f.driver.snapshot()).execution, "running");
      } finally {
        release.resolve();
      }
      const result = await running;
      const current = await f.driver.snapshot();
      assert.equal(current.busy, false);
      assert.equal(current.paused, false);
      assert.equal(current.execution, result.execution);
      assert.deepEqual(current.lastResult, result);
      assert.deepEqual(f.driver.report().lastResult, result);
      assert.deepEqual(f.driver.report().completedRunIds, [prior.runId, runId]);
      assert.equal(result.ok, !failCleanup);
      assert.equal(result.cleanupFailed, failCleanup || undefined);
      assert.equal(result.execution, "completed");
      assert.equal(result.outcome.kind, "success");
      assert.equal(result.effect.status, "saved");
      assert.ok(Number.isFinite(Date.parse(result.finishedAt)));
      const report = f.driver.report({ runId });
      assert.deepEqual(report.lastResult, result);
      assert.deepEqual(f.driver.report({ runId: prior.runId }), priorReport);
      assert.equal(f.writes(), 2);
      const terminal = report.events.filter((e) =>
        ["run_completed", "run_finished"].includes(e.type),
      );
      assert.equal(terminal.length, 1);
      assert.equal(
        terminal[0].type,
        failCleanup ? "run_finished" : "run_completed",
      );
      if (failCleanup)
        assert.equal(terminal[0].error_code, "cleanup_incomplete");
      const settled = report.events.find(
        (e) => e.type === "finalization_settled" && e.phase === "run_cleanup",
      );
      assert.ok(terminal[0].sequence > settled.sequence);
      if (mode === "presentation") {
        const finished = report.events.filter(
          (e) => e.type === "presentation_finished",
        );
        assert.deepEqual(
          finished.map((e) => e.status),
          [failCleanup ? "halted" : "completed"],
        );
        assert.equal(result.presentation.status, finished[0].status);
      }
    });
  }
}
