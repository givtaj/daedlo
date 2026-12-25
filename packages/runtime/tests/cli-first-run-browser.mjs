// The public CLI against a real Chromium page that draws after its load event,
// like most single-page apps: the project's ready check runs before the first
// observation (#100), --exit-after-startup ends scripted checks (#106) and
// --report keeps every completed run (#103). A closed terminal window ends it.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
const runtime = new URL("../src/index.mjs", import.meta.url).href;
const engine = fileURLToPath(new URL("./fake-engine.mjs", import.meta.url));
const terminalScript = fileURLToPath(new URL("./terminal.py", import.meta.url));
fs.chmodSync(engine, 0o755);

// The app draws its heading 700 ms after load. `never` keeps a loading line.
async function serve(t) {
  const server = http.createServer((req, res) => {
    const never = req.url.startsWith("/never");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html><body><div id="app"><p>Loading…</p></div>
<script>${never ? "" : `setTimeout(() => { document.getElementById("app").innerHTML = "<h1>Journal</h1><input id=note>"; }, 700);`}</script>
</body></html>`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function project(t, { url, ready, runs, readyTimeoutMs }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "daedlo-first-run-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "project.mjs");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";
import { createDriverSession } from ${JSON.stringify(runtime)};
export function createProject() {
  fs.writeFileSync(${JSON.stringify(path.join(root, "pid"))}, String(process.pid));
  return {
    url: ${JSON.stringify(url)},
    ${ready ? `ready: ({ page }) => page.locator("h1").waitFor(),` : ""}
    ${readyTimeoutMs ? `readyTimeoutMs: ${readyTimeoutMs},` : ""}
    async createSession({ page, context, ownSession }) {
      const drawn = (await page.locator("h1").count()) === 1;
      fs.writeFileSync(${JSON.stringify(path.join(root, "drawn.json"))}, JSON.stringify(drawn));
      const session = ownSession(await createDriverSession({
        page, context, enginePath: ${JSON.stringify(engine)},
        adapter: {
          model: { id: "test", version: "1" },
          observe: async () => ({
            connected: true,
            session: "alpha",
            facts: { text: await page.locator("#note").inputValue().catch(() => ""), saved: false },
          }),
          handlers: {
            edit: (params, x) => x.fill(page.locator("#note"), params.text, { instant: true }),
            save: (params, x) => x.click(page.locator("h1")),
          },
        },
      }));
      for (let i = 0; i < ${runs}; i++) {
        const result = await session.execute("edit", { text: "check " + i }, (await session.snapshot()).revision);
        if (!result.passed) process.exitCode = 2;
      }
      if (!process.exitCode) process.exitCode = 3;
      return session;
    },
  };
}
`,
  );
  return { file, root };
}

async function launch(args) {
  const child = spawn(process.execPath, [cli, ...args], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "",
    stderr = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const timer = setTimeout(() => child.kill("SIGKILL"), 60000);
  const [code] = await once(child, "exit");
  clearTimeout(timer);
  return { code, stdout, stderr };
}

test("the ready check lets a late-drawing app draw before the first step, and the CLI exits with every run reported", async (t) => {
  const url = await serve(t);
  const { file, root } = project(t, { url, ready: true, runs: 17 });
  const report = path.join(root, "report.json");
  const result = await launch([
    "--project",
    file,
    "--report",
    report,
    "--exit-after-startup",
  ]);
  assert.equal(result.code, 3, result.stderr);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(root, "drawn.json"), "utf8")),
    true,
    "The app had drawn before the project's first observation",
  );
  assert.doesNotMatch(result.stdout, /Daedlo monitor:/, "No viewer starts");
  assert.match(result.stdout, /startup finished, closing/);
  const written = JSON.parse(fs.readFileSync(report, "utf8"));
  assert.equal(written.completedRunIds.length, 16);
  assert.equal(written.completedRunsEvicted, 1);
  assert.equal(written.runs.length, 17, "Every completed run is in the file");
  assert.equal(written.runsOmitted, 0);
  assert.ok(written.runs.every((run) => run.lastResult.passed === true));
  assert.ok(
    written.resources.every((resource) =>
      ["closed", "attached"].includes(resource.status),
    ),
    JSON.stringify(written.resources),
  );
});

test("without a ready check the first observation sees the loading page", async (t) => {
  const url = await serve(t);
  const { file, root } = project(t, { url, ready: false, runs: 0 });
  const result = await launch(["--project", file, "--exit-after-startup"]);
  assert.equal(result.code, 3, result.stderr);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(root, "drawn.json"), "utf8")),
    false,
  );
});

test("a ready check that never passes ends startup and says what the page showed", async (t) => {
  const url = await serve(t);
  const { file, root } = project(t, {
    url: `${url}/never?token=private`,
    ready: true,
    runs: 0,
    readyTimeoutMs: 1500,
  });
  const result = await launch(["--project", file, "--exit-after-startup"]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /ready check did not finish within 1\.5 s/);
  assert.match(result.stderr, /The page showed: "Loading…"/);
  assert.match(result.stderr, /at http:\/\/127\.0\.0\.1:\d+\/never:/);
  assert.doesNotMatch(result.stderr, /private/);
  assert.equal(fs.existsSync(path.join(root, "drawn.json")), false);
});

// As people start it: a shell in a terminal window, and the viewer open.
test("a closed terminal window ends the CLI, its browser and its open viewer", async (t) => {
  const url = await serve(t);
  const { file, root } = project(t, { url, ready: true, runs: 1 });
  const report = path.join(root, "report.json");
  const until = async (check, message) => {
    for (const end = Date.now() + 20000; !check(); ) {
      assert.ok(Date.now() < end, message());
      await new Promise((done) => setTimeout(done, 50));
    }
  };
  const terminal = spawn(
    "python3",
    ["-I", terminalScript, "/bin/sh", "-c", '"$0" "$@"; true']
      .concat(process.execPath, cli)
      .concat("--project", file, "--report", report),
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  let shown = "";
  terminal.stdout.on("data", (chunk) => (shown += chunk));
  const viewer = () => shown.match(/Daedlo monitor: (http:\S+)\s/)?.[1];
  t.after(() => terminal.kill());
  await until(viewer, () => `No viewer: ${shown}`);
  const pid = Number(fs.readFileSync(path.join(root, "pid"), "utf8"));
  const alive = () => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  t.after(() => alive() && process.kill(pid, "SIGKILL"));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(viewer(), { waitUntil: "domcontentloaded" });
  await page.locator("#connection", { hasText: "Connected" }).waitFor();
  assert.equal(alive(), true);
  terminal.stdin.end();
  await until(
    () => !alive(),
    () => "The CLI outlived its window",
  );
  const written = JSON.parse(fs.readFileSync(report, "utf8"));
  assert.equal(written.runs.length, 1);
  assert.ok(written.resources.some((r) => r.label === "controlled browser"));
  assert.ok(
    written.resources.every((r) => ["closed", "attached"].includes(r.status)),
    JSON.stringify(written.resources),
  );
  await assert.rejects(fetch(viewer()), "The viewer is still served");
});
