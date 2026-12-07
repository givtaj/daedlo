import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
// Exercise the installed CLI in a real browser while delaying otherwise valid
// status replies. Keep application readback independent of the recorder.
const args = process.argv.slice(2);
if (args.length !== 2)
  throw new Error(
    "Usage: node tests/universal-installed-stop-timing.mjs CONSUMER NEW_EVIDENCE_DIRECTORY",
  );
const consumer = await realpath(args[0]);
const output = resolve(args[1]);
const install = join(consumer, "node_modules");
const bin = join(install, ".bin", "daedlo-universal-runtime");
const installedCli = join(
  install,
  "@daedlo",
  "universal-runtime",
  "src",
  "cli.mjs",
);
assert.equal(
  await realpath(bin),
  installedCli,
  "The command must resolve to the installed recorder",
);
const playwright = join(install, "playwright", "index.mjs");
assert.equal(
  await realpath(playwright),
  playwright,
  "The browser driver must be installed inside the consumer",
);
const { chromium } = await import(pathToFileURL(playwright));
const fixtureDir = fileURLToPath(
  new URL("../packages/runtime/tests/", import.meta.url),
);
await mkdir(output, { mode: 0o700 });
const reportFile = join(output, "slow-cli-final-report.json");
const receipt = {
  installedBin: "node_modules/.bin/daedlo-universal-runtime",
  controls: [],
  commands: [],
};

