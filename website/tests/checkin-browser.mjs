import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createPreviewServer } from "../scripts/serve.mjs";
import {
  parseOptions,
  DEFAULT_WEBSITE_ROOT,
} from "../scripts/stage-release.mjs";

const args = parseOptions(process.argv.slice(2), ["--website-root"]);
const site = resolve(
  args["--website-root"] ??
    process.env.DAEDLO_WEBSITE_ROOT ??
    DEFAULT_WEBSITE_ROOT,
);
const out = resolve("artifacts", "checkin-website", String(Date.now()));
await mkdir(out, { recursive: true });
const policy = (await readFile(join(site, "public/_headers"), "utf8")).match(
  /Content-Security-Policy: (.+)/,
)[1];
const server = createPreviewServer({ publicRoot: join(site, "public") });
const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  for (const width of [1366, 390, 320]) {
    const mobile = width < 600;
    const context = await browser.newContext({
      hasTouch: mobile,
      isMobile: mobile,
      viewport: { width, height: 844 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.route("**/*", async (route) => {
      const req = route.request();
      if (
        new URL(req.url()).origin !== origin ||
        ["xhr", "fetch", "ping"].includes(req.resourceType()) ||
        req.method() !== "GET"
      ) {
        errors.push(req.resourceType());
        return route.abort();
      }
      if (!req.isNavigationRequest()) return route.continue();
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), "content-security-policy": policy },
      });
    });
    await page.goto(origin + "/#record");
    const record = page.locator("#record");
    const capture = record.locator(
      'a[href="/checkin-today.png"] img[src="/checkin-today.png"]',
    );
    assert.ok(
      await capture.isVisible(),
      "The homepage must feature the illustrated Today capture",
    );
    await capture.evaluate((img) => img.decode());
    assert.match(await record.innerText(), /2 identical requests/i);
    assert.ok(
      await record.locator('a[href="/checkin-evidence.json"]').isVisible(),
    );
    assert.ok(await record.evaluate((el) => el.scrollWidth <= el.clientWidth));
    const link = record.locator('a[href="/checkin.html"]');
    assert.ok(
      await link.isVisible(),
      "A homepage visitor can open the Roots retry recording",
    );
    await record.screenshot({ path: join(out, width + "-homepage.png") });
    if (mobile) await link.tap();
    else await link.press("Enter");
    const demo = page.getByRole("region", {
      name: /two attempts.*one check-in/i,
    });
    await demo.waitFor();
    assert.match(await demo.innerText(), /synthetic/i);
    assert.equal(
      await demo
        .locator('a[href="https://platform-dev.givtaj.workers.dev/"]')
        .count(),
      1,
    );
    if (width !== 320) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(out, width + "-first.png") });
    }
    const activate = async (name) => {
      const btn = demo.getByRole("button", { name, exact: true });
      if (mobile) await btn.tap();
      else {
        await btn.focus();
        await page.keyboard.press("Space");
      }
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
        "viewport width preserved",
      );
    };
    const ticket = demo.getByRole("status");
    const verify = async (patterns) => {
      const text = (await ticket.innerText()).replace(/\s+/g, " ");
      for (const pattern of patterns) assert.match(text, pattern);
    };
    await activate("Save");
    await verify([/Save requests\s*0/i, /Draft/i]);
    await activate("Save check-in");
    await verify([/Save requests\s*1/i, /Unconfirmed/i, /Not checked/i]);
    assert.match(await demo.innerText(), /Took the long way home\./);
    await demo.screenshot({ path: join(out, width + "-uncertain.png") });
    await activate("Retry same save");
    await verify([/Save requests\s*2/i, /Saved/i]);
    await activate("Reload and read");
    await verify([
      /Save requests\s*2/i,
      /Same check-in/i,
      /Writes on reload\s*0/i,
      /Active records\s*1/i,
      /Daedlo outcome\s*Success/i,
      /verified/i,
    ]);
    await activate("Missing note");
    await verify([
      /Note missing/i,
      /injected/i,
      /failed/i,
      /Daedlo outcome\s*Unknown/i,
    ]);
    await demo.screenshot({ path: join(out, width + "-missing.png") });
    await activate("Matching read");
    await verify([/verified/i, /Same check-in/i]);
    await activate("Replay");
    await verify([/Save requests\s*0/i, /Draft/i]);
    const proof = page.locator("#evidence");
    await proof.scrollIntoViewIfNeeded();
    assert.equal(await proof.locator("img").count(), 3);
    await proof
      .locator("img")
      .evaluateAll((els) => Promise.all(els.map((el) => el.decode())));
    await proof.screenshot({ path: join(out, width + "-proof.png") });
    await page.goto(origin + "/demo.html");
    assert.ok(
      await page
        .locator('#roots-recording a[href="/demo-roots-evidence.json"]')
        .isVisible(),
    );
    assert.ok(
      await page.locator('.run-index a[href="/checkin.html"]').isVisible(),
    );
    assert.deepEqual(errors, []);
    await context.close();
  }
  const fallback = await browser.newContext({ javaScriptEnabled: false });
  const basic = await fallback.newPage();
  await basic.goto(origin + "/#record");
  assert.ok(
    await basic.locator('#record a[href="/checkin-evidence.json"]').isVisible(),
  );
  await basic.locator('#record a[href="/checkin.html"]').press("Enter");
  await basic.waitForURL("**/checkin.html");
  assert.equal(await basic.getByRole("button").count(), 0);
  const fallbackLink = basic.locator('noscript a[href="#evidence"]');
  assert.equal(await fallbackLink.count(), 1);
  assert.ok(await fallbackLink.isVisible());
  assert.equal(
    await fallbackLink.innerText(),
    "Inspect the captures and result",
  );
  assert.ok(
    await basic.locator("a[href='/checkin-evidence.json']").isVisible(),
  );
  await fallback.close();
  console.log("Roots story browser acceptance passed", out);
} finally {
  server.close();
  await browser.close();
}
