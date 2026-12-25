import assert from "node:assert/strict";

const commands = [
  "npm ci",
  "npx playwright install --no-remove chromium",
  "npm run sample:save",
].join("\n");

// The homepage's sample commands: readable without JavaScript, copied exactly
// with it, and selected for a manual copy when the clipboard is refused.
export async function checkHomepageCopy(browser, base) {
  const url = new URL("/#run", base).href;
  const plain = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await plain.newPage();
    assert.equal((await page.goto(url)).status(), 200);
    assert.equal(
      await page.locator("#run pre[data-copy] code").textContent(),
      commands,
    );
    assert.equal(await page.getByRole("button", { name: "Copy" }).count(), 0);
  } finally {
    await plain.close();
  }

  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"],
  });
  try {
    const page = await context.newPage();
    // Opening /#run can clear focus as Chromium finishes the jump to the
    // fragment, so open the page and scroll to the block instead.
    await page.goto(new URL("/", base).href);
    const block = page.locator("#run .command");
    await block.scrollIntoViewIfNeeded();
    const button = block.getByRole("button", { name: "Copy", exact: true });
    assert.equal(
      await page.getByRole("button", { name: "Copy", exact: true }).count(),
      1,
      "The homepage has one command block with one Copy button.",
    );
    await button.focus();
    await button.press("Enter");
    await block
      .getByRole("status")
      .getByText("Copied.", { exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      commands,
    );

    // Browsers and embedding policies can deny the async Clipboard API.
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, "writeText", {
        value: async () => {
          throw new DOMException("Access denied", "NotAllowedError");
        },
      });
    });
    await button.press("Space");
    await block
      .getByRole("status")
      .getByText(/Ctrl\+C|Command\+C/)
      .waitFor();
    assert.equal(
      await page.evaluate(() => getSelection().toString()),
      commands,
    );
    await page.keyboard.press("ControlOrMeta+c");
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      commands,
    );
  } finally {
    await context.close();
  }
}