function bounded(promise, message, ms = 13000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
const json = (res, value, code = 200) =>
  res
    .writeHead(code, { "Content-Type": "application/json" })
    .end(JSON.stringify(value));
const records = [];
let independentReads = 0,
  held,
  child,
  exited,
  browser,
  closing = false;
const gate = Promise.withResolvers();
const server = createServer((req, res) => {
  if (req.url === "/state")
    return json(res, { observation: true, hold: "after" });
  if (req.url === "/gate") {
    held = res;
    gate.resolve();
    return;
  }
  if (req.url === "/records" && req.method === "POST") {
    const row = { id: records.length + 1 };
    records.push(row);
    return json(res, row, 201);
  }
  if (req.url === "/records" && req.method === "GET") {
    independentReads++;
    return json(res, records);
  }
  if (req.url === "/")
    return res
      .writeHead(200, { "Content-Type": "text/html" })
      .end(
        '<title>Save fixture</title><button>Save record</button><output>0</output><script>document.querySelector("button").onclick = async () => { const r = await (await fetch("/records",{method:"POST"})).json(); document.querySelector("output").textContent=String(r.id); };</script>',
      );
  res.writeHead(404).end();
});
const release = () => {
  if (held && !held.destroyed && !held.writableEnded) held.end();
};
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const fixture = "http://127.0.0.1:" + server.address().port;
  const env = {
    ...process.env,
    STOP_FIXTURE_URL: fixture,
    STOP_FIXTURE_ENGINE: join(fixtureDir, "fake-engine.mjs"),
  };
  delete env.PLAYWRIGHT_MODULE;
  delete env.CHROMIUM;
  delete env.NODE_PATH;
  env.PATH = dirname(process.execPath) + delimiter + (env.PATH ?? "");
  child = spawn(
    process.execPath,
    [
      bin,
      "--project",
      join(fixtureDir, "cli-stop-project.mjs"),
      "--report",
      reportFile,
    ],
    { cwd: consumer, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  exited = once(child, "exit");
  const ready = Promise.withResolvers();
  let logs = "";
  child.stdout.on("data", (data) => {
    logs += data;
    const match = logs.match(/Daedlo monitor: (http:\/\/[^\s]+)/);
    if (match) ready.resolve(match[1]);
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
    "CLI startup",
  );
  browser = await chromium.launch();
  const ui = await browser.newPage();
  ui.setDefaultTimeout(13000);
  await ui.addInitScript(() => {
    window.statusTiming = [];
    window.stopChanges = [];
    const fetch = window.fetch;
    window.fetch = async (...args) => {
      const start = performance.now();
      const response = await fetch(...args);
      if (args[0] === "/status")
        window.statusTiming.push({
          label: response.headers.get("x-fixture-phase"),
          start,
          headers: performance.now(),
        });
      return response;
    };
    let last;
    new MutationObserver(() => {
      const button = document.querySelector("#stop");
      if (!button || last === button.disabled) return;
      last = button.disabled;
      window.stopChanges.push({ disabled: last, time: performance.now() });
    }).observe(document, { subtree: true, attributes: true, childList: true });
  });
  const errors = [];
  ui.on("pageerror", (e) => errors.push(e.message));
  ui.on("request", (r) => {
    if (r.method() !== "POST") return;
    if (new URL(r.url()).pathname === "/control")
      receipt.controls.push(r.postDataJSON());
    if (new URL(r.url()).pathname === "/command")
      receipt.commands.push(r.postDataJSON().id);
  });
  let firstActive = true,
    recover = false;
  // The first active reply arrives inside its lease. The next one arrives
  // too late and must not extend authorization. Both come from the live CLI.
  await ui.route("**/status", async (route) => {
    const start = performance.now();
    try {
      const res = await route.fetch({ timeout: 8000 });
      if (res.status() !== 200) {
        await route.fulfill({ response: res });
        return;
      }
      const payload = await res.json();
      let label = "slow-idle",
        ms = 3400;
      if (payload.driver.busy && payload.controls.stopRunId) {
        if (recover) {
          label = "recovered";
          ms = 0;
        } else if (firstActive) {
          firstActive = false;
          label = "fresh-active";
          ms = 900;
          receipt.runId = payload.controls.stopRunId;
        } else label = "slow-active";
      }
      await delay(Math.max(0, ms - (performance.now() - start)));
      if (!closing)
        await route.fulfill({
          response: res,
          headers: { ...res.headers(), "x-fixture-phase": label },
        });
    } catch (e) {
      if (!closing && !/closed|aborted|intercept|canceled/i.test(e.message))
        errors.push(e.message);
    }
  });
  await ui.goto(viewer, { waitUntil: "domcontentloaded" });
  const save = ui.locator('button[data-command="save"]');
  const stop = ui.locator("#stop");
  await ui.locator('button[data-command="save"]:enabled').waitFor();
  assert.equal(await ui.locator("#connection").innerText(), "Connected");
  assert.ok(await save.isEnabled());
  assert.ok(await stop.isDisabled());
  const command = ui.waitForResponse(
    (r) => r.url().endsWith("/command") && r.request().method() === "POST",
  );
  command.catch(() => {});
  await save.click();
  await bounded(
    gate.promise,
    "Save reached the app and then the evidence gate",
  );
  await ui.locator("#stop:enabled").waitFor();
  await ui.waitForFunction(
    () =>
      window.stopChanges.some((c) => !c.disabled) &&
      document.querySelector("#stop").disabled,
  );
  await ui.waitForFunction(() =>
    window.statusTiming.some((r) => r.label === "slow-active"),
  );
  assert.equal(await ui.locator("#connection").innerText(), "Connected");
  assert.ok(await stop.isDisabled());
  await stop.dispatchEvent("click");
  // Measure the lease on the same monotonic clock as the page fetches.
  const timing = await ui.evaluate(() => ({
    reads: window.statusTiming.slice(),
    changes: window.stopChanges.slice(),
  }));
  const idle = timing.reads.find((x) => x.label === "slow-idle");
  const active = timing.reads.find((x) => x.label === "fresh-active");
  const late = timing.reads.find((x) => x.label === "slow-active");
  assert.ok(
    idle && active && late,
    "All three response phases must reach the viewer",
  );
  const enable = timing.changes.find((x) => !x.disabled);
  assert.ok(enable, "A fresh active response must authorize Stop");
  const expire = timing.changes.find((x) => x.disabled && x.time > enable.time);
  assert.ok(expire, "Stop must expire while the run is active");
  assert.ok(idle.headers - idle.start >= 3390);
  assert.ok(late.headers - late.start >= 3390);
  assert.ok(
    expire.time - active.start >= 2900 && expire.time - active.start < 3300,
    JSON.stringify(timing),
  );
  assert.ok(
    expire.time - active.headers < 2600,
    "Stop lease starts with the poll",
  );
  assert.equal(
    timing.changes.filter((x) => !x.disabled).length,
    1,
    "Late active status cannot rearm Stop",
  );
  assert.deepEqual(receipt.controls, []);
  receipt.slowIdleReadMs = idle.headers - idle.start;
  receipt.slowActiveReadMs = late.headers - late.start;
  receipt.freshActiveReadMs = active.headers - active.start;
  receipt.expiryFromPollStartMs = expire.time - active.start;
  receipt.expiryAfterReplyMs = expire.time - active.headers;
  receipt.staleStopPosts = receipt.controls.length;
  receipt.slowIdleState = { connection: "Connected", saveEnabled: true };
  receipt.slowActiveState = { connection: "Connected", stopEnabled: false };
  recover = true;
  await ui.locator("#stop:enabled").waitFor();
  const ack = ui.waitForResponse(
    (r) =>
      r.url().endsWith("/control") &&
      r.request().postDataJSON().action === "stop",
  );
  await stop.click();
  const response = await ack;
  assert.equal(response.status(), 200);
  assert.deepEqual(await response.json(), { ok: true, runId: receipt.runId });
  release();
  const result = await (await command).json();
  receipt.result = {
    runId: result.runId,
    execution: result.execution,
    effect: result.effect?.status,
  };
  assert.deepEqual(receipt.result, {
    runId: receipt.runId,
    execution: "stopped",
    effect: "saved",
  });
  assert.deepEqual(receipt.commands, ["save"]);
  assert.deepEqual(receipt.controls, [
    { action: "stop", runId: receipt.runId },
  ]);
  receipt.rows = await (await fetch(fixture + "/records")).json();
  receipt.readbacks = independentReads;
  assert.deepEqual(receipt.rows, [{ id: 1 }]);
  assert.equal(independentReads, 1);
  closing = true;
  child.kill("SIGINT");
  receipt.cliExit = await bounded(exited, "CLI shutdown");
  assert.deepEqual(receipt.cliExit, [0, null]);
  const report = JSON.parse(await readFile(reportFile, "utf8"));
  assert.deepEqual(report.completedRunIds, [receipt.runId]);
  assert.equal(report.lastResult.effect.status, "saved");
  assert.equal(report.lastResult.execution, "stopped");
  assert.equal(report.lastResult.runId, receipt.runId);
  assert.ok(report.resources.every((r) => !r.owned || r.status === "closed"));
  assert.deepEqual(errors, []);
  receipt.status = "PASS";
} catch (error) {
  receipt.status = "FAIL";
  receipt.error = error.message;
  throw error;
} finally {
  closing = true;
  release();
  try {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill("SIGINT");
      try {
        await bounded(exited, "Owned CLI did not shut down");
      } catch (error) {
        child.kill("SIGKILL");
        await exited;
        throw error;
      }
    }
  } finally {
    try {
      await browser?.close();
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await writeFile(
        join(output, "slow-installed-cli.json"),
        JSON.stringify(receipt, null, 2) + "\n",
        { flag: "wx" },
      );
      console.log("Installed CLI Stop timing:", receipt.status);
    }
  }
}
