// Opt-in source acceptance. Requires the reviewed isolated Roots test checkout.
// The fixture owns the entire Worker, D1 database and browser lifetime.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve, isAbsolute, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { createDriverSession } from "../../../packages/runtime/src/index.mjs";
import { createCheckinAdapter } from "./adapter.mjs";

const { ROOTS_SOURCE: root, ROOTS_PREVIEW_ASSETS: assetsDir } = process.env;
assert.ok(
  root && isAbsolute(root) && assetsDir && isAbsolute(assetsDir),
  "Point ROOTS_SOURCE and ROOTS_PREVIEW_ASSETS at an isolated checkout and its full-mode build",
);
assert.ok(!relative(root, assetsDir).startsWith(".."));
assert.ok(!process.env.D1_AUTH_WORKER_ENTRY, "Use the checkout's own Worker");
const here = import.meta.dirname;
const enginePath = join(here, "target/debug/roots-checkin");
const { fixture } = await import(
  pathToFileURL(join(root, "QA/d1-auth-fixture.mjs"))
);
const digest = async (path) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
const tree = async (dir, files) => {
  const hash = createHash("sha256");
  for (const name of files.sort())
    hash.update(name + "\0" + (await digest(join(dir, name))) + "\n");
  return hash.digest("hex");
};
const filesUnder = async (dir, subdir) => {
  const files = await readdir(join(dir, subdir), {
    recursive: true,
    withFileTypes: true,
  });
  return files
    .filter((file) => file.isFile())
    .map((file) => relative(dir, join(file.parentPath, file.name)));
};
const revision = (cwd) =>
  execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }).trim();
const out = resolve(here, "../../../artifacts/checkin", String(Date.now()));
await mkdir(out, { recursive: true });
console.log("Private evidence", out);
const timezone = "Europe/Madrid";
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(
  new Date(),
);
assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
const note = "Took the long way home.";
const seed = 42;
const captures = {},
  runs = {};
