import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { createViewer } from "../packages/runtime/src/viewer/server.mjs";

for (const state of ["idle", "paused"]) {
  test(
    `a healthy slow ${state} status keeps the recorder's ordinary controls usable`,
    { timeout: 20000 },
    async () => {
      const browser = await chromium.launch();
      const firstPoll = Promise.withResolvers();
      const firstReply = Promise.withResolvers();
      const otherReplies = Promise.withResolvers();
      const calls = [];
      let first = true;
      let hold = true;
      let paused = state === "paused";
      const active = paused;
      let viewer;
      try {
        const context = await browser.newContext();
        const page = await context.newPage();
        const session = {
          async snapshot() {
            const driver = {
              connected: true,
              busy: active,
              paused,
              runId: active ? "slow-run" : null,
              revision: "slow-revision",
              speed: "normal",
              descriptor: {
                id: "fixture",
                version: "1",
                commands: [{ id: "save", label: "Save" }],
              },
              commands: [{ id: "save", enabled: true }],
            };
            if (first) {
              first = false;
              firstPoll.resolve();
              await firstReply.promise;
            } else if (hold) {
              await otherReplies.promise;
            }
            return driver;
          },
          command(request) {
            calls.push(request);
            return { ok: true, execution: "completed" };
          },
          resume() {
            calls.push("resume");
            paused = false;
            return { ok: true };
          },
          stopRun(id) {
            calls.push({ stop: id });
            return { ok: true };
          },
        };
        viewer = await createViewer({ page, context, session });
        const ui = await context.newPage();
        await ui.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
        await ui.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
        await ui.goto(viewer.url, { waitUntil: "domcontentloaded" });
        await firstPoll.promise;
        await ui.clock.fastForward(3100);
        firstReply.resolve();
        const control = active ? "#resume" : 'button[data-command="save"]';
        await ui
          .locator(control + ":enabled:visible")
          .waitFor({ timeout: 3000 });
        assert.equal(
          await ui.locator("#connection").textContent(),
          "Connected",
        );
        const stop = ui.locator("#stop");
        assert.equal(
          await stop.isDisabled(),
          true,
          "An old status cannot authorize Stop",
        );
        const mutations = [];
        ui.on("request", (request) => {
          if (request.method() === "POST")
            mutations.push(request.postDataJSON());
        });
        await stop.dispatchEvent("click");
        hold = false;
        const action = ui.waitForResponse((response) => {
          if (!response.url().endsWith(active ? "/control" : "/command"))
            return false;
          const body = response.request().postDataJSON();
          return active ? body.action === "resume" : body.id === "save";
        });
        await ui.locator(control).click({ force: true });
        assert.equal((await action).status(), 200);
        if (active) {
          await ui.locator("#stop:enabled").waitFor();
          const ack = ui.waitForResponse(
            (response) =>
              response.url().endsWith("/control") &&
              response.request().postDataJSON()?.action === "stop",
          );
          await stop.click({ force: true });
          assert.deepEqual(await (await ack).json(), {
            ok: true,
            runId: "slow-run",
          });
          assert.deepEqual(calls, ["resume", { stop: "slow-run" }]);
          assert.deepEqual(mutations, [
            { action: "resume" },
            { action: "stop", runId: "slow-run" },
          ]);
        } else {
          const expected = [
            { id: "save", params: {}, revision: "slow-revision" },
          ];
          assert.deepEqual(calls, expected);
          assert.deepEqual(mutations, expected);
        }
      } finally {
        firstReply.resolve();
        otherReplies.resolve();
        await viewer?.close();
        await browser.close();
      }
    },
  );
}

