// Exercise the actual CLI, viewer and Rust model on a pre-existing, signed-in
// tab. Only Chrome's permission channel is substituted by this fixture.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const notebook = new URL("../../../examples/notebook/", import.meta.url);

async function startProtectedNotebook() {
  const html = await readFile(new URL("index.html", notebook));
  const cookie = "test_session=" + randomUUID();
  let signIns = 0;
  const server = http.createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/signin" && req.method === "POST") {
      signIns++;
      res.writeHead(303, {
        Location: "/notebook",
        "Set-Cookie": cookie + "; HttpOnly; SameSite=Strict; Path=/",
      });
      return res.end();
    }
    if (req.url === "/") {
      res.setHeader("Content-Type", "text/html");
      return res.end(
        '<form method="post" action="/signin"><button>Sign in</button></form>',
      );
    }
    if (req.headers.cookie !== cookie) {
      res.writeHead(403);
      return res.end();
    }
    if (req.url === "/notebook") {
      res.setHeader("Content-Type", "text/html");
      return res.end(html);
    }
    if (req.url === "/api/session") {
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ session: "test-reader" }));
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: "http://127.0.0.1:" + server.address().port,
    signIns: () => signIns,
    close: async () => {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}

// Chrome writes its port file some time after it starts.
async function debuggingPort(profile) {
  const file = join(profile, "DevToolsActivePort");
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    try {
      const [, port] = (await readFile(file, "utf8")).match(/^(\d+)\n/) ?? [];
      if (port) return port;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await delay(25);
  }
  throw Error(`Chrome wrote no debugging port to ${file} within 10 seconds.`);
}

