// Opens the viewer's address in the machine's own Chrome, as a person would, and keeps what it shows.
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
const [url, name, ...clicks] = process.argv.slice(2);
const own = await chromium.launch({ channel: "chrome" }).then((browser) => ({ browser, which: "the machine's own Chrome" }), async (error) => {
  console.log("no Chrome on this machine: " + String(error.message).split("\n")[0]);
  return { browser: await chromium.launch(), which: "the test browser that the steps installed" };
});
const page = await own.browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(url);
await page.waitForTimeout(2500);
const keep = async (path) => {
  await page.screenshot({ path: path + ".png" });
  await writeFile(path + ".txt", await page.locator("body").innerText());
};
await keep(name);
for (const [at, click] of clicks.entries()) {
  await page.getByRole("button", { name: click }).first().click({ timeout: 10000 });
  await page.waitForTimeout(900);
  await keep(`${name}-${at + 1}-just-after`);
  await page.waitForTimeout(7000);
  await keep(`${name}-${at + 1}`);
  console.log("pressed: " + click);
}
console.log(`opened ${own.which} ${own.browser.version()}, title: ${await page.title()}`);
await own.browser.close();
