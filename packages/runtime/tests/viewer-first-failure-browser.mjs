// Real Chromium checks over a synthetic note page; not customer acceptance.
// Covers a strict-locator failure before any write, a post-write assertion,
// and the viewer's rendering of the retained first failed check and of the
// page text and screenshot kept for a step that did not pass.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";
import { createDriverSession } from "../src/session.mjs";
import { createViewer } from "../src/viewer/server.mjs";

const enginePath = fileURLToPath(new URL("./fake-engine.mjs", import.meta.url));
const secret = "private-note-body-7f3a";

function page({ duplicate }) {
  return `<!doctype html><title>Synthetic notes</title>
<h1>Synthetic notes</h1>
<p id="status">Draft</p>
<button type="button" class="save">Save</button>
${duplicate ? '<button type="button" class="save">Save</button>' : ""}
<script>
for (const button of document.querySelectorAll(".save"))
  button.onclick = async () => {
    const response = await fetch("/api/notes?token=${secret}", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "${secret}" }),
    });
    if (response.ok) document.querySelector("#status").textContent = "Saved";
  };
</script>`;
}

test("viewer shows the first failed check from pre-write and post-write Chromium runs", async () => {
  const root = resolve(
    process.env.FIRST_FAILURE_OUTPUT || "artifacts/first-failure",
  );
  await mkdir(root, { recursive: true });
  const output = await mkdtemp(join(root, "run-"));
  let mode = "duplicate",
    writes = 0;
  const server = http.createServer((req, res) => {
    if (req.method === "POST" && req.url.startsWith("/api/notes")) {
      writes++;
      // Accept the request but fail to persist it.
      res.writeHead(500).end();
      return;
    }
    res.setHeader("Content-Type", "text/html");
    res.end(page({ duplicate: mode === "duplicate" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const receipt = { scope: "Synthetic Chromium conformance", errors: [] };
  let driver, viewer;
  try {
    const app = await browser.newPage();
    await app.goto(origin);
    let failSave = true;
    driver = await createDriverSession({
      page: app,
      context: app.context(),
      enginePath,
      pageEvidence: true,
      adapter: {
        model: { id: "test", version: "1" },
        observe: async () => ({
          connected: true,
          session: "synthetic",
          facts: {
            text: "note",
            saved: (await app.locator("#status").textContent()) === "Saved",
          },
        }),
        effectStatus: () => ({
          status: writes ? "uncertain" : "not_attempted",
        }),
        handlers: {
          edit: async () => {},
          save: async (_, x) => {
            const before = writes;
            const button = app.getByRole("button", { name: "Save" });
            const response = app
              .waitForResponse((r) => r.url().includes("/api/notes"), {
                timeout: 5000,
              })
              .catch(() => null);
            try {
              await x.click(button);
            } catch (error) {
              const matches = await button.count();
              x.recordFailure({
                check: "save-button.unique",
                label: "Save button is unique",
                expected: 1,
                observed: matches,
                locator: { matches },
                write: writes > before ? "dispatched" : "not_dispatched",
                writes: writes - before,
              });
              throw error;
            }
            const status = (await response)?.status();
            const shown = await app.locator("#status").textContent();
            if (failSave && shown !== "Saved") {
              x.recordFailure({
                check: "note.persisted",
                label: "Saved note is shown",
                expected: "Saved",
                observed: shown,
                request: { method: "POST", route: "Save note", status },
                write: "dispatched",
                writes: writes - before,
              });
              throw new Error(`Save failed with private body ${secret}`);
            }
          },
        },
      },
    });
    viewer = await createViewer({
      page: app,
      context: app.context(),
      session: driver,
    });
    const ui = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    ui.on("pageerror", (error) => receipt.errors.push(error.message));
    await ui.goto(viewer.url);
    const run = async () =>
      driver.execute("save", {}, (await driver.snapshot()).revision);

    // Pre-write: Playwright's strict locator finds two buttons.
    const pre = await run();
    assert.equal(pre.execution, "rejected");
    assert.equal(pre.firstFailure.phase, "before_effect");
    assert.deepEqual(pre.firstFailure.locator, { matches: 2 });
    assert.equal(pre.firstFailure.write, "not_dispatched");
    assert.equal(pre.firstFailure.writes, 0);
    assert.equal(writes, 0);
    await ui.waitForFunction(
      (id) =>
        document.querySelector("#first-failure")?.dataset.check === id &&
        !document.querySelector("#first-failure").hidden,
      "save-button.unique",
    );
    const preText = await ui.locator("#first-failure").innerText();
    assert.match(preText, /Save button is unique/);
    assert.match(preText, /Step 1 \(save\) · before any guarded write/);
    assert.match(preText, /Expected 1 · Observed 2/);
    assert.match(preText, /Locator matches: 2/);
    assert.match(preText, /Business write: Not dispatched \(0 writes\)/);
    await ui.screenshot({
      path: join(output, "pre-write.png"),
      fullPage: true,
    });

    // Post-write: one write is dispatched and the server does not persist it.
    mode = "single";
    await app.goto(origin);
    const post = await run();
    assert.equal(post.execution, "failed");
    assert.equal(post.firstFailure.phase, "after_effect");
    assert.equal(post.firstFailure.write, "dispatched");
    assert.equal(post.firstFailure.writes, 1);
    assert.deepEqual(post.firstFailure.request, {
      method: "POST",
      route: "Save note",
      status: 500,
    });
    assert.deepEqual(post.effect, { status: "uncertain" });
    assert.equal(writes, 1);
    await ui.waitForFunction(
      (id) => document.querySelector("#first-failure")?.dataset.check === id,
      "note.persisted",
    );
    const postText = await ui.locator("#first-failure").innerText();
    assert.match(postText, /after a guarded write/);
    assert.match(postText, /Expected Saved · Observed Draft/);
    assert.match(postText, /Request: POST Save note status 500/);
    assert.match(postText, /Business write: Dispatched \(1 write\)/);
    assert.match(
      await ui.locator("#effect-label").innerText(),
      /Execution: Failed · Application effect: Uncertain/,
    );
    assert.match(post.page.text, /^Synthetic notes Draft Save$/);
    assert.equal(post.page.screenshot, true);
    await ui.waitForFunction(() => {
      const image = document.querySelector("#result-page-screenshot");
      return (
        !document.querySelector("#result-page").hidden &&
        !image.hidden &&
        image.complete &&
        image.naturalWidth > 0
      );
    });
    assert.equal(
      await ui.locator("#result-page-text").innerText(),
      "“Synthetic notes Draft Save”",
    );
    // The card grows past its compact cap so the page shows without an inner scroll.
    const card = await ui.evaluate(() => {
      const element = document.querySelector("#last-result");
      return {
        height: element.getBoundingClientRect().height,
        cap: getComputedStyle(element).maxHeight,
      };
    });
    assert.notEqual(card.cap, "132px");
    assert.ok(card.height > 132, `Result card height ${card.height}`);
    const report = JSON.stringify(driver.report({ runId: post.runId }));
    assert.doesNotMatch(report, new RegExp(secret));
    assert.doesNotMatch(report, /api\/notes/);
    assert.doesNotMatch(
      await ui.locator("body").innerText(),
      new RegExp(secret),
    );
    await ui.locator("#first-failure").scrollIntoViewIfNeeded();
    await ui.screenshot({
      path: join(output, "post-write.png"),
      fullPage: true,
    });
    await ui.setViewportSize({ width: 390, height: 844 });
    const layout = await ui.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    assert.equal(layout.scroll, layout.width, "No horizontal overflow");
    await ui.locator("#first-failure").scrollIntoViewIfNeeded();
    await ui.screenshot({
      path: join(output, "post-write-narrow.png"),
      fullPage: true,
    });

    // Without diagnostics the generic result remains and the panel hides.
    failSave = false;
    await app.goto(origin);
    const plain = await run();
    assert.equal(plain.firstFailure, undefined);
    await ui.waitForFunction(
      () => document.querySelector("#first-failure").hidden,
    );
    await ui.waitForFunction(
      () => document.querySelector("#result-page").hidden,
    );
    assert.equal(
      await ui.evaluate(
        () =>
          getComputedStyle(document.querySelector("#last-result")).maxHeight,
      ),
      "132px",
    );
    assert.deepEqual(receipt.errors, []);
  } finally {
    await writeFile(
      join(output, "receipt.json"),
      JSON.stringify(receipt, null, 2),
    ).catch(() => {});
    await viewer?.close();
    await driver?.close();
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
});
