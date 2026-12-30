import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";

const root = resolve(
  process.env.DAEDLO_WEBSITE_ROOT ?? join(import.meta.dirname, ".."),
  "public",
);
test("The Roots check-in replay has its own synthetic evidence and an injected comparison", async () => {
  const archive = await readFile(join(root, "demo.html"), "utf8");
  assert.ok(
    archive.includes('href="/checkin.html"'),
    "Link the interactive story separately from the script-free archive",
  );
  const html = await readFile(join(root, "checkin.html"), "utf8");
  assert.ok(
    html.includes('href="/checkin-evidence.json"'),
    "Link the new, separately identified evidence receipt",
  );
  const raw = await readFile(join(root, "checkin-evidence.json"), "utf8");
  assert.doesNotMatch(
    raw,
    /request_id|profile_id|email|session|cookie|secret|token|password|\.invalid|\/Users\/|localhost|127\.0\.0\.1|[A-Za-z0-9._%+-]+@/i,
  );
  const data = JSON.parse(raw);
  assert.equal(data.synthetic, true);
  assert.match(data.recordedOn, /^\d{4}-\d\d-\d\d$/);
  assert.ok(html.includes('datetime="' + data.recordedOn + '"'));
  const day = new Date(data.recordedOn);
  const label = day.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
  const recorded = label + " " + day.getUTCFullYear();
  const text = (markup) => markup.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  assert.ok(text(html).includes("Recorded " + recorded));
  assert.ok(text(archive).includes(recorded + " Roots check-in"));
  assert.ok(
    text(html).includes(data.runtime.version.split("-")[1] + " source runtime"),
  );
  assert.match(data.application.sourceBase, /^[a-f0-9]{40}$/);
  assert.match(data.runtime.source, /^[a-f0-9]{40}$/);
  assert.match(data.application.assetsSha256, /^[a-f0-9]{64}$/);
  assert.match(data.application.workerSha256, /^[a-f0-9]{64}$/);
  assert.match(data.runtime.modelSha256, /^[a-f0-9]{64}$/);
  assert.match(data.runtime.recorderSha256, /^[a-f0-9]{64}$/);
  for (const [key, attempts] of [
    ["normal", 1],
    ["lostReply", 2],
    ["missingNote", 2],
  ]) {
    const run = data.runs[key];
    assert.equal(run.saveRequests, attempts);
    assert.equal(run.writesOnReload, 0);
    assert.equal(run.activeRecords, 1);
    assert.equal(run.originalIntentMatched, true);
    assert.equal(run.injectedMissingNote, key === "missingNote");
    assert.equal(
      run.afterReload,
      key === "missingNote" ? "unknown" : "success",
    );
    assert.equal(
      run.saveOutcome,
      attempts === 2 ? "recoverable_error" : "success",
    );
    if (attempts === 1) assert.equal(run.initialEffect, "saved");
    if (attempts === 2) {
      assert.equal(run.initialEffect, "uncertain");
      assert.equal(run.retryOutcome, "success");
      assert.equal(run.sameRequest, true);
    }
  }
  const home = await readFile(join(root, "index.html"), "utf8");
  const record = home.match(
    /<section\b[^>]*id="record"[^>]*>([\s\S]*?)<\/section>/,
  )?.[1];
  assert.ok(
    record?.includes('src="/checkin-today.png"'),
    "Show the full Roots Today capture on the homepage",
  );
  assert.ok(record.includes('datetime="' + data.recordedOn + '"'));
  const summary = text(record);
  assert.ok(summary.includes("recorded " + recorded));
  assert.ok(summary.includes("Evidence checked " + label));
  const run = data.runs.lostReply;
  assert.ok(summary.includes(run.saveRequests + " identical requests"));
  assert.ok(summary.includes(run.activeRecords + " check-in"));
  assert.ok(summary.includes(run.writesOnReload + " writes on reload"));
  for (const step of ["today", "draft", "uncertain", "saved"]) {
    const image = "checkin-" + step + ".png";
    const bytes = await readFile(join(root, image));
    assert.ok(
      (step === "today" ? record : html).includes('href="/' + image + '"'),
    );
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      data.captures[step],
    );
  }
});