test(
  "Use my open Chrome edits the signed-in tab and leaves the browser usable after disconnect",
  { timeout: 45000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "daedlo-open-chrome-"));
    const app = await startProtectedNotebook();
    let context,
      child,
      exited,
      log = "";
    try {
      const profile = join(root, "profile");
      context = await chromium.launchPersistentContext(profile, {
        executablePath: process.env.CHROMIUM || chromium.executablePath(),
        headless: true,
        args: ["--remote-debugging-port=0"],
      });
      context.setDefaultTimeout(10000);
      const port = await debuggingPort(profile);
      const target = context.pages()[0];
      const protectedUrl = app.url + "/notebook";
      assert.equal((await context.request.get(protectedUrl)).status(), 403);
      await target.goto(app.url);
      const unrelated = await context.newPage();
      const otherOrigin = app.url.replace("127.0.0.1", "localhost");
      await unrelated.goto(otherOrigin);
      await unrelated.setContent(
        "<title>Private unrelated tab</title><textarea>Other draft</textarea>",
      );

      const wrapper = join(root, "chrome.mjs");
      await writeFile(
        wrapper,
        `
      import assert from "node:assert/strict";
      import { chromium as actual } from ${JSON.stringify(import.meta.resolve("playwright"))};
      export const chromium = {
        launch() { throw Error("Unexpected fresh browser"); },
        connectOverCDP(channel, options) {
          assert.equal(channel, "chrome");
          assert.equal(options.noDefaults, true);
          return actual.connectOverCDP("http://127.0.0.1:${port}", options);
        }
      };
    `,
      );
      const project = join(root, "project.mjs");
      const engine = fileURLToPath(
        new URL("../../target/debug/notebook-engine", notebook),
      );
      await writeFile(
        project,
        `
      import { createNotebookAdapter } from ${JSON.stringify(new URL("adapter.mjs", notebook).href)};
      export function createProject() {
        return { url: ${JSON.stringify(app.url)}, enginePath: ${JSON.stringify(engine)},
          createAdapter: ({page}) => createNotebookAdapter(page) };
      }
    `,
      );
      const cli =
        process.env.CLI_TEST_BINARY ||
        fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
      const env = { ...process.env, PLAYWRIGHT_MODULE: wrapper };
      delete env.CHROMIUM;
      async function startCli(...named) {
        log = "";
        child = spawn(
          process.execPath,
          [cli, "--project", project, "--use-my-open-chrome", ...named],
          {
            cwd: root,
            env,
            stdio: "pipe",
          },
        );
        exited = once(child, "close");
        for (const stream of [child.stdout, child.stderr])
          stream.on("data", (data) => {
            log += data.toString();
          });
        // With a tab's name nobody is at the terminal.
        if (named.length) child.stdin.end();
        else await waitForOutput(/Press Enter/i);
      }
      async function waitForOutput(pattern) {
        const deadline = Date.now() + 10000;
        while (
          !pattern.test(log) &&
          child.exitCode === null &&
          child.signalCode === null &&
          Date.now() < deadline
        )
          await delay(25);
        assert.match(log, pattern);
        return log.match(pattern);
      }
      await startCli();
      assert.doesNotMatch(log, /Daedlo monitor:/);
      await target.getByRole("button", { name: "Sign in" }).click();
      await target.waitForURL(protectedUrl);
      await target.waitForFunction(
        () => document.querySelector("#account")?.textContent === "test-reader",
      );
      const note = target.getByLabel("Note", { exact: true });
      await note.fill("Draft before attachment");
      async function confirmTab() {
        child.stdin.write("\n");
        const [, url] = await waitForOutput(
          /Daedlo monitor: (http:\/\/127\.0\.0\.1:\d+)/,
        );
        return url;
      }
      const url = await confirmTab();
      const ui = await context.newPage();
      await ui.goto(url, { waitUntil: "domcontentloaded" });
      await ui.waitForFunction(
        () => document.querySelector("img")?.naturalWidth > 0,
      );
      const status = await (await ui.request.get(url + "/status")).json();
      assert.equal(status.driver.state.id, "notebook.draft");
      assert.equal(status.driver.lastResult, null);
      assert.equal(await note.inputValue(), "Draft before attachment");
      const editor = ui.locator('[data-command-id="edit"]');
      await editor
        .locator('textarea,input[type="text"]')
        .fill("Edited using connected Chrome");
      const edited = ui.waitForResponse(
        (r) => r.url() === url + "/command" && r.request().method() === "POST",
      );
      await editor.locator('[data-command="edit"]').click();
      const result = await (await edited).json();
      assert.equal(result.outcome.kind, "success");
      assert.equal(result.execution, "completed");
      assert.equal(await note.inputValue(), "Edited using connected Chrome");
      await ui.waitForFunction(
        () =>
          document.querySelector("#execution-state")?.textContent ===
          "Completed",
      );
      if (process.env.OPEN_CHROME_TEST_SCREENSHOT)
        await ui.screenshot({ path: process.env.OPEN_CHROME_TEST_SCREENSHOT });

      const [exitStatus] = await Promise.all([
        once(child, "close", { signal: AbortSignal.timeout(10000) }),
        ui.getByRole("button", { name: "Disconnect", exact: true }).click(),
      ]);
      assert.deepEqual(exitStatus, [0, null], log);
      assert.equal(await note.inputValue(), "Edited using connected Chrome");
      assert.equal(
        await unrelated.locator("textarea").inputValue(),
        "Other draft",
      );
      assert.equal((await target.reload()).status(), 200);
      await target.waitForFunction(
        () => document.querySelector("#account")?.textContent === "test-reader",
      );
      assert.equal(app.signIns(), 1);
      assert.doesNotMatch(log, /Private unrelated tab|Other draft/);

      await startCli();
      const reattachedViewer = await confirmTab();
      assert.equal(
        (await ui.request.get(reattachedViewer + "/status")).status(),
        200,
      );

      // This connection stands for the user, who goes on using another tab.
      const dialogs = [];
      context.on("dialog", (dialog) => dialogs.push(dialog));
      const stillOpen = async (count) => {
        for (const end = Date.now() + 10000; dialogs.length < count; ) {
          assert.ok(Date.now() < end, "No dialog appeared");
          await delay(25);
        }
        await delay(1000);
        assert.equal(dialogs.length, count);
        return dialogs.at(-1);
      };
      await unrelated.locator("textarea").click();
      const answer = unrelated.evaluate(() => confirm("Delete the draft?"));
      await (await stillOpen(1)).accept();
      assert.equal(await answer, true);
      await unrelated.evaluate(() =>
        addEventListener("beforeunload", (event) => event.preventDefault()),
      );
      await unrelated.close({ runBeforeUnload: true });
      await (await stillOpen(2)).dismiss();
      assert.equal(
        await unrelated.locator("textarea").inputValue(),
        "Other draft",
      );
      // "Leave site?" in the selected tab waits too, and the terminal says so.
      await note.click();
      await note.fill("Draft in the selected tab");
      await target.evaluate(() => {
        onbeforeunload = (event) => event.preventDefault();
      });
      await target.close({ runBeforeUnload: true });
      await (await stillOpen(3)).dismiss();
      await target.evaluate(() => {
        onbeforeunload = null;
      });
      assert.equal(await note.inputValue(), "Draft in the selected tab");
      await waitForOutput(/Chrome asks "Leave site\?" in the selected tab/);
      const [afterLeavingSite] = await Promise.all([
        once(child, "close", { signal: AbortSignal.timeout(10000) }),
        target.goto(otherOrigin),
      ]);
      assert.deepEqual(afterLeavingSite, [0, null], log);
      assert.equal(
        await target.getByRole("button", { name: "Sign in" }).isVisible(),
        true,
      );
      assert.equal((await target.goto(protectedUrl)).status(), 200);
      assert.equal(
        await unrelated.locator("textarea").inputValue(),
        "Other draft",
      );
      assert.equal(app.signIns(), 1);

      const secondTab = await context.newPage();
      await secondTab.goto(app.url);
      await startCli("--chrome-tab", "notebook");
      await waitForOutput(/Daedlo monitor: /);
      assert.match(
        log,
        new RegExp(
          `Using the tab "Notebook · driver example" at ${app.url}\\.`,
        ),
      );
      assert.doesNotMatch(log, /Press Enter|Private unrelated tab/);
      await Promise.all([
        once(child, "close", { signal: AbortSignal.timeout(10000) }),
        target.goto(otherOrigin),
      ]);
      assert.equal(secondTab.url(), app.url + "/");

      await target.goto(protectedUrl);
      await secondTab.goto(protectedUrl);
      await startCli("--chrome-tab", "notebook");
      assert.deepEqual(
        await once(child, "close", { signal: AbortSignal.timeout(10000) }),
        [1, null],
      );
      assert.match(log, /2 open tabs at .* have "notebook" in their titles/);
      assert.doesNotMatch(log, /Daedlo monitor:/);
      assert.equal(target.url(), protectedUrl);
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        await exited;
      }
      try {
        await context?.close();
      } finally {
        await app.close();
        await rm(root, { recursive: true, force: true });
      }
    }
  },
);