const publicEvidence = {
  synthetic: true,
  recordedOn: today,
  timezone,
  seed,
  runtime: {
    source: revision(here),
    node: process.version,
    version: JSON.parse(
      await readFile(resolve(here, "../../../packages/runtime/package.json")),
    ).version,
    modelSha256: await digest(enginePath),
    recorderSha256: await tree(here, [
      "record.mjs",
      "adapter.mjs",
      "src/main.rs",
      "Cargo.lock",
      "Cargo.toml",
    ]),
  },
  application: {
    sourceBase: revision(root),
    build: "local full-mode candidate",
    workerSha256: await tree(root, [
      "apps/worker/worker.mjs",
      "apps/worker/pkg/roots_worker.js",
      "apps/worker/pkg/roots_worker_bg.wasm",
      ...(await filesUnder(root, "apps/worker/pkg/snippets")),
    ]),
    assetsSha256: await tree(assetsDir, [
      "index.html",
      ...(await filesUnder(assetsDir, "assets")),
    ]),
  },
  runs,
  captures,
};
const f = await fixture(out, { assetsDir });
async function record(key) {
  const drop = key !== "normal",
    injectedMissingNote = key === "missingNote";
  const context = await f.browser.newContext({
    baseURL: f.origin,
    viewport: { width: 1366, height: 860 },
    timezoneId: timezone,
    serviceWorkers: "block",
  });
  let blocked = 0;
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === f.origin)
      return route.continue();
    blocked++;
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const writes = [];
  let session;
  try {
    // Synthetic constant configured by this disposable bridge, never a deployment credential.
    const source = await readFile(
      join(root, "tools/testkit/src/sandbox/d1.rs"),
      "utf8",
    );
    const fixtureKey = source.match(
      /pub const SIMULATION_KEY: &str = "(roots-testkit-[a-z0-9-]+)"/,
    )?.[1];
    assert.ok(fixtureKey);
    const created = await context.request.post("/api/simulations", {
      maxRedirects: 0,
      headers: { "X-Roots-CSRF": "1", Authorization: "Bearer " + fixtureKey },
      data: { scenario: "demo", seed, timezone, include_today: false },
    });
    assert.equal(created.status(), 201);
    const setup = await created.json();
    assert.equal(setup.seed, seed);
    assert.equal(setup.timezone, timezone);
    assert.equal(setup.include_today, false);
    await context.addCookies([
      {
        name: setup.session.cookie_name,
        value: setup.session.token,
        url: f.origin,
        httpOnly: true,
      },
    ]);
    await page.goto("/");
    await page.locator('[data-checkin-state="Empty"]').waitFor();
    const panel = page.locator("[data-checkin-state]");
    assert.equal(await panel.getAttribute("data-checkin-day"), today);
    const owner = await panel.getAttribute("data-checkin-profile");
    assert.match(owner, /^[1-9]\d*$/);
    const count = () =>
      f.count(
        "SELECT count(*) AS value FROM daily_checkins WHERE deleted=0 AND customer_id=" +
          owner +
          " AND date='" +
          today +
          "'",
      );
    assert.equal(await count(), 0);
    const form = page.getByRole("form", { name: "Daily check-in" });
    await form.getByRole("radio", { name: "Good", exact: true }).check();
    await form.locator("#checkin-note").fill(note);
    await page.locator('[data-checkin-state="Editing::Draft"]').waitFor();
    const shot = async (name) => {
      if (key !== "lostReply") return;
      const dest = join(out, "checkin-" + name + ".png");
      await panel.screenshot({ path: dest, animations: "disabled" });
      captures[name] = await digest(dest);
    };
    await shot("draft");
    page.on("request", (r) => {
      if (!["GET", "OPTIONS", "HEAD"].includes(r.method())) writes.push(r);
    });
    const adapter = createCheckinAdapter({
      page,
      owner,
      today,
      note,
      drop,
      injectedMissingNote,
      count,
    });
    session = await createDriverSession({
      page,
      context,
      adapter,
      enginePath,
      identity: publicEvidence.runtime,
    });
    session.setSpeed("fast");
    const perform = async (id, expected) => {
      const snapshot = await session.snapshot();
      const result = await session.execute(id, {}, snapshot.revision);
      assert.equal(result.execution, "completed", result.error_code);
      assert.equal(result.outcome.kind, expected, id + " verdict");
      const report = session.report({ runId: result.runId });
      assert.ok(report, "Canonical completed report");
      assert.equal(report.lastResult.execution, "completed");
      assert.equal(report.lastResult.outcome.kind, expected);
      assert.equal(report.lastResult.effect.status, result.effect.status);
      await writeFile(
        join(out, key + "-" + id + ".json"),
        JSON.stringify(report, null, 2),
      );
      return report.lastResult;
    };
    const save = await perform("save", drop ? "recoverable_error" : "success");
    assert.equal(save.effect.status, drop ? "uncertain" : "saved");
    assert.equal(writes.length, 1);
    let retry;
    if (drop) {
      assert.equal(await page.locator("#checkin-note").inputValue(), note);
      assert.equal(await page.locator("#checkin-note").isDisabled(), true);
      const other = (await session.snapshot()).commands
        .filter((c) => c.enabled)
        .map((c) => c.id);
      assert.deepEqual(other, ["retry"]);
      if (key === "lostReply") {
        await page.locator(".recent-days button[data-date]").nth(20).waitFor();
        await page.evaluate(() => document.fonts.ready);
        // Keep the masthead and both Today columns. Stop before the account footer.
        const clip = await page.evaluate(() => {
          const bottom = (selector) =>
            document.querySelector(selector).getBoundingClientRect().bottom +
            scrollY;
          const height = Math.floor(bottom(".daily-spread"));
          const footer =
            document.querySelector(".account-controls").getBoundingClientRect()
              .top + scrollY;
          if (height > footer || height <= 0) return null;
          return { x: 0, y: 0, width: innerWidth, height };
        });
        assert.ok(clip, "The account footer must be outside the recording");
        for (const selector of [".mast", ".daily-spread"]) {
          assert.ok(
            !(await page.locator(selector).innerText()).includes("@"),
            "Account details must stay private",
          );
        }
        const dest = join(out, "checkin-today.png");
        await page.screenshot({
          path: dest,
          animations: "disabled",
          fullPage: true,
          clip,
        });
        captures.today = await digest(dest);
      }
      await shot("uncertain");
      retry = await perform("retry", "success");
      assert.equal(retry.effect.status, "saved");
      assert.equal(
        writes[1].postData() === writes[0].postData(),
        true,
        "Retry must preserve identity and body",
      );
    }
    assert.equal(writes.length, drop ? 2 : 1);
    const saveRequests = writes.length;
    const before = await panel.getAttribute("data-checkin-id");
    assert.match(before, /^[1-9]\d*$/);
    const read = await perform(
      "reload",
      injectedMissingNote ? "unknown" : "success",
    );
    assert.equal(read.effect.status, "not_attempted");
    assert.equal(await panel.getAttribute("data-checkin-id"), before);
    assert.ok(await panel.getByText("Good", { exact: true }).isVisible());
    assert.equal(await page.locator(".checkin-note").innerText(), note);
    const activeRecords = await count();
    assert.equal(activeRecords, 1);
    const writesOnReload = writes.length - saveRequests;
    assert.equal(writesOnReload, 0);
    await shot("saved");
    assert.equal(blocked, 0, "The candidate must use the isolated origin only");
    runs[key] = {
      saveRequests,
      writesOnReload,
      activeRecords,
      originalIntentMatched: true,
      injectedMissingNote,
      afterReload: read.outcome.kind,
      saveOutcome: save.outcome.kind,
      initialEffect: save.effect.status,
      ...(drop ? { retryOutcome: retry.outcome.kind, sameRequest: true } : {}),
    };
  } finally {
    try {
      await session?.close();
    } finally {
      await context.close();
    }
  }
}
try {
  assert.match(f.origin, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
  publicEvidence.runtime.chromium = f.browser.version();
  for (const key of ["normal", "lostReply", "missingNote"]) await record(key);
} finally {
  await f.cleanup();
}
await writeFile(
  join(out, "checkin-evidence.json"),
  JSON.stringify(publicEvidence, null, 2) + "\n",
);
console.log(JSON.stringify(runs));
