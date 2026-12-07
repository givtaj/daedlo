// Use a host Chromium with this public synthetic target. Never emit the private service URL.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
const { D1_PRIVATE_URL, D1_RUN_ID, D1_SCREENSHOT } = process.env;
const url = new URL(D1_PRIVATE_URL);
assert.equal(url.hostname, "127.0.0.1");
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.name));
  await page.goto(url.href);
  await page.selectOption("#target-select", "d1-notebook");
  await page.waitForFunction(() => {
    const list = document.querySelector("#history-list");
    return list?.dataset.targetId === "d1-notebook" && list.getAttribute("aria-busy") === "false";
  });
  await page.getByRole("button", { name: D1_RUN_ID, exact: true }).click();
  const detail = page.locator("#run-detail");
  await detail.getByText("Complete journal", { exact: true }).waitFor();
  await detail.getByText(D1_RUN_ID, { exact: true }).waitFor();
  assert.equal(await detail.getAttribute("data-run-id"), D1_RUN_ID);
  assert.deepEqual(errors, []);
  await detail.screenshot({ path: D1_SCREENSHOT });
  console.log(JSON.stringify({ runId: D1_RUN_ID, target: "d1-notebook", history: "Complete journal" }));
} finally { await browser.close(); }
