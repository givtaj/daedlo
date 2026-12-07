import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { openCatalog } from "../packages/universal/src/catalog.mjs";
import { initializeWorkspace } from "../packages/universal/vendor/tools/lib/workspace.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));

test(
  "the Universal CLI shows shipped and local work with a copyable next task for each area",
  { timeout: 35000 },
  async () => {
    const dir = await realpath(
      await mkdtemp(join(tmpdir(), "universal-areas-")),
    );
    const workspace = join(dir, "workspace");
    let child, exited, browser;
    try {
      await initializeWorkspace({
        schemaVersion: 2,
        workspace: { id: "areas", root: workspace, journal: 1 },
        store: join(dir, "store"),
        registration: { projectId: "areas", sourceRoot: join(dir, "source") },
      });
      await (await openCatalog({ root: workspace, create: true })).close();
      child = spawn(
        process.execPath,
        [
          join(repo, "packages/universal/src/cli.mjs"),
          "serve",
          "--workspace",
          workspace,
        ],
        {
          cwd: dir,
          stdio: ["ignore", "pipe", "inherit"],
        },
      );
      exited = once(child, "exit");
      const ready = Promise.withResolvers();
      let stdout = "";
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
        if (stdout.trimEnd().endsWith("}")) ready.resolve(JSON.parse(stdout));
      });
      const { url } = await Promise.race([
        ready.promise,
        exited.then(() => {
          throw Error("CLI exited before opening Universal");
        }),
      ]);
      const { origin, hash } = new URL(url);
      const headers = {
        Authorization:
          "Bearer " + new URLSearchParams(hash.slice(1)).get("token"),
      };
      browser = await chromium.launch();
      const context = await browser.newContext();
      const page = await context.newPage();
      page.setDefaultTimeout(4000);
      const writes = [],
        errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => {
        if (!["GET", "HEAD"].includes(r.method())) writes.push(r.url());
      });
      await page.goto(url);
      await page
        .getByText("No registered targets", { exact: true })
        .waitFor({ state: "attached" });
      const areasButton = page.getByRole("button", {
        name: "Areas",
        exact: true,
      });
      assert.equal(
        await areasButton.count(),
        1,
        "The empty workspace must offer Areas in its navigation",
      );
      await areasButton.click();
      const endpoint = new URL("/api/areas", origin);
      const response = await fetch(endpoint, { headers });
      assert.equal(response.status, 200);
      const { areas, task, tasks, asOf } = await response.json();
      const overview = page.locator("#area-overview");
      await overview
        .getByRole("heading", { name: "Interface", exact: true })
        .waitFor();
      assert.equal(
        await overview.getByText("Shipped", { exact: true }).count(),
        1,
        "The initial Interface overview must distinguish shipped work from local verification",
      );
      const verdictButton = overview.getByRole("button", {
        name: "View integration verdict",
        exact: true,
      });
      assert.ok(
        await verdictButton.isVisible(),
        "Interface must offer the integration verdict in Verified locally",
      );
      const receipt = page.locator("#area-source-content");
      const closeResult = page.getByRole("button", {
        name: "Close result",
        exact: true,
      });
      for (const name of ["Interface", "Delivery"]) {
        await page.getByRole("button", { name, exact: true }).click();
        const area = areas.find((entry) => entry.name === name);
        assert.deepEqual(
          await overview
            .locator("#area-verification-receipt button")
            .allTextContents(),
          ["View integration verdict", "View installed-package result"],
        );
        await verdictButton.click();
        await page
          .getByRole("heading", { name: "Integration verdict", exact: true })
          .waitFor();
        await receipt.waitFor();
        assert.equal(
          await receipt.textContent(),
          await readFile(join(repo, area.integrationReceipt.path), "utf8"),
        );
        await closeResult.click();
        assert.ok(
          await verdictButton.evaluate(
            (button) => button === document.activeElement,
          ),
        );
      }
      await page.getByRole("button", { name: "Interface", exact: true }).click();
      const receiptButton = overview.getByRole("button", {
        name: "View installed-package result",
        exact: true,
      });
      assert.ok(
        await receiptButton.isVisible(),
        "Interface must offer the installed recorder verification result",
      );
      await receiptButton.click();
      await receipt.waitFor();
      const receiptText = await receipt.textContent();
      assert.match(receiptText, /@daedlo\/universal-runtime/);
      assert.match(receiptText, /08df5ea/);
      assert.match(receiptText, /SHA-256/i);
      await closeResult.click();
      assert.ok(await receipt.isHidden());
      assert.ok(
        await receiptButton.evaluate((button) => button === document.activeElement),
      );
      await page.getByRole("button", { name: "Model", exact: true }).click();
      assert.ok(await receiptButton.isHidden());
      assert.ok(await verdictButton.isHidden());
      await page.getByRole("button", { name: "Interface", exact: true }).click();
      assert.match(asOf, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(
        await page.locator("#area-as-of").getAttribute("datetime"),
        asOf,
      );
      assert.equal(tasks[0].id, "universal-stop-review");
      assert.deepEqual(tasks[0], task);
      const byId = new Map(tasks.map((next) => [next.id, next]));
      const modelTask = byId.get(
        areas.find((area) => area.id === "model").nextTaskId,
      );
      assert.notEqual(modelTask.id, task.id);
      assert.equal(
        await overview
          .getByRole("heading", { name: task.title, exact: true })
          .isVisible(),
        true,
      );
      assert.deepEqual(areas.map((a) => a.name).sort(), [
        "Adapter",
        "Delivery",
        "Interface",
        "Model",
        "Session",
        "Workspace",
      ]);
      const copy = page.getByRole("button", { name: "Copy agent brief" });
      await context.grantPermissions(["clipboard-read", "clipboard-write"], {
        origin,
      });
      for (const area of areas) {
        await page
          .getByRole("button", { name: area.name, exact: true })
          .click();
        await page
          .getByRole("heading", { name: area.name, exact: true })
          .waitFor();
        assert.ok(
          area.shipped?.trim() && area.localVerified?.trim(),
          area.name,
        );
        for (const text of [
          area.shipped,
          area.localVerified,
          "Next agent task",
        ])
          await overview.getByText(text, { exact: true }).waitFor();
        const next = byId.get(area.nextTaskId);
        assert.ok(next, "Each area must select a known next task");
        assert.ok(
          next.primaryArea === area.id || next.relatedAreas.includes(area.id),
          area.name + " must hand off a task scoped to this area",
        );
        assert.equal(
          await overview
            .getByRole("heading", { name: next.title, exact: true })
            .isVisible(),
          true,
        );
        assert.equal(area.source.available, true, area.name);
        await page
          .getByRole("button", { name: area.source.path, exact: true })
          .click();
        await page.locator("#area-source-content").waitFor();
        assert.equal(
          await page.locator("#area-source-content").textContent(),
          await readFile(join(repo, area.source.path), "utf8"),
        );
        await page
          .getByRole("button", { name: "Prepare agent handoff" })
          .click();
        await page
          .locator("#area-handoff")
          .getByRole("heading", { name: next.title, exact: true })
          .waitFor();
        await copy.click();
        assert.equal(
          await page.evaluate(() => navigator.clipboard.readText()),
          next.brief,
        );
        await page
          .getByRole("button", { name: "Back to " + area.name, exact: true })
          .click();
        await overview
          .getByRole("heading", { name: area.name, exact: true })
          .waitFor();
      }
      await page
        .getByRole("button", { name: "Interface", exact: true })
        .click();
      await page.getByRole("button", { name: "Prepare agent handoff" }).click();
      assert.match(task.brief, /206ba28/);
      assert.match(task.brief, /08df5ea/);
      assert.match(task.brief, /3\.4/);
      assert.match(task.brief, /409/);
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => {
          throw new DOMException(
            "Clipboard permission denied",
            "NotAllowedError",
          );
        };
      });
      await copy.click();
      const manual = page.locator("#area-brief-text");
      await manual.waitFor();
      assert.equal(await manual.inputValue(), task.brief);
      await page.getByRole("button", { name: "Model", exact: true }).click();
      await page.getByRole("button", { name: "Prepare agent handoff" }).click();
      await copy.click();
      await manual.waitFor();
      assert.equal(await manual.inputValue(), modelTask.brief);
      await page.getByRole("button", { name: "History", exact: true }).click();
      await page.getByRole("heading", { name: "Recorded runs" }).waitFor();
      await page
        .getByRole("button", { name: "Evidence & knowledge", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Evidence & knowledge", exact: true })
        .waitFor();
      await page.goto(new URL("/?view=areas", origin).href);
      await page
        .getByRole("button", { name: "Interface", exact: true })
        .waitFor();
      await page.reload();
      await page
        .getByRole("button", { name: "Interface", exact: true })
        .waitFor();
      const knowledge = page.getByRole("button", {
        name: "Evidence & knowledge",
        exact: true,
      });
      const history = page.getByRole("button", {
        name: "History",
        exact: true,
      });
      const title = page.getByLabel("Title", { exact: true });
      await knowledge.click();
      await title.fill("Unsubmitted Stop observation");
      await areasButton.click();
      await page.goBack();
      await title.waitFor();
      const restoredDraft = await title.inputValue();
      await areasButton.click();
      await knowledge.click();
      await history.click();
      await page.goBack();
      await page.locator("#areas-view").waitFor();
      await page.goForward();
      assert.deepEqual(
        {
          restoredDraft,
          restoredView: await page
            .locator('.workspace-tabs button[aria-pressed="true"]')
            .innerText(),
        },
        {
          restoredDraft: "Unsubmitted Stop observation",
          restoredView: "History",
        },
        "View-only Back preserves the unfinished note and Forward restores the last selected view",
      );
      assert.deepEqual(errors, []);
      assert.deepEqual(writes, []);
    } finally {
      await browser?.close();
      if (child && child.exitCode === null && child.signalCode === null)
        child.kill("SIGTERM");
      if (exited) await exited;
      await rm(dir, { recursive: true, force: true });
    }
  },
);
