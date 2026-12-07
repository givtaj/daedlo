import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const cli =
  process.env.CLI_TEST_BINARY ||
  fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
const project = fileURLToPath(
  new URL("./cli-stop-project.mjs", import.meta.url),
);
const engine = fileURLToPath(new URL("./fake-engine.mjs", import.meta.url));
const outputRoot = process.env.CLI_STOP_EVIDENCE || tmpdir();
await mkdir(outputRoot, { recursive: true });
const output = await mkdtemp(join(outputRoot, "cli-stop-"));
const html = `<!doctype html><title>Save fixture</title><button>Save record</button><output>0</output>
<script>document.querySelector("button").onclick = async () => {
  const result = await (await fetch("/records", { method:"POST" })).json();
  document.querySelector("output").textContent = String(result.id);
};</script>`;

function bounded(promise, message, ms = 10000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

for (const name of [
  "connected",
  "paused-resume",
  "lost-before",
  "lost-after",
  "offline",
  "expired",
  "replacement",
]) {
  test(`CLI viewer Stop: ${name}`, { timeout: 50000 }, async () => {
    const state = {
      observation: true,
      hold: name === "lost-after" ? "after" : "before",
    };
    const records = [];
    let readbacks = 0,
      gate = Promise.withResolvers(),
      held,
      child,
      exited,
      browser;
    const receipt = { name, controls: [], commands: 0, results: [] };
    const server = createServer((req, res) => {
      if (req.url === "/gate") {
        held = res;
        gate.resolve();
      } else if (req.url === "/state") {
        res.end(JSON.stringify(state));
      } else if (req.url === "/records" && req.method === "POST") {
        const row = { id: records.length + 1 };
        records.push(row);
        res.writeHead(201).end(JSON.stringify(row));
      } else if (req.url === "/records" && req.method === "GET") {
        readbacks++;
        res.end(JSON.stringify(records));
      } else if (req.url === "/") {
        res.setHeader("content-type", "text/html");
        res.end(html);
      } else res.writeHead(404).end();
    });
    const release = () => {
      if (held && !held.destroyed && !held.writableEnded) held.end();
    };
    server.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const fixture = "http://127.0.0.1:" + server.address().port;
      const reportFile = join(output, name + "-report.json");
      child = spawn(
        process.execPath,
        [cli, "--project", project, "--report", reportFile],
        {
          cwd: output,
          env: {
            ...process.env,
            PLAYWRIGHT_MODULE: import.meta.resolve("playwright"),
            STOP_FIXTURE_URL: fixture,
            STOP_FIXTURE_ENGINE: engine,
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      exited = once(child, "exit");
      const ready = Promise.withResolvers();
      let logs = "";
      child.stdout.on("data", (data) => {
        logs += data;
        const address = logs.match(/Daedlo monitor: (http:\/\/[^\s]+)/);
        if (address) ready.resolve(address[1]);
      });
      child.stderr.on("data", (data) => {
        logs += data;
      });
      const viewer = await bounded(
        Promise.race([
          ready.promise,
          exited.then(() => {
            throw Error("CLI exited before opening viewer: " + logs);
          }),
        ]),
        "CLI startup deadline",
      );
      browser = await chromium.launch();
      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
      });
      const ui = await context.newPage();
      ui.setDefaultTimeout(5000);
      context.on("request", (req) => {
        if (req.method() !== "POST") return;
        if (new URL(req.url()).pathname === "/control")
          receipt.controls.push(req.postDataJSON());
        if (new URL(req.url()).pathname === "/command") receipt.commands++;
      });
      const status = async () =>
        (await fetch(new URL("/status", viewer))).json();
      const control = (page, action) =>
        page.waitForResponse(
          (r) =>
            new URL(r.url()).pathname === "/control" &&
            r.request().postDataJSON().action === action,
        );
      const available = (page, selector) =>
        page.waitForFunction(
          (s) =>
            !document.querySelector(s)?.disabled &&
            document.querySelector(s)?.getClientRects().length,
          selector,
        );
      const save = 'button[data-command="save"]';
      async function start(page) {
        await available(page, save);
        assert.equal(await page.locator("#stop").isDisabled(), true);
        const response = page.waitForResponse(
          (r) => new URL(r.url()).pathname === "/command",
        );
        response.catch(() => {}); // The owned page may close during assertion cleanup.
        await page.locator(save).click();
        await bounded(gate.promise, "Save did not reach the fixture gate");
        await available(page, "#stop");
        const { driver } = await status();
        assert.equal(driver.busy, true);
        return { id: driver.runId, response };
      }
      async function finish(run, execution, effect) {
        const result = await (await run.response).json();
        receipt.results.push({
          runId: result.runId,
          execution: result.execution,
          effect: result.effect?.status,
        });
        assert.equal(result.runId, run.id);
        assert.equal(result.execution, execution);
        assert.equal(result.effect.status, effect);
      }
      await ui.goto(viewer, { waitUntil: "domcontentloaded" });
      const run = await start(ui);
      if (name === "replacement") {
        const request = Promise.withResolvers();
        await ui.route("**/control", (route) => request.resolve(route));
        const reply = control(ui, "stop");
        reply.catch(() => {});
        await ui.locator("#stop").click();
        const delayed = await bounded(
          request.promise,
          "Stop request was not intercepted",
        );
        release();
        await finish(run, "completed", "saved");
        gate = Promise.withResolvers();
        const other = await context.newPage();
        await other.goto(viewer, { waitUntil: "domcontentloaded" });
        const next = await start(other);
        assert.notEqual(next.id, run.id);
        await delayed.continue();
        const resolved = await reply;
        const answer = await resolved.json();
        receipt.delayed = {
          http: resolved.status(),
          error: answer.error_code,
          runId: delayed.request().postDataJSON().runId,
        };
        release();
        await finish(next, "completed", "saved");
        assert.deepEqual(receipt.delayed, {
          http: 409,
          error: "run_not_active",
          runId: run.id,
        });
      } else {
        if (name === "lost-before" || name === "paused-resume") {
          await ui.locator("#pause").click();
          await available(ui, "#resume");
        }
        if (name.startsWith("lost-")) {
          state.observation = false;
          await ui.waitForFunction(
            () =>
              document.querySelector(".sidebar")?.dataset.observation ===
              "stale",
          );
          const sample = await status();
          assert.equal(sample.driver.connected, false);
          assert.equal(sample.driver.runId, run.id);
          assert.equal(sample.driver.busy, true);
          assert.equal(await ui.locator(save).isDisabled(), true);
          assert.equal(await ui.locator("#resume").isDisabled(), true);
          receipt.stopEnabledDuringObservationLoss = await ui
            .locator("#stop")
            .isEnabled();
          await ui.screenshot({ path: join(output, name + ".png") });
          assert.equal(
            receipt.stopEnabledDuringObservationLoss,
            true,
            "This running viewer must allow Stop during observation loss",
          );
        }
        if (name === "offline" || name === "expired") {
          const heldPoll = Promise.withResolvers();
          if (name === "offline") {
            const failed = ui.waitForEvent(
              "requestfailed",
              (req) => new URL(req.url()).pathname === "/status",
            );
            await context.setOffline(true);
            await failed;
          } else {
            await ui.route("**/status", (route) => heldPoll.resolve(route));
            await bounded(heldPoll.promise, "No live status poll was held");
          }
          await ui.waitForFunction(
            () => document.querySelector("#stop").disabled,
          );
          if (name === "expired") {
            receipt.connectionAtExpiry = await ui
              .locator("#connection")
              .innerText();
            assert.equal(
              receipt.connectionAtExpiry,
              "Connected",
              "Stop must expire while the next status response is still pending",
            );
          }
          await ui.locator("#stop").evaluate((button) => button.click());
          assert.equal(receipt.controls.length, 0);
          assert.equal((await status()).driver.runId, run.id);
          if (name === "offline") await context.setOffline(false);
          else {
            await ui.unroute("**/status");
            await (await heldPoll.promise).abort().catch(() => {});
          }
          await available(ui, "#stop");
        }
        const action = name === "paused-resume" ? "resume" : "stop";
        const response = control(ui, action);
        response.catch(() => {});
        await ui.locator("#" + action).click();
        const ack = await response;
        assert.equal(ack.status(), 200);
        assert.equal((await ack.json()).ok, true);
        release();
        await finish(
          run,
          action === "resume" ? "completed" : "stopped",
          name === "lost-after" || action === "resume"
            ? "saved"
            : "not_attempted",
        );
        if (action === "stop")
          assert.deepEqual(
            receipt.controls.filter((c) => c.action === "stop"),
            [{ action: "stop", runId: run.id }],
          );
      }
      const expectedRows = receipt.results.filter(
        (r) => r.effect === "saved",
      ).length;
      const readback = await (await fetch(fixture + "/records")).json();
      assert.deepEqual(
        readback,
        Array.from({ length: expectedRows }, (_, i) => ({ id: i + 1 })),
      );
      assert.equal(
        readbacks,
        1,
        "Read saved rows once independently of adapter evidence",
      );
      assert.equal(receipt.commands, receipt.results.length);
      receipt.rows = readback;
      receipt.readbacks = readbacks;
      state.observation = true;
      child.kill("SIGINT");
      assert.deepEqual(await bounded(exited, "CLI did not exit"), [0, null]);
      const report = JSON.parse(await readFile(reportFile, "utf8"));
      receipt.persistedResult = {
        runId: report.lastResult.runId,
        execution: report.lastResult.execution,
        effect: report.lastResult.effect.status,
      };
      assert.deepEqual(receipt.persistedResult, receipt.results.at(-1));
      assert.deepEqual(
        report.completedRunIds,
        receipt.results.map((r) => r.runId),
      );
      assert.ok(
        report.resources.every((r) => !r.owned || r.status === "closed"),
      );
      receipt.status = "PASS";
    } finally {
      state.observation = true;
      release();
      try {
        if (child && child.exitCode === null && child.signalCode === null) {
          child.kill("SIGINT");
          await bounded(exited, "CLI fixture shutdown deadline");
        }
      } finally {
        await browser?.close();
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
        receipt.status ??= "FAIL";
        await writeFile(
          join(output, name + ".json"),
          JSON.stringify(receipt, null, 2) + "\n",
        );
        console.log("CLI Stop evidence:", join(output, name + ".json"));
      }
    }
  });
}
