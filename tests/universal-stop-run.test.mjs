import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  createDriverSession,
  createViewer,
} from "../packages/universal-runtime/src/index.mjs";

const enginePath = fileURLToPath(
  new URL("../packages/runtime/tests/fake-engine.mjs", import.meta.url),
);

async function viewerFixture(t, session) {
  const cdp = Object.assign(new EventEmitter(), {
    send: async () => {},
    detach: async () => {},
  });
  const page = Object.assign(new EventEmitter(), {
    isClosed: () => false,
    screenshot: async () => Buffer.from([255, 216, 255, 217]),
  });
  const viewer = await createViewer({
    page,
    context: { newCDPSession: async () => cdp },
    session,
  });
  t.after(() => viewer.close());
  return {
    url: viewer.url,
    status: async () => (await fetch(viewer.url + "/status")).json(),
    stop: (body) =>
      fetch(viewer.url + "/control", {
        method: "POST",
        headers: { "content-type": "application/json", Origin: viewer.url },
        body: JSON.stringify({ action: "stop", ...body }),
      }),
    disconnect: () => cdp.emit("Disconnected"),
  };
}

test("recovery probes leave two outstanding status observations alone, including abandoned reads", async (t) => {
  const held = Array.from({ length: 2 }, () => ({
    entered: Promise.withResolvers(),
    release: Promise.withResolvers(),
  }));
  let observations = 0;
  const viewer = await viewerFixture(t, {
    async snapshot() {
      const current = held[observations++];
      if (current) {
        current.entered.resolve();
        await current.release.promise;
      }
      return { connected: true };
    },
  });
  const endpoint = viewer.url + "/status";
  const headers = { "X-Daedlo-Status-Probe": "1" };
  const controller = new AbortController();
  const ordinary = fetch(endpoint);
  try {
    await held[0].entered.promise;
    const recovery = fetch(endpoint, { headers, signal: controller.signal });
    await held[1].entered.promise;
    controller.abort();
    await assert.rejects(recovery, { name: "AbortError" });

    const deferred = await fetch(endpoint, { headers });
    assert.equal(
      deferred.status,
      204,
      "The probe must not start a third observation",
    );
    assert.equal(await deferred.text(), "");
    assert.equal(observations, 2);
    assert.equal(
      (await viewer.status()).connected,
      true,
      "Ordinary reads keep their existing contract",
    );

    held[0].release.reject(Error("Observation unavailable"));
    assert.equal((await (await ordinary).json()).connected, false);
    const resumed = await fetch(endpoint, { headers });
    assert.equal(resumed.status, 200);
    assert.equal((await resumed.json()).connected, true);
    assert.equal(observations, 4);
  } finally {
    for (const observation of held) observation.release.resolve();
    await ordinary;
  }
});

test("the recorder viewer stops only the observed run when application observation is unavailable", async (t) => {
  let entered = Promise.withResolvers();
  let release = Promise.withResolvers();
  let observationLost = false;
  let blockedObservation;
  let writes = 0;
  let running;
  const session = await createDriverSession({
    page: { isClosed: () => false },
    enginePath,
    adapter: {
      model: { id: "test", version: "1" },
      async observe() {
        if (blockedObservation) {
          blockedObservation.entered.resolve();
          await blockedObservation.release.promise;
        }
        if (observationLost) throw Error("Injected observation loss");
        return {
          connected: true,
          session: "recorder-fixture",
          facts: { saved: writes > 0 },
        };
      },
      handlers: {
        edit() {},
        save: (_, execution) =>
          execution.effect(() => {
            writes++;
          }),
      },
      async effectStatus({ signal }) {
        entered.resolve(signal);
        await release.promise;
        return { status: "saved" };
      },
    },
  });
  t.after(async () => {
    blockedObservation?.release.resolve();
    release.resolve();
    await running;
    await session.close();
  });
  const viewer = await viewerFixture(t, session);
  const save = async () =>
    session.execute("save", {}, (await session.snapshot()).revision);
  running = save();
  const signalA = await entered.promise;
  observationLost = true;
  const observed = await viewer.status();
  const idA = observed.driver.runId;
  assert.equal(observed.connected, false);
  assert.equal(observed.driver.busy, true);
  assert.equal(
    observed.controls?.stopRunId,
    idA,
    "A reachable recorder must identify its active run after observation loss",
  );
  assert.equal((await viewer.stop({})).status, 400);
  assert.equal((await viewer.stop({ runId: idA, value: idA })).status, 400);
  assert.equal(signalA.aborted, false);
  blockedObservation = {
    entered: Promise.withResolvers(),
    release: Promise.withResolvers(),
  };
  const acknowledgement = viewer.stop({ runId: idA });
  const first = await Promise.race([
    blockedObservation.entered.promise.then(() => "observation"),
    acknowledgement.then(() => "acknowledgement"),
  ]);
  blockedObservation.release.resolve();
  blockedObservation = undefined;
  assert.equal(
    first,
    "acknowledgement",
    "Stop acknowledgement cannot wait for an application read",
  );
  assert.deepEqual(await (await acknowledgement).json(), {
    ok: true,
    runId: idA,
  });
  assert.equal(signalA.aborted, true);
  assert.equal((await viewer.stop({ runId: idA })).status, 200);
  assert.equal(
    session
      .report()
      .events.filter(
        ({ runId, type }) => runId === idA && type === "stop_requested",
      ).length,
    1,
    "A duplicate scoped Stop must not create another request event",
  );
  release.resolve();
  const stopped = await running;
  assert.equal(stopped.execution, "stopped");
  assert.equal(stopped.effect.status, "saved");
  assert.equal(writes, 1);
  assert.equal((await viewer.status()).controls.stopRunId, null);
  observationLost = false;
  entered = Promise.withResolvers();
  release = Promise.withResolvers();
  running = save();
  const signalB = await entered.promise;
  const idB = (await viewer.status()).controls.stopRunId;
  assert.notEqual(idB, idA);
  const stale = await viewer.stop({ runId: idA });
  assert.equal(stale.status, 409);
  assert.equal(signalB.aborted, false);
  assert.equal(
    session
      .report()
      .events.some(
        ({ type, runId }) => type === "stop_requested" && runId === idB,
      ),
    false,
  );
  viewer.disconnect();
  assert.equal((await viewer.status()).controls.stopRunId, null);
  assert.equal((await viewer.stop({ runId: idB })).status, 409);
  assert.equal(signalB.aborted, false);
  release.resolve();
  assert.equal((await running).execution, "completed");
  assert.equal(writes, 2);
});

test("a legacy facade cannot authorize a viewer Stop from its active status alone", async (t) => {
  let calls = 0;
  const viewer = await viewerFixture(t, {
    snapshot: () => ({ busy: true, runId: "legacy-run", connected: true }),
    stop: () => {
      calls++;
      return { ok: true };
    },
  });
  const missingId = await viewer.stop({});
  assert.equal(
    missingId.status,
    400,
    "A viewer request cannot call an unscoped owner Stop",
  );
  const unavailable = await viewer.stop({ runId: "legacy-run" });
  assert.equal(unavailable.status, 409);
  assert.equal((await unavailable.json()).error_code, "stop_unavailable");
  assert.equal((await viewer.status()).controls.stopRunId, null);
  assert.equal(calls, 0);
});
