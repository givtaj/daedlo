import assert from "node:assert/strict";

export async function checkDocsCopy(
  browser,
  base,
  {
    path = "/docs/universal",
    body = ".universal-body",
    expected = "daedlo-universal serve ",
  } = {},
) {
  const url = new URL(path, base).href;
  const plain = await browser.newContext({ javaScriptEnabled: false });
  let commands;
  try {
    const page = await plain.newPage();
    assert.equal((await page.goto(url)).status(), 200);
    commands = await page.locator(body + " pre code").allTextContents();
    assert.ok(commands.some((text) => text.includes(expected)));
    assert.ok(commands.some((text) => text.includes("\n")));
    assert.equal(await page.getByRole("button", { name: "Copy" }).count(), 0);
  } finally {
    await plain.close();
  }

  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"],
  });
  try {
    const page = await context.newPage();
    await page.goto(url);
    const buttons = page.getByRole("button", { name: "Copy", exact: true });
    assert.equal(
      await buttons.count(),
      commands.length,
      "Each rendered command block must have one accessible Copy button",
    );

    const examples = page.locator(".command-example");
    for (const [index, command] of commands.entries()) {
      const example = examples.nth(index);
      const button = example.getByRole("button", { name: "Copy", exact: true });
      assert.equal(await button.count(), 1);
      await button.focus();
      await button.press("Enter");
      await example
        .getByRole("status")
        .getByText("Copied.", { exact: true })
        .waitFor();
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        command,
      );
    }

    // Browsers and embedding policies can deny the async Clipboard API.
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, "writeText", {
        value: async () => {
          throw new DOMException("Access denied", "NotAllowedError");
        },
      });
    });
    const first = examples.first();
    await first
      .getByRole("button", { name: "Copy", exact: true })
      .press("Space");
    await first
      .getByRole("status")
      .getByText(/Ctrl\+C|Command\+C/)
      .waitFor();
    assert.equal(
      await page.evaluate(() => getSelection().toString()),
      commands[0],
    );
    assert.ok(
      await first
        .locator("pre")
        .evaluate((pre) => pre.contains(document.activeElement)),
    );
    await page.keyboard.press("ControlOrMeta+c");
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      commands[0],
    );
  } finally {
    await context.close();
  }
}
