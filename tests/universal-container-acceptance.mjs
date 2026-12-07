// Host-side checks against an already running isolated R6 container candidate.
// Docker/image/volume lifecycle remains with the owning acceptance orchestrator.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const [urlFile, baselineFile, outputArg, label = "container"] =
  process.argv.slice(2);
assert.ok(
  urlFile && baselineFile && outputArg,
  "Usage: node tests/universal-container-acceptance.mjs URL_FILE BASELINE_JSON NEW_OUTPUT [LABEL]",
);
assert.match(label, /^[a-z0-9-]+$/);
const raw = (await fs.readFile(urlFile, "utf8")).trim(),
  url = new URL(raw.startsWith("{") ? JSON.parse(raw).url : raw),
  baseline = JSON.parse(await fs.readFile(baselineFile)),
  output = resolve(outputArg),
  token = new URLSearchParams(url.hash.slice(1)).get("token"),
  { chromium } = createRequire(
    new URL("../packages/runtime/src/index.mjs", import.meta.url),
  )("playwright"),
  hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
assert.equal(url.protocol, "http:");
assert.equal(
  url.hostname,
  "127.0.0.1",
  "Container UI must be published on host loopback",
);
assert.match(token, /^[a-f0-9]{64}$/);
await fs.mkdir(output, { recursive: false });

function request(
  path,
  { method = "GET", headers = {}, body, authenticated = true } = {},
) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      new URL(path, url.origin),
      {
        method,
        headers: {
          ...(authenticated ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        timeout: 10000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            bytes: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.once("error", reject);
    req.once("timeout", () => req.destroy(Error("Bounded request timed out")));
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

assert.equal(
  (await request("/api/targets", { authenticated: false })).status,
  401,
);
for (const headers of [
  { Host: "untrusted.invalid" },
  { Host: "localhost:" + url.port },
  { Origin: "https://untrusted.invalid" },
  { "Sec-Fetch-Site": "cross-site" },
]) {
  const response = await request("/api/targets", { headers });
  assert.equal(response.status, 403, `Reject ${Object.keys(headers).join()}`);
  assert.equal(JSON.parse(response.bytes).error.code, "origin_required");
}
assert.equal(
  (
    await request("/api/targets/target-a/index", {
      method: "POST",
      body: { revision: 1 },
    })
  ).status,
  403,
  "Writes require the exact explicit Origin",
);
const targets = await request("/api/targets");
assert.equal(targets.status, 200);
assert.deepEqual(
  JSON.parse(targets.bytes)
    .targets.map((t) => t.id)
    .sort(),
  ["target-a", "target-b"],
);
const launch = await request("/api/targets/target-a/launch", {
  method: "POST",
  body: { revision: 1 },
  headers: { Origin: url.origin },
});
assert.equal(launch.status, 409);
assert.equal(
  JSON.parse(launch.bytes).error.code,
  "container_runner_required",
  "Container history must not silently start a native viewer",
);

const browser = await chromium.launch({ headless: true }),
  errors = [],
  page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
try {
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url.href);
  await page
    .getByRole("button", {
      name: "Use container integration runner",
      exact: true,
    })
    .waitFor();
  assert.equal(await page.locator("#launch").isDisabled(), true);
  for (const [index, f] of baseline.targets.entries()) {
    const targetId = f.target.id;
    await page.selectOption("#target-select", targetId);
    await page.waitForFunction(
      (id) =>
        document.querySelector("#target-select")?.value === id &&
        document.querySelector("#history-list")?.dataset.targetId === id &&
        document.querySelector("#history-list")?.getAttribute("aria-busy") ===
          "false",
      targetId,
    );
    await page
      .getByRole("button", { name: f.history.runId, exact: true })
      .click();
    await page.waitForFunction(() =>
      /Complete journal/i.test(
        document.querySelector("#run-detail")?.textContent ?? "",
      ),
    );
    const run = await request(
      `/api/targets/${targetId}/runs/${f.history.runId}`,
    );
    assert.equal(run.status, 200);
    await page
      .getByRole("button", { name: "Review evidence & findings", exact: true })
      .click();
    await page.waitForFunction(() =>
      document
        .querySelector("#knowledge-summary")
        ?.textContent.includes("Current reviewed guidance"),
    );
    const card = page
      .locator(`#knowledge-records [data-record-id="${f.knowledge.id}"]`)
      .first();
    await card.getByText("Revision history", { exact: true }).click();
    await card
      .getByRole("button", { name: "Inspect revision 1", exact: true })
      .click();
    await card
      .getByText("Independent synthetic save readback passed.", { exact: true })
      .waitFor();
    assert.match(await card.innerText(), /Superseded/);
    await page
      .locator(`[data-evidence-id="${f.evidenceId}"]`)
      .getByRole("button", { name: "Preview", exact: true })
      .click();
    await page.locator("#evidence-preview img").waitFor();
    const image = await request(
      `/api/targets/${targetId}/evidence/${f.evidenceId}/content`,
    );
    assert.equal(image.status, 200);
    assert.equal(hash(image.bytes), f.evidenceSha256);
    assert.equal(
      image.headers["content-security-policy"],
      "default-src 'none'; sandbox",
    );
    if (index === 0) {
      await page.screenshot({
        path: join(output, `${label}-desktop.png`),
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: join(output, `${label}-narrow.png`),
        fullPage: true,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.setViewportSize({ width: 1440, height: 1080 });
    }
    await page.getByRole("button", { name: "History", exact: true }).click();
    const otherId = targetId === "target-a" ? "target-b" : "target-a";
    // Journal lookup currently surfaces an absent target-local file as the
    // server's sanitized operation_failed response. Archive/knowledge/evidence
    // have dedicated not-found contracts. Match each exact existing contract.
    for (const [path, status, code, message] of [
      [
        `/api/targets/${otherId}/runs/${f.history.runId}`,
        409,
        "operation_failed",
        "The operation did not complete. Inspect the local state before continuing.",
      ],
      [
        `/api/targets/${otherId}/imports/${f.legacy.runId}`,
        404,
        "archive_not_found",
        "The imported report does not exist in this target.",
      ],
      [
        `/api/targets/${otherId}/records/${f.knowledge.id}`,
        404,
        "knowledge_not_found",
        "The record does not exist in this target.",
      ],
      [
        `/api/targets/${otherId}/evidence/${f.evidenceId}/content`,
        404,
        "evidence_not_found",
        "The evidence does not exist in this target.",
      ],
    ]) {
      const refused = await request(path);
      assert.equal(refused.status, status, `Cross-target ${code}`);
      assert.deepEqual(
        JSON.parse(refused.bytes),
        { ok: false, error: { code, message } },
        "Cross-target refusal must contain only the exact sanitized error, with no history, knowledge or evidence payload",
      );
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
const result = {
  status: "PASS",
  label,
  checks: [
    "host loopback URL",
    "authentication",
    "exact Host and Origin",
    "cross-site refusal",
    "managed launch refusal",
    "two-target visible compressed history",
    "accepted and superseded knowledge",
    "exact image evidence",
    "cross-target refusal",
    "desktop and narrow layout",
    "owned host browser cleanup",
  ],
};
await fs.writeFile(
  join(output, "result.json"),
  JSON.stringify(result, null, 2) + "\n",
  { flag: "wx" },
);
process.stdout.write(JSON.stringify(result) + "\n");
