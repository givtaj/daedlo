import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const parseFile = async (path) => JSON.parse(await readFile(path, "utf8"));

async function within(promise, ms, message) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

test("A missing Rust install stops the sample with install steps before startup", async (t) => {
  const artifacts = join(root, "artifacts");
  await mkdir(artifacts, { recursive: true });
  // An empty directory as the whole PATH: no cargo, as on a machine without Rust.
  const bin = await mkdtemp(join(artifacts, "sample-save-no-rust-"));
  const sampleRoot = join(artifacts, "sample-save");
  const runs = () =>
    readdir(sampleRoot).catch((err) => {
      if (err.code === "ENOENT") return [];
      throw err;
    });
  const previous = await runs();
  const child = spawn(
    process.execPath,
    [
      "packages/runtime/src/cli.mjs",
      "--project",
      "examples/sample-save/project.mjs",
    ],
    {
      cwd: root,
      env: { ...process.env, PATH: bin },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const exited = once(child, "close");
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGTERM");
    await within(exited, 12000, "Sample CLI failed to close");
  });
  const [stdout, stderr] = await within(
    Promise.all([text(child.stdout), text(child.stderr)]),
    60000,
    "Sample without Rust did not exit",
  );
  assert.deepEqual(await exited, [1, null], stderr);
  assert.match(stderr, /Rust is not installed/);
  assert.match(stderr, /no cargo command was found/i);
  assert.match(stderr, /https:\/\/sh\.rustup\.rs/);
  assert.match(stderr, /open a new terminal and run npm run sample:save/);
  assert.doesNotMatch(
    stderr,
    /^\s+at /m,
    "A missing tool is a setup problem, not a crash: print no stack trace.",
  );
  assert.doesNotMatch(stderr, /ENOENT/);
  assert.doesNotMatch(
    stdout,
    /Evidence directory|Building the disposable note model/,
    "The sample must stop before it starts anything.",
  );
  assert.deepEqual(
    await runs(),
    previous,
    "A run that cannot build must not leave an evidence directory behind.",
  );
});

