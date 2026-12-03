import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { createViewer } from "../packages/universal-runtime/src/viewer/server.mjs";

test(
  "the recorder viewer expires Stop while its status poll is stalled",
  { timeout: 20000 },
  async () => {
    const browser = await chromium.launch();
    const polled = Promise.withResolvers();
    const firstPoll = Promise.withResolvers();
    const firstReply = Promise.withResolvers();
    let hold = false;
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
        window.statusTimeouts = 0;
        window.fetch = (...args) => {
          if (args[0] === "/control")
            window.controlRequests.push(JSON.parse(args[1].body));
          if (args[0] === "/status")
            args[1]?.signal?.addEventListener(
              "abort",
              () => window.statusTimeouts++,
            );
          return fetch(...args);
        };
      });
      await ui.route("**/status", async (route) => {
        if (replies === 0) {
          firstPoll.resolve();
          await firstReply.promise;
        }
        if (hold) {
          hold = false;
          polled.resolve();
          return; // Hold this HTTP request indefinitely, even after a later poll.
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
      assert.equal(
        await ui.evaluate(() => window.statusTimeouts),
        1,
        "A stalled status request cannot block recovery through a later fresh poll",
      );
      await ui
        .locator("#connection-error")
        .filter({ hasText: "local viewer is unavailable" })
        .waitFor();
      const fresh = ui.waitForResponse("**/status");
      await ui.clock.fastForward(501);
      await (await fresh).finished();
      await ui.locator("#stop:enabled").waitFor();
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
