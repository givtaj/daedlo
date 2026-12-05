import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { createViewer } from "../packages/universal-runtime/src/viewer/server.mjs";

test(
  "a slow recovery restores Save after Stop expires and the first status read remains stalled",
  { timeout: 20000 },
  async () => {
    const browser = await chromium.launch();
    const gates = Array.from({ length: 3 }, () => ({
      started: Promise.withResolvers(),
      reply: Promise.withResolvers(),
    }));
    const cleanup = Promise.withResolvers();
    let observations = 0;
    let viewer;
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const session = {
        stopRun: () => ({ ok: true }),
        async snapshot() {
          const index = observations++;
          if (index > 0) {
            const gate = gates[index - 1];
            gate?.started.resolve();
            await (gate?.reply.promise ?? cleanup.promise);
          }
          return {
            connected: true,
            busy: index === 0,
            runId: index === 0 ? "initial-run" : null,
            revision: "saved-revision",
            descriptor: {
              id: "fixture",
              version: "1",
              commands: [{ id: "save", label: "Save" }],
            },
            commands: [{ id: "save", enabled: true }],
          };
        },
      };
      viewer = await createViewer({ page, context, session });
      const ui = await context.newPage();
      await ui.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
      await ui.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
      await ui.goto(viewer.url, { waitUntil: "domcontentloaded" });
      const stop = ui.locator("#stop");
      const save = ui.locator('button[data-command="save"]');
      await ui.locator("#stop:enabled").waitFor({ timeout: 3000 });
      assert.ok(await save.isDisabled());

      await ui.clock.fastForward(501);
      await gates[0].started.promise; // This original read stays open during recovery.
      await ui.clock.fastForward(3100);
      await gates[1].started.promise;
      assert.ok(await stop.isDisabled());

      // The browser gives up on its first probe while the server is still observing.
      const deferred = ui.waitForResponse(
        (r) => r.url().endsWith("/status") && r.status() === 204,
        { timeout: 3000 },
      );
      await ui.clock.fastForward(3100);
      await (await deferred).finished();
      gates[1].reply.resolve();

      // The next admitted probe also needs more time than the Stop lease.
      for (let steps = 0; observations < 4 && steps < 100; steps++)
        await ui.clock.fastForward(500);
      assert.equal(observations, 4, "A new probe should reach the adapter");
      await ui.clock.fastForward(4100);
      gates[2].reply.resolve();
      await ui
        .locator('button[data-command="save"]:enabled')
        .waitFor({ timeout: 2000 });
      assert.equal(await ui.locator("#connection").textContent(), "Connected");
      assert.ok(await stop.isDisabled());
    } finally {
      for (const gate of gates) gate.reply.resolve();
      cleanup.resolve();
      await viewer?.close();
      await browser.close();
    }
  },
);
