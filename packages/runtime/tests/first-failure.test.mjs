import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createDriverSession } from "../src/session.mjs";
import { DriverError } from "../src/errors.mjs";

const enginePath = fileURLToPath(new URL("./fake-engine.mjs", import.meta.url));

// Synthetic adapter: `edit` and `save` handlers receive a per-test script that
// may record a failed check before or after the guarded write.
async function fixture(t, { edit, save, effect } = {}) {
  const facts = { text: "original", saved: false };
  let writes = 0;
  const driver = await createDriverSession({
    page: { isClosed: () => false },
    enginePath,
    adapter: {
      model: { id: "test", version: "1" },
      observe: async () => ({ connected: true, session: "alpha", facts }),
      ...(effect ? { effectStatus: () => effect } : {}),
      handlers: {
        edit: async (params, x) => {
          if (edit) return edit(x, params);
          await x.effect(() => {
            facts.text = params.text;
          });
        },
        save: async (_, x) => {
          const write = () =>
            x.effect(() => {
              facts.saved = true;
              writes++;
            });
          if (save) return save(x, write);
          await write();
        },
      },
    },
  });
  t.after(() => driver.close());
  const command = async (id = "save", params = {}) =>
    driver.execute(id, params, (await driver.snapshot()).revision);
  return { driver, facts, command, writes: () => writes };
}

const strictLocator = {
  check: "save-button.unique",
  label: "Save button is unique",
  expected: 1,
  observed: 2,
  locator: { matches: 2 },
  write: "not_dispatched",
  writes: 0,
};

test("a pre-write strict locator failure is kept in the result and immutable report", async (t) => {
  const f = await fixture(t, {
    save: async (x) => {
      assert.equal(x.recordFailure(strictLocator), true);
      throw new Error("strict mode violation: locator resolved to 2 elements");
    },
  });
  const result = await f.command();
  assert.equal(result.execution, "rejected");
  assert.equal(result.error_code, "adapter_error");
  assert.deepEqual(result.effect, { status: "not_attempted" });
  assert.deepEqual(result.firstFailure, {
    runId: result.runId,
    step: 0,
    command: "save",
    phase: "before_effect",
    ...strictLocator,
  });
  assert.equal(f.writes(), 0);
  const frozen = structuredClone(f.driver.report({ runId: result.runId }));
  assert.deepEqual(frozen.lastResult.firstFailure, result.firstFailure);
  const returned = f.driver.report({ runId: result.runId });
  returned.lastResult.firstFailure.check = "caller-mutation";
  await f.command("edit", { text: "later" });
  assert.deepEqual(f.driver.report({ runId: result.runId }), frozen);
  assert.equal(f.driver.report().lastResult.firstFailure, undefined);
});

test("a post-write assertion keeps dispatch separate from persistence evidence", async (t) => {
  const f = await fixture(t, {
    effect: { status: "uncertain" },
    save: async (x, write) => {
      await write();
      x.recordFailure({
        check: "note.persisted",
        label: "Saved note is visible after reload",
        expected: "Saved",
        observed: "Draft",
        request: { method: "POST", route: "Save note", status: 500 },
        write: "dispatched",
        writes: 1,
      });
      throw new DriverError("check_failed", "Saved note was not confirmed.");
    },
  });
  const result = await f.command();
  assert.equal(result.execution, "failed");
  assert.equal(result.error_code, "check_failed");
  assert.deepEqual(result.effect, { status: "uncertain" });
  assert.deepEqual(result.firstFailure, {
    runId: result.runId,
    step: 0,
    command: "save",
    phase: "after_effect",
    check: "note.persisted",
    label: "Saved note is visible after reload",
    expected: "Saved",
    observed: "Draft",
    request: { method: "POST", route: "Save note", status: 500 },
    write: "dispatched",
    writes: 1,
  });
  assert.equal(f.writes(), 1);
});

test("only the first failed check in a recipe is retained, with its step", async (t) => {
  const f = await fixture(t, {
    save: async (x) => {
      assert.equal(x.recordFailure({ check: "first", write: "unknown" }), true);
      assert.equal(
        x.recordFailure({ check: "second", write: "not_dispatched" }),
        false,
      );
      throw new Error("adapter failure");
    },
  });
  const result = await f.driver.runRecipe(
    "sample",
    (await f.driver.snapshot()).revision,
  );
  assert.equal(result.execution, "failed");
  assert.deepEqual(result.firstFailure, {
    runId: result.runId,
    step: 1,
    command: "save",
    phase: "before_effect",
    check: "first",
    write: "unknown",
  });
});

test("unsupported or private details are omitted instead of reported", async (t) => {
  const secret = "session-cookie-abc123";
  const f = await fixture(t, {
    save: async (x) => {
      x.recordFailure({
        check: "save-button.unique",
        label: `Label\n${secret}`,
        expected: "<button id=save>",
        observed: new Error(secret),
        locator: { matches: 2, selector: `#save[data-token=${secret}]` },
        request: {
          method: "BREW",
          route: `https://private.example/notes?token=${secret}`,
          status: 999,
          headers: { cookie: secret },
        },
        write: "maybe",
        writes: -1,
        body: secret,
      });
      throw new Error(secret);
    },
  });
  const result = await f.command();
  assert.deepEqual(result.firstFailure, {
    runId: result.runId,
    step: 0,
    command: "save",
    phase: "before_effect",
    check: "save-button.unique",
    locator: { matches: 2 },
    write: "unknown",
    detailsOmitted: true,
  });
  assert.doesNotMatch(
    JSON.stringify(f.driver.report({ runId: result.runId })),
    new RegExp(secret),
  );
});

test("a malformed check identifier still marks the failed step without details", async (t) => {
  const f = await fixture(t, {
    save: async (x) => {
      x.recordFailure({
        check: "https://private.example/a",
        expected: 1,
        write: "dispatched",
      });
      throw new Error("x");
    },
  });
  const result = await f.command();
  assert.deepEqual(result.firstFailure, {
    runId: result.runId,
    step: 0,
    command: "save",
    phase: "before_effect",
    check: null,
    write: "unknown",
    detailsOmitted: true,
  });
});

test("missing evidence keeps the existing generic fallback", async (t) => {
  const f = await fixture(t, {
    save: async () => {
      throw new Error("ordinary adapter exception");
    },
  });
  const result = await f.command();
  assert.equal(result.error_code, "adapter_error");
  assert.equal(Object.hasOwn(result, "firstFailure"), false);
});

test("a failure cannot be recorded after its run finished", async (t) => {
  let late;
  const f = await fixture(t, {
    save: async (x, write) => {
      late = x;
      await write();
    },
  });
  const result = await f.command();
  assert.equal(late.recordFailure({ check: "late", write: "unknown" }), false);
  assert.equal(
    f.driver.report({ runId: result.runId }).lastResult.firstFailure,
    undefined,
  );
  assert.equal((await f.command()).firstFailure, undefined);
});

test("the first failure survives event truncation in the completed report", async (t) => {
  const f = await fixture(t, {
    save: async (x, write) => {
      x.recordFailure({ check: "early", write: "not_dispatched", writes: 0 });
      for (let i = 0; i < 120; i++) await write();
      throw new DriverError("check_failed", "Late failure.");
    },
  });
  const result = await f.command();
  const report = f.driver.report({ runId: result.runId });
  assert.equal(report.eventRange.truncated, true);
  assert.equal(
    report.events.some((event) => event.type === "check_failed"),
    false,
  );
  assert.equal(report.lastResult.firstFailure.check, "early");
  assert.equal(report.lastResult.firstFailure.phase, "before_effect");
});
