// Page evidence in real Chromium: visible text only, never typed values, and a
// screenshot that hides form fields.
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import {
  capturePageEvidence,
  describePage,
  PAGE_TEXT_LIMIT,
} from "../src/page-evidence.mjs";

const page = `<!doctype html><html><head><meta charset="utf-8"><title>Fixture</title></head><body>
<h1>Lots of people are trying the demo.</h1>
<p>Wait 5 seconds, then try again.</p>
<p hidden>hidden-paragraph</p>
<p style="visibility:hidden">invisible-paragraph</p>
<p style="opacity:0">transparent-paragraph</p>
<label for="name">Name</label><input id="name" value="typed-input-value">
<input type="password" value="typed-password-value">
<textarea>typed-textarea-value</textarea>
<select><option>chosen-option-value</option></select>
<div contenteditable="true">typed-editable-value</div>
<script>document.write("<p>Drawn by script</p>")</script>
<style>.x{content:"style-text"}</style>
</body></html>`;

let browser;
test.before(async () => {
  browser = await chromium.launch();
});
test.after(async () => {
  await browser?.close();
});

async function open(t, html) {
  const context = await browser.newContext({
    viewport: { width: 800, height: 600 },
  });
  t.after(() => context.close());
  const tab = await context.newPage();
  await tab.setContent(html);
  return tab;
}

test("visible text is kept and typed, hidden or script text is not", async (t) => {
  const tab = await open(t, page);
  await tab.locator("#name").fill("typed-after-load");
  const evidence = await capturePageEvidence(tab);
  assert.match(evidence.text, /^Lots of people are trying the demo\./);
  assert.match(evidence.text, /Wait 5 seconds, then try again\./);
  assert.match(evidence.text, /Name/);
  assert.match(evidence.text, /Drawn by script/);
  for (const absent of [
    "typed",
    "hidden-paragraph",
    "invisible-paragraph",
    "transparent-paragraph",
    "chosen-option-value",
    "style-text",
    "document.write",
  ])
    assert.doesNotMatch(evidence.text, new RegExp(absent), absent);
  assert.equal(evidence.truncated, false);
  const jpeg = Buffer.from(evidence.screenshot, "base64");
  assert.deepEqual([...jpeg.subarray(0, 2)], [0xff, 0xd8], "A JPEG image");
  assert.ok(jpeg.length < 512 * 1024);
  assert.match(
    await describePage(tab),
    /^The page showed: "Lots of people are trying the demo\./,
  );
});

test("long pages are cut at the limit and say so", async (t) => {
  const tab = await open(
    t,
    `<body>${Array.from({ length: 200 }, (_, i) => `<p>Line ${i} of a long page</p>`).join("")}</body>`,
  );
  const evidence = await capturePageEvidence(tab, { screenshot: false });
  assert.equal([...evidence.text].length, PAGE_TEXT_LIMIT);
  assert.equal(evidence.truncated, true);
  assert.equal(evidence.screenshot, undefined);
  assert.match(await describePage(tab), /…"$/);
});

test("an empty or closed page is described plainly", async (t) => {
  const tab = await open(t, "<body><div id=app></div></body>");
  assert.equal(await describePage(tab), "The page showed no text.");
  await tab.close();
  assert.equal(await capturePageEvidence(tab), null);
  assert.equal(await describePage(tab), "The page could not be read.");
});