test("SIGTERM to the CLI cancels the sample compiler during startup", async (t) => {
  const artifacts = join(root, "artifacts");
  await mkdir(artifacts, { recursive: true });
  const bin = await mkdtemp(join(artifacts, "sample-save-cancel-"));
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let compiler;
  t.after(() => {
    compiler?.destroy();
    server.close();
  });
  // Cargo starts another process, just as a real build starts rustc. Hold
  // that compiler after TERM until the test has inspected its build directory.
  await writeFile(
    join(bin, "cargo"),
    `#!/usr/bin/env node
import net from "node:net";
import { spawn } from "node:child_process";
if (process.argv[2] !== "rustc") {
  spawn(process.execPath, [process.argv[1], "rustc", ...process.argv.slice(2)], {stdio: "ignore"});
} else {
const socket = net.connect(${server.address().port}, "127.0.0.1");
process.once("SIGTERM", () => socket.write("SIGTERM\\n"));
socket.once("connect", () => socket.write(process.argv[process.argv.indexOf("--target-dir") + 1] + "\\n"));
socket.on("error", () => socket.destroy());
socket.once("close", () => process.exit(1));
}
`,
    { mode: 0o700 },
  );
  const connected = once(server, "connection").then(([socket]) => {
    compiler = socket;
    return socket;
  });
  const owner = spawn(
    process.execPath,
    [
      "packages/runtime/src/cli.mjs",
      "--project",
      "examples/sample-save/project.mjs",
    ],
    {
      cwd: root,
      env: { ...process.env, PATH: bin + ":" + process.env.PATH },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  const exited = once(owner, "close");
  t.after(async () => {
    compiler?.destroy();
    if (owner.exitCode === null && owner.signalCode === null)
      owner.kill("SIGTERM");
    await within(exited, 12000, "Sample CLI failed to close");
  });
  const progress = Promise.withResolvers();
  createInterface({ input: owner.stdout }).on("line", (line) => {
    if (line.startsWith("Still building (10 s).")) progress.resolve(line);
  });
  const socket = await within(
    connected,
    15000,
    "Sample failed to launch Cargo",
  );
  const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
  const { value: target } = await within(
    lines.next(),
    5000,
    "Compiler failed to identify its build",
  );
  const build = dirname(target);
  const evidence = dirname(build);
  assert.equal(dirname(evidence), join(artifacts, "sample-save"));
  // A first build can take half a minute with Cargo's output captured, so the
  // sample says it is still working instead of leaving the terminal silent.
  assert.match(
    await within(progress.promise, 15000, "A slow build printed no progress"),
    /downloads the pinned Rust version/,
  );
  owner.kill("SIGTERM");
  assert.equal(
    (
      await within(
        lines.next(),
        5000,
        "CLI cancellation never reached the running compiler",
      )
    ).value,
    "SIGTERM",
  );
  assert.ok((await stat(build)).isDirectory());
  socket.end();
  assert.deepEqual(
    await within(exited, 10000, "Cancelled sample failed to shut down"),
    [0, null],
  );
  assert.deepEqual(
    await readdir(evidence),
    [],
    "Cancellation must dispose of temporary build files without publishing run reports.",
  );
});

test("npm sample:save leaves the verified result and guarded refusal inspectable after shutdown", async (t) => {
  const artifacts = join(root, "artifacts");
  await mkdir(artifacts, { recursive: true });
  const output = await mkdtemp(join(artifacts, "sample-save-check-"));
  const sessionReport = join(output, "session.json");
  const sampleRoot = join(artifacts, "sample-save");
  const previous = await readdir(sampleRoot).catch((err) => {
    if (err.code === "ENOENT") return [];
    throw err;
  });
  const child = spawn(
    "npm",
    ["run", "sample:save", "--", "--report", sessionReport],
    {
      cwd: root,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let closed = false;
  const exited = once(child, "close").then((value) => {
    closed = true;
    return value;
  });
  function signalGroup(signal) {
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  t.after(async () => {
    if (closed) return;
    signalGroup("SIGTERM");
    try {
      await within(exited, 12000, "Sample did not finish cleanup");
    } catch (error) {
      signalGroup("SIGKILL");
      await exited;
      throw error;
    }
  });

  const lines = [];
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
  const ready = Promise.withResolvers();
  createInterface({ input: child.stdout }).on("line", (line) => {
    lines.push(line);
    if (line.startsWith("Model: starter@1") && line.includes("Ctrl+C to close"))
      ready.resolve();
  });
  exited.then(
    ([code, signal]) =>
      ready.reject(
        new Error(
          "Sample quit before opening its viewer: " +
            [code, signal, ...lines, stderr].join("\n"),
        ),
      ),
    ready.reject,
  );
  await within(ready.promise, 150000, "Sample startup timed out");
  function printed(prefix) {
    const matches = lines.filter((line) => line.startsWith(prefix));
    assert.equal(
      matches.length,
      1,
      "Expected one stdout line starting with " + prefix,
    );
    return matches[0].slice(prefix.length).trim();
  }
  const evidence = printed("Evidence directory: ");
  assert.equal(dirname(evidence), sampleRoot);
  assert.ok(
    !previous.includes(basename(evidence)),
    "The command must create a fresh evidence directory.",
  );
  assert.equal((await stat(evidence)).mode & 0o777, 0o700);
  assert.match(
    printed("Saved: "),
    /completed.*success.*saved.*1 matching note/,
  );
  assert.match(
    printed("Rejected: "),
    /rejected.*recipe_disabled.*not_attempted.*1 note.*pending draft preserved/i,
  );
  const savedPath = printed("Saved report: ");
  const rejectedPath = printed("Rejected report: ");
  assert.equal(savedPath, join(evidence, "saved.json"));
  assert.equal(rejectedPath, join(evidence, "rejected.json"));
  const saved = await parseFile(savedPath);
  const rejected = await parseFile(rejectedPath);
  for (const path of [savedPath, rejectedPath]) {
    assert.equal((await stat(path)).mode & 0o777, 0o600);
  }
  for (const report of [saved, rejected]) {
    assert.equal(report.format, "browser-driver-report/1");
    assert.equal(report.lastResult.command, "save_example");
    assert.equal(report.lastResult.recipe, true);
    assert.ok(!report.lastResult.cleanupFailed, "Completed run cleanup failed");
    assert.ok(report.runId);
    assert.equal(report.lastResult.runId, report.runId);
    assert.equal(report.eventRange.truncated, false);
    assert.ok(report.events.length > 0);
    assert.ok(report.events.every((event) => event.runId === report.runId));
  }
  assert.notEqual(saved.runId, rejected.runId);
  assert.equal(saved.lastResult.ok, true);
  assert.equal(saved.lastResult.execution, "completed");
  assert.equal(saved.lastResult.outcome.kind, "success");
  assert.equal(saved.lastResult.effect.status, "saved");
  assert.equal(rejected.lastResult.ok, false);
  assert.equal(rejected.lastResult.execution, "rejected");
  assert.equal(rejected.lastResult.error_code, "recipe_disabled");
  assert.equal(rejected.lastResult.effect.status, "not_attempted");

  const viewer = new URL(printed("Daedlo monitor: "));
  assert.equal(viewer.hostname, "127.0.0.1");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  assert.equal((await page.goto(viewer.href)).status(), 200);
  await page.waitForFunction(
    (id) =>
      document.querySelector("#result-identity")?.textContent.includes(id) &&
      document.querySelector("#browser-image")?.naturalWidth > 0,
    rejected.runId,
  );
  assert.match(
    await page.locator("#effect-label").innerText(),
    /not.attempted/i,
  );
  // The refusal is the expected result, so it must not read as a broken run.
  assert.equal(await page.locator("#outcome-kind").innerText(), "Refused");
  assert.equal(
    await page.locator("#progress-label").innerText(),
    "0 of 2 steps finished",
  );
  assert.deepEqual(
    await page
      .locator("#flow-steps > li")
      .evaluateAll((items) => items.map((item) => item.dataset.stepStatus)),
    ["not-run", "not-run"],
  );
  assert.deepEqual(errors, []);
  const statusUrl = new URL("/status", viewer).href;
  const status = await (await page.request.get(statusUrl)).json();
  assert.deepEqual(status.connections, { browser: true, application: true });
  assert.equal(status.frontend.matchesTarget, true);
  assert.equal(status.frontend.matchesModel, true);
  assert.equal(status.driver.lastResult.runId, rejected.runId);
  assert.equal(status.driver.state.id, "editor.draft");
  const fixture = new URL(status.frontend.currentOrigin);
  assert.equal(fixture.hostname, "127.0.0.1");
  const notesUrl = new URL("/api/notes", fixture).href;
  const notes = await page.request.get(notesUrl);
  assert.equal(notes.status(), 200);
  const { items } = await notes.json();
  assert.deepEqual(
    items.map(({ text, category }) => ({ text, category })),
    [{ text: "Starter note", category: "plain" }],
  );
  await page.screenshot({ path: join(output, "viewer.png") });
  await page.close();

  // A terminal sends Ctrl+C to the whole foreground process group, including npm.
  signalGroup("SIGINT");
  const [code, signal] = await within(
    exited,
    15000,
    "Ctrl+C did not close the sample",
  );
  assert.ok(
    code === 0 || code === 130 || signal === "SIGINT",
    [code, signal, stderr].join(" "),
  );
  const finalReport = await parseFile(sessionReport);
  assert.equal(finalReport.lastResult.runId, rejected.runId);
  assert.ok(finalReport.completedRunIds.includes(saved.runId));
  assert.ok(finalReport.completedRunIds.includes(rejected.runId));
  const owned = finalReport.resources.filter((r) => r.owned);
  for (const label of [
    "live viewer",
    "controlled browser",
    "driver session",
    "disposable note fixture",
    "temporary starter model build",
  ]) {
    assert.ok(
      owned.some((r) => r.label === label),
      "Missing cleanup receipt for " + label,
    );
  }
  assert.ok(
    owned.every((r) => r.status === "closed"),
    JSON.stringify(owned),
  );
  for (const url of [statusUrl, notesUrl]) {
    await assert.rejects(
      fetch(url),
      (e) => e.cause?.code === "ECONNREFUSED",
      "Owned endpoint stayed open: " + url,
    );
  }
  assert.deepEqual(
    (await readdir(evidence)).sort(),
    ["rejected.json", "saved.json"],
    "Shutdown should leave only the two reports in the sample evidence directory.",
  );
  assert.deepEqual(await parseFile(savedPath), saved);
  assert.deepEqual(await parseFile(rejectedPath), rejected);
  t.diagnostic("Sample reports: " + evidence);
  t.diagnostic("Viewer screenshot and shutdown report: " + output);
});