test(
  "the recorder viewer expires Stop while its status poll is stalled",
  { timeout: 20000 },
  async () => {
    const browser = await chromium.launch();
    const polled = Promise.withResolvers();
    const firstPoll = Promise.withResolvers();
    const firstReply = Promise.withResolvers();
    let hold = false;
    let offline = false;
    let replies = 0;
    let viewer;
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const session = {
        snapshot: () => ({
          busy: true,
          connected: false,
          runId: "active-run",
          speed: "normal",
        }),
        stopRun: () => ({ ok: true }),
      };
      viewer = await createViewer({ page, context, session });
      const ui = await context.newPage();
      await ui.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
      await ui.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
      await ui.addInitScript(() => {
        const fetch = window.fetch;
        window.controlRequests = [];
        window.fetch = (...args) => {
          if (args[0] === "/control")
            window.controlRequests.push(JSON.parse(args[1].body));
          return fetch(...args);
        };
      });
      await ui.route("**/status", async (route) => {
        if (offline) return route.abort("connectionfailed");
        if (replies === 0) {
          firstPoll.resolve();
          await firstReply.promise;
        }
        if (hold) {
          polled.resolve();
          return; // Keep these original requests withheld even during recovery.
        }
        await route.fulfill({
          json: {
            connected: false,
            frames: ++replies,
            controls: { stopRunId: "active-run" },
            driver: session.snapshot(),
          },
        });
      });
      await ui.goto(viewer.url, { waitUntil: "domcontentloaded" });
      await firstPoll.promise;
      assert.equal(
        await ui.locator("#stop").isDisabled(),
        true,
        "Stop starts disabled until the first scoped status reply",
      );
      firstReply.resolve();
      await ui
        .locator("#run-id")
        .filter({ hasText: "Run active-run" })
        .waitFor({ state: "attached" });
      const stop = ui.locator("#stop");
      assert.equal(
        await stop.isEnabled(),
        true,
        "A fresh active-run control survives application observation loss",
      );
      assert.equal(await ui.locator("#resume").isDisabled(), true);
      hold = true;
      await ui.clock.fastForward(501);
      await polled.promise;
      await ui.clock.fastForward(3001);
      assert.equal(await stop.isDisabled(), true);
      await stop.dispatchEvent("click");
      assert.deepEqual(await ui.evaluate(() => window.controlRequests), []);
      // The withheld request is never released. A subsequent fresh poll must recover Stop.
      hold = false;
      for (let elapsed = 0; replies === 1 && elapsed < 15000; elapsed += 500)
        await ui.clock.fastForward(500);
      assert.ok(
        replies > 1,
        "A new status poll can finish while the old one is withheld",
      );
      await ui.locator("#stop:enabled").waitFor();
      // Hold an already decoded status, so canceling its HTTP request cannot
      // prevent this older result from arriving after a newer failure.
      await ui.evaluate(() => {
        const ready = Promise.withResolvers();
        const release = Promise.withResolvers();
        window.olderStatus = { ready: ready.promise, release: release.resolve };
        const json = Response.prototype.json;
        Response.prototype.json = async function () {
          const value = await json.call(this);
          if (new URL(this.url).pathname === "/status") {
            Response.prototype.json = json;
            ready.resolve();
            await release.promise;
          }
          return value;
        };
      });
      await ui.clock.fastForward(501);
      await ui.evaluate(() => window.olderStatus.ready);
      offline = true;
      await stop.dispatchEvent("click");
      // The shared viewer reports a lost local viewer as a transport issue
      // while it keeps reconnecting; the older decoded status cannot undo it.
      await ui
        .locator('#connection-error[data-reason="status_transport"]')
        .waitFor();
      await ui.evaluate(() => window.olderStatus.release());
      assert.equal(
        await ui.locator("#connection").textContent(),
        "Reconnecting",
      );
      assert.equal(
        await ui.locator("#connection-error").getAttribute("data-reason"),
        "status_transport",
      );
      assert.equal(await stop.isDisabled(), true);
      await stop.dispatchEvent("click");
      assert.deepEqual(await ui.evaluate(() => window.controlRequests), [
        { action: "stop", runId: "active-run" },
      ]);
    } finally {
      firstReply.resolve();
      await viewer?.close();
      await browser.close();
    }
  },
);
