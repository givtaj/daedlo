// Public visitor journeys against a local, explicitly staged website.
// External link activation is intercepted; this does not verify GitHub uptime
// or publish anything. Product/customer acceptance remains separate.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createPreviewServer } from "../scripts/serve.mjs";
import { parseOptions } from "../scripts/stage-release.mjs";
import { checkDocsCopy } from "./docs-copy-browser.mjs";
import { checkSavePress } from "./save-press-browser.mjs";
import { checkHomepageCopy } from "./homepage-copy-browser.mjs";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const sourceUrl = "https://github.com/givtaj/daedlo";

export async function checkPublicLaunchBrowser({
  websiteRoot,
  evidenceRoot = join(repository, "artifacts/website-public-launch"),
} = {}) {
  assert.ok(
    websiteRoot,
    "--website-root must name an explicitly staged website.",
  );
  const site = resolve(websiteRoot);
  await mkdir(evidenceRoot, { recursive: true });
  const evidence = await mkdtemp(join(resolve(evidenceRoot), "browser-"));
  const receipt = {
    schemaVersion: 1,
    status: "RUNNING",
    mode: "Local Chromium visitor journeys; GitHub navigation intercepted",
    evidence,
    checks: [],
    screenshots: [],
    cleanup: {},
  };
  const server = createPreviewServer({ publicRoot: join(site, "public") });
  const errors = [];
  let browser;
  let failure;
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    receipt.browserVersion = browser.version();

    for (const [label, viewport] of [
      ["desktop", { width: 1365, height: 900 }],
      ["narrow", { width: 390, height: 844 }],
    ]) {
      const context = await browser.newContext({
        viewport,
        colorScheme: "light",
        reducedMotion: "reduce",
      });
      const activated = [];
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin || url.protocol === "data:") {
          await route.continue();
        } else if (
          url.origin === "https://github.com" &&
          /^\/givtaj\/daedlo(?:\/|$)/.test(url.pathname) &&
          route.request().isNavigationRequest()
        ) {
          activated.push(url.href);
          await route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Intercepted public link</title><p>Local destination check only.</p>",
          });
        } else {
          errors.push(`Unexpected external request: ${url.origin}`);
          await route.abort();
        }
      });
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      page.on("pageerror", (error) => errors.push(error.message));
      async function open(path) {
        const response = await page.goto(origin + path, { waitUntil: "load" });
        assert.equal(response.status(), 200, `${label}: ${path} must load.`);
      }
      async function layout(name) {
        const widths = await page.evaluate(() => ({
          viewport: innerWidth,
          document: document.documentElement.scrollWidth,
          body: document.body.scrollWidth,
        }));
        assert.ok(
          widths.document <= widths.viewport + 1 &&
            widths.body <= widths.viewport + 1,
          `${label} ${name} must fit horizontally: ${JSON.stringify(widths)}`,
        );
        receipt.checks.push({
          name: `${label} ${name} fits viewport`,
          status: "PASS",
          ...widths,
        });
      }
      async function screenshot(name, fullPage = true) {
        const filename = `${label}-${name}.png`;
        await page.screenshot({ path: join(evidence, filename), fullPage });
        receipt.screenshots.push(filename);
      }
      async function activate(locator, expected) {
        const requestUrl = expected.split("#", 1)[0];
        assert.equal(
          await locator.isVisible(),
          true,
          `${label}: public navigation to ${expected} must be visible.`,
        );
        assert.match(
          (await locator.innerText()).trim(),
          /\S/,
          "Public links need text labels.",
        );
        await locator.focus();
        const response = context.waitForEvent("response", {
          predicate: (value) =>
            value.url() === requestUrl && value.request().isNavigationRequest(),
        });
        await locator.press("Enter");
        await response;
        await page.waitForURL(expected);
        assert.ok(
          activated.includes(requestUrl),
          `${label}: link must activate the intended public destination.`,
        );
      }

      const docs = "/docs";
      await open(docs);
      assert.equal(page.url(), origin + docs);
      await layout("documentation");
      await screenshot("docs", false);
      await follow("main", "/docs/universal");
      assert.match(
        await page.getByRole("heading", { level: 1 }).innerText(),
        /Daedlo Universal/i,
      );
      await layout("Universal guide");
      await screenshot("universal", false);
      const guideContents = 'nav[aria-label="Universal guide"]';
      for (const step of [
        "#install",
        "#record",
        "#history",
        "#backup",
        "#troubleshooting",
      ]) {
        await follow(guideContents, step);
        assert.ok(
          await page
            .locator(":target")
            .getByRole("heading")
            .first()
            .isVisible(),
        );
        if (step === "#history") {
          const capture = page.locator("#history img");
          await capture.scrollIntoViewIfNeeded();
          await capture.evaluate((image) => image.decode());
          await screenshot("universal-history", false);
        }
      }
      await follow("main", "/docs#sample-save");
      assert.ok(
        await page
          .locator(":target")
          .getByRole("heading", { name: "Run a sample save" })
          .isVisible(),
      );
      receipt.checks.push({
        name: `${label} Universal guide quickstart, recovery and basic sample navigation`,
        status: "PASS",
      });
      await open(docs);
      await follow("main", "#first-example");

      const sampleLabel = "Run a sample save";
      for (const [path, section] of [
        ["/demo.html#roots-recording", "#roots-recording"],
      ]) {
        await open(path);
        const link = page
          .locator(section)
          .getByRole("link", { name: sampleLabel, exact: true });
        assert.ok(
          await link.isVisible(),
          `${label}: readers need “${sampleLabel}” beside the recording on ${path}`,
        );
        assert.equal(await link.getAttribute("href"), "/docs#sample-save");
        await link.scrollIntoViewIfNeeded();
        await screenshot(`sample-link-${section.slice(1)}`, false);
        await follow(section, "/docs#sample-save");
        assert.ok(
          await page
            .locator(":target")
            .getByRole("heading", { name: sampleLabel, exact: true })
            .isVisible(),
        );
      }
      await screenshot("sample-save", false);
      receipt.checks.push({
        name: `${label} the Roots recording links to the runnable sample instructions`,
        status: "PASS",
      });

      await open("/");
      await follow("header nav", docs);
      await open("/");
      const guide = "/guide.html";
      const title = page.getByRole("heading", { level: 1 });
      const hero = page.locator("section").filter({ has: title }).first();
      const inspect = hero.getByRole("link", {
        name: /see a recorded run/i,
      });
      const sample = hero.getByRole("link", { name: /run a sample save/i });
      const entry = page.locator('#preview a[href="/install.html#agent"]');
      assert.equal(
        await sample.getAttribute("href"),
        "#run",
        `${label}: the first hero action must be the runnable sample.`,
      );
      assert.equal(
        await hero.locator(".actions a").count(),
        2,
        `${label}: the hero offers one button and one quiet link.`,
      );
      for (const link of [sample, inspect]) {
        const box = await link.boundingBox();
        assert.ok(
          box &&
            box.x >= 0 &&
            box.x + box.width <= viewport.width &&
            box.y >= 0 &&
            box.y + box.height <= viewport.height,
          `${label}: every hero action must fit in the first screen.`,
        );
      }
      await sample.focus();
      for (const [next, name] of [[inspect, "recording"]]) {
        await page.keyboard.press("Tab");
        assert.equal(
          await next.evaluate((link) => document.activeElement === link),
          true,
          `${label}: the ${name} link must follow the sample in keyboard order.`,
        );
      }
      await sample.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(origin + "/#run");
      const run = page.locator("#run:target");
      assert.equal(await run.isVisible(), true);
      const runText = await run.innerText();
      for (const step of [
        /Download the sample/,
        /npm ci\s+npx playwright install --no-remove chromium\s+npm run sample:save/,
        /Open the viewer it prints/,
        /Exactly one matching note/,
        /Draft kept, still 1 note/,
        /Tried it\? Tell us where you stopped\./,
      ])
        assert.match(runText, step);
      const result = run.locator('img[src="/sample-rejected.png"]');
      await result.scrollIntoViewIfNeeded();
      await result.evaluate((image) => image.decode());
      assert.deepEqual(
        await result.evaluate((image) => [
          image.naturalWidth,
          image.naturalHeight,
        ]),
        [1340, 392],
        "The sample's result panel loads at twice its declared size.",
      );
      await layout("sample walkthrough");
      await screenshot("hero-sample", false);
      await follow("#run", "/docs#sample-save");
      assert.equal(await page.locator("#sample-save:target").isVisible(), true);
      await open("/");
      await entry.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(origin + "/install.html#agent");
      assert.equal(await page.locator("#agent:target").isVisible(), true);
      await open(guide + "#first-flow");
      assert.equal(await page.locator("#first-flow:target").isVisible(), true);
      await layout("first-flow guide");
      await screenshot("first-flow", false);

      async function follow(section, href) {
        const destination = new URL(href, page.url());
        const link = page.locator(`${section} a[href="${href}"]`).first();
        assert.equal(
          await link.isVisible(),
          true,
          `${label}: ${section} must link to ${href}`,
        );
        await link.click();
        await page.waitForURL(destination.href);
        if (destination.hash) {
          assert.equal(
            await page.locator(":target").isVisible(),
            true,
            `${label}: ${href} must land on visible content`,
          );
        }
      }

      await follow("#first-flow", "/install.html#agent");
      // The full prompt sits under its summary in a closed disclosure.
      await page
        .locator("#agent details > summary", {
          hasText: "Read the full prompt",
        })
        .click();
      assert.equal(await page.locator("#onboarding-prompt").isVisible(), true);
      await open(guide);
      await screenshot("guide-intro", false);
      await follow(".reference-summary", docs);
      await open(guide + "#first-flow");
      await follow("#first-flow", "/compose.html");
      assert.match(await page.locator("main h1").innerText(), /service/i);
      await open(guide + "#first-flow");
      await follow("#first-flow", "#swagger");
      await follow("#swagger", "/docs#swagger");
      await open(guide + "#swagger");
      for (const fragment of [
        "compatibility",
        "start-from-the-verified-installed-kit",
      ]) {
        const url = `${sourceUrl}/blob/main/integrations/swagger/README.md#${fragment}`;
        await activate(page.locator(`#swagger a[href="${url}"]`), url);
        await open(guide + "#swagger");
      }
      await follow("#swagger", "/demo.html#current-viewer");
      assert.equal(
        await page
          .locator(':target img[src="/viewer-alpha11-result.png"]')
          .isVisible(),
        true,
      );
      await open(guide + "#first-flow");
      await follow("#first-flow", "#read-a-result");
      await screenshot("read-a-result", false);
      await follow("#read-a-result", "/demo.html#architecture-recording");
      assert.equal(
        await page.locator(':target a[href="/demo-evidence.json"]').isVisible(),
        true,
      );
      await open(guide + "#read-a-result");
      await follow("#read-a-result", "/demo.html#roots-recording");
      assert.equal(
        await page
          .locator(':target img[src="/demo-roots-result.png"]')
          .isVisible(),
        true,
      );
      await follow("#roots-recording", "/docs#first-example");
      await follow("#first-example", "#setup");
      await follow("#setup", "/install.html#agent");
      // The full prompt sits under its summary in a closed disclosure.
      await page
        .locator("#agent details > summary", {
          hasText: "Read the full prompt",
        })
        .click();
      assert.equal(await page.locator("#onboarding-prompt").isVisible(), true);
      await follow("main", "/docs#first-example");
      await follow("#first-example", "#setup");
      await follow("#setup", "#troubleshooting");
      const recovery = await page.locator("#troubleshooting").innerText();
      assert.match(recovery, /retry-evidence/);
      assert.match(recovery, /supervisor\/run-reports/);
      await screenshot("docs-troubleshooting", false);
      receipt.checks.push({
        name: `${label} recorded save leads through on-site documentation, assisted setup and report recovery`,
        status: "PASS",
      });
      await open(guide + "#read-a-result");
      const [guideEvidence] = await Promise.all([
        page.waitForResponse(origin + "/demo-roots-evidence.json"),
        follow("#read-a-result", "/demo-roots-evidence.json"),
      ]);
      assert.equal(guideEvidence.status(), 200);
      const recorded = await guideEvidence.json();
      assert.equal(recorded.application, "Roots");
      assert.equal(
        recorded.independentEvidence.sameSavedRowAfterBrowserReload,
        true,
      );
      receipt.checks.push({
        name: `${label} first-flow guide reaches the documentation index, installation, Compose, Swagger capture, Roots readback and Architecture Studio rejection evidence`,
        status: "PASS",
      });

      await open("/");
      await layout("homepage");
      assert.equal(
        (await title.innerText()).replace(/\s+/g, " ").trim(),
        "Did it save?",
        "The homepage must lead with the recorded save question.",
      );
      assert.equal(await inspect.getAttribute("href"), "#record");
      const intro = await hero.innerText();
      for (const fact of [
        /QA/i,
        /coding agents/i,
        /real browser/i,
        /what the app actually kept/i,
      ]) {
        assert.match(intro, fact);
      }
      const illustration = hero.locator("img");
      const art = await illustration.evaluate((image) => ({
        origin: new URL(image.currentSrc).origin,
        width: image.naturalWidth,
        source: image.getAttribute("src"),
      }));
      assert.equal(art.origin, origin);
      assert.ok(art.width > 0, "The local keypress illustration must load.");
      assert.notEqual(art.source, "/demo-roots-save.png");

      await screenshot("home");
      await screenshot("hero", false);
      await inspect.focus();
      await inspect.press("Enter");
      assert.equal(new URL(page.url()).hash, "#record");
      const record = page.locator("#record");
      assert.equal(await record.isVisible(), true);
      const viewer = record.locator(
        'a[href="/checkin-today.png"] img[src="/checkin-today.png"]',
      );
      assert.ok(await viewer.isVisible(), "Show the illustrated Roots check-in");
      await viewer.scrollIntoViewIfNeeded();
      await viewer.evaluate((img) => img.decode());
      assert.deepEqual(
        await viewer.evaluate((img) => [img.naturalWidth, img.naturalHeight]),
        [1366, 905],
      );
      const summary = await record.innerText();
      for (const fact of [
        /2 identical requests/i,
        /confirmed.*retry/i,
        /1 check-in/i,
        /0 writes on reload/i,
        /independent.*API/i,
        /Roots, our own app/i,
        /alpha\.13 source/i,
        /synthetic/i,
      ])
        assert.match(summary, fact);
      for (const url of ["/checkin.html", "/checkin-evidence.json"]) {
        assert.ok(await record.locator('a[href="' + url + '"]').isVisible());
      }
      assert.equal(await record.locator('[src*="demo-roots-"]').count(), 0);
      receipt.checks.push({
        name: `${label} first-screen link reaches the dated Roots receipt and its full evidence`,
        status: "PASS",
      });
      await open("/demo.html#current-viewer");
      const panel = page.locator("#current-viewer");
      assert.equal(new URL(page.url()).hash, "#current-viewer");
      assert.match(await panel.innerText(), /Swagger UI/);
      const productImage = panel.locator(
        'img[src="/viewer-alpha11-result.png"]',
      );
      await productImage.evaluate((image) => image.decode());
      assert.equal(await productImage.isVisible(), true);
      await screenshot("current-viewer", false);
      receipt.checks.push({
        name: `${label} current viewer tour opens the released Swagger UI capture`,
        status: "PASS",
      });
      await open("/");
      const current = page.locator("#latest-release");
      assert.equal(
        await current.isVisible(),
        true,
        "Latest release must be visible, not hidden in a reference disclosure.",
      );
      // CSS text-transform can uppercase the visible prerelease name. Compare
      // the authored version with release URLs, rather than its presentation.
      const version = (await current.textContent()).match(
        /\b\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?\b/,
      )?.[0];
      assert.ok(
        version,
        "The latest-release summary must name its available version.",
      );
      const notes = current.locator(
        'a[href^="https://github.com/givtaj/daedlo/releases"]',
      );
      assert.ok(
        (await notes.count()) > 0,
        "Visitors need the public release notes.",
      );
      const releaseHref = await notes.first().getAttribute("href");
      assert.match(
        releaseHref,
        /^https:\/\/github\.com\/givtaj\/daedlo\/releases(?:\/tag\/[^/]+)?\/?$/,
      );
      if (releaseHref.includes("/tag/"))
        assert.equal(
          new URL(releaseHref).pathname.split("/").at(-1).replace(/^v/, ""),
          version,
          "The release-note tag must exactly match the advertised version.",
        );
      receipt.checks.push({
        name: `${label} the homepage names the current release and links its notes`,
        status: "PASS",
        version,
      });

      const compose = page
        .locator('a[href="/compose.html"]')
        .filter({ hasText: /local/i })
        .first();
      await compose.click();
      assert.equal(new URL(page.url()).pathname, "/compose.html");
      assert.match(
        await page.locator("main").innerText(),
        /build.*images locally/i,
      );
      // The grouped footer has no story link; a visitor returns home through
      // the masthead and reaches the story on the homepage itself.
      await page.locator('header a[href="/index.html"]').click();
      const story = page.locator("#story");
      await story.scrollIntoViewIfNeeded();
      assert.equal(await story.isVisible(), true);
      await page.locator('a[href="/workflow.html"]').first().click();
      assert.match(
        await page.locator("[data-illustration-note]").innerText(),
        /not a live browser/i,
      );
      await page.getByRole("button", { name: "A draft that stays" }).click();
      await page.locator("[data-next]").click();
      assert.match(
        await page.locator("[data-state]").innerText(),
        /away from the editor/i,
      );
      await page.getByRole("button", { name: "An uncertain save" }).click();
      await page.locator("[data-next]").click();
      assert.match(
        await page.locator("[data-state]").innerText(),
        /save dispatched/i,
      );
      await open("/");

      await activate(
        page.locator(`header a[href="${sourceUrl}"]`).first(),
        sourceUrl,
      );
      await open("/");
      await activate(
        page
          .locator(`a[href="${sourceUrl}/blob/main/CONTRIBUTING.md"]`)
          .first(),
        `${sourceUrl}/blob/main/CONTRIBUTING.md`,
      );
      receipt.checks.push({
        name: `${label} keyboard source and contribution navigation`,
        status: "PASS",
        destinations: [...activated],
      });

      await open("/");
      await page
        .locator('a[href="/demo.html#roots-recording"]')
        .first()
        .click();
      assert.equal(new URL(page.url()).pathname, "/demo.html");
      assert.equal(new URL(page.url()).hash, "#roots-recording");
      const roots = page.locator("#roots-recording");
      assert.equal(await roots.isVisible(), true);
      assert.equal(
        await roots.locator('time[datetime="2026-11-09"]').isVisible(),
        true,
      );
      const rootsText = await roots.innerText();
      for (const pattern of [
        /recorded/i,
        /candidate/i,
        /32f11d4/,
        /published/i,
        /30d2a98/,
        /independent/i,
        /reload/i,
      ])
        assert.match(rootsText, pattern);
      const capture = roots.locator('img[src="/demo-roots-result.png"]');
      assert.equal(await capture.isVisible(), true);
      assert.deepEqual(
        await capture.evaluate((image) => ({
          complete: image.complete,
          width: image.naturalWidth,
          height: image.naturalHeight,
        })),
        { complete: true, width: 875, height: 192 },
        "The cropped Roots result panel must load at its declared dimensions.",
      );
      const disclosure = roots.locator("details");
      await disclosure.locator("summary").press("Enter");
      const journal = disclosure.locator('img[src="/demo-roots-save.png"]');
      await journal.scrollIntoViewIfNeeded();
      await journal.evaluate((img) => img.decode());
      assert.equal(await journal.isVisible(), true);
      await disclosure.locator("summary").press("Enter");
      assert.equal(await journal.isVisible(), false);
      const wholeCapture = roots
        .locator('a[href="/demo-roots-save.png"]')
        .first();
      assert.equal(await wholeCapture.isVisible(), true);
      const wholeResponse = await page.request.get(
        origin + "/demo-roots-save.png",
      );
      assert.equal(
        wholeResponse.status(),
        200,
        "The whole accepted Roots capture must stay available.",
      );
      const rootsEvidence = roots.locator(
        'a[href="/demo-roots-evidence.json"]',
      );
      assert.equal(await rootsEvidence.isVisible(), true);
      const evidenceResponse = await page.request.get(
        origin + (await rootsEvidence.getAttribute("href")),
      );
      assert.equal(
        evidenceResponse.status(),
        200,
        "Visitors must be able to retrieve the separate Roots evidence.",
      );
      const rootsRecord = await evidenceResponse.json();
      assert.equal(rootsRecord.recordedOn, "2026-11-09");
      assert.ok(rootsRecord.recording.candidateSource.startsWith("32f11d4"));
      assert.ok(rootsRecord.recording.publishedSource.startsWith("30d2a98"));
      assert.equal(rootsRecord.independentEvidence.exactlyOneNewRow, true);
      assert.equal(
        rootsRecord.independentEvidence.sameSavedRowAfterBrowserReload,
        true,
      );
      assert.equal(rootsRecord.independentEvidence.reloadMutationDelta, 0);
      await layout("recorded demos");
      await screenshot("recorded-demos");
      await roots.scrollIntoViewIfNeeded();
      await screenshot("roots-recording", false);
      receipt.checks.push({
        name: `${label} homepage reaches recorded Roots candidate and its independent save/reload evidence`,
        status: "PASS",
      });
      assert.match(await page.locator("main").innerText(), /0\.1\.2-rc\.1/);
      assert.equal(
        await page.locator('time[datetime="2026-10-11"]').count(),
        1,
      );
      const install = page
        .locator('a[href="/install.html"]')
        .filter({ hasText: /current|latest/i })
        .first();
      assert.equal(await install.isVisible(), true);
      await install.click();
      assert.equal(new URL(page.url()).pathname, "/install.html");
      assert.ok(
        (await page.title()).includes(version),
        "Historical-demo CTA must arrive at the advertised current release.",
      );
      assert.equal(
        (
          await page
            .locator(".onboarding-steps > li")
            .first()
            .locator("p")
            .innerText()
        )
          .replace(/\s+/g, " ")
          .trim(),
        "Open your application repository in your coding agent on your own Mac, not in a cloud task. Choose one existing flow you want to verify.",
      );
      // The full prompt sits under its summary in a closed disclosure.
      await page
        .locator("#agent details > summary", {
          hasText: "Read the full prompt",
        })
        .click();
      assert.equal(await page.locator("#onboarding-prompt").isVisible(), true);
      await layout("installation");
      receipt.checks.push({
        name: `${label} historical demo reaches current public onboarding`,
        status: "PASS",
        version,
      });
      await screenshot("install");
      await context.close();
    }
    // Short, wide screens keep the hero's requirements line in the first screen;
    // taller or narrower screens keep today's spacing.
    for (const [width, height, check] of [
      [1280, 667, "small"],
      [1366, 657, "small"],
      [1440, 700, "small"],
      [1536, 730, "small"],
      [1366, 625, "actions"],
      [1280, 900, "unchanged"],
      [1440, 900, "unchanged"],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        colorScheme: "light",
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      await page.goto(origin + "/", { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const hero = await page.evaluate(() => {
        scrollTo(0, 0);
        const section = document.querySelector(".hero");
        const intro = getComputedStyle(section.querySelector(".intro"));
        return {
          smallBottom: section.querySelector("p.needs").getBoundingClientRect()
            .bottom,
          lastActionBottom: [...section.querySelectorAll(".actions a")]
            .at(-1)
            .getBoundingClientRect().bottom,
          paddingTop: getComputedStyle(section).paddingTop,
          introMargins: [intro.marginTop, intro.marginBottom],
        };
      });
      const id = `${width}x${height} homepage hero`;
      if (check === "small")
        assert.ok(
          hero.smallBottom <= height - 4,
          `${id}: the requirements line must end at least 4 px inside the first screen: ${JSON.stringify(hero)}`,
        );
      else if (check === "actions")
        assert.ok(
          hero.lastActionBottom <= height,
          `${id}: the last hero action must be inside the first screen: ${JSON.stringify(hero)}`,
        );
      else
        assert.deepEqual(
          [hero.paddingTop, hero.introMargins],
          ["50px", ["26px", "28px"]],
          `${id}: taller screens keep the hero spacing.`,
        );
      receipt.checks.push({ name: id, status: "PASS", ...hero });
      await context.close();
    }
    await checkSavePress(browser, origin, site);
    receipt.checks.push({
      name: "Synthetic save demo distinguishes a lost change from a kept change by independent read, including keyboard, replay and reduced-motion touch",
      status: "PASS",
    });
    await checkHomepageCopy(browser, origin);
    receipt.checks.push({
      name: "homepage sample commands copy exactly and remain available with clipboard access or JavaScript disabled",
      status: "PASS",
    });
    await checkDocsCopy(browser, origin);
    receipt.checks.push({
      name: "Universal guide commands copy exactly and remain available with clipboard access or JavaScript disabled",
      status: "PASS",
    });
    await checkDocsCopy(browser, origin, {
      path: "/docs",
      body: ".docs-body",
      expected: "npm ci\nnpx playwright install --no-remove chromium\nnpm run sample:save",
    });
    receipt.checks.push({
      name: "docs page commands, the sample's three included, copy exactly and remain available with clipboard access or JavaScript disabled",
      status: "PASS",
    });
    assert.deepEqual(
      errors,
      [],
      "Visitor journeys must not trigger unexpected errors or external traffic.",
    );
    receipt.status = "PASS";
  } catch (error) {
    failure = error;
    receipt.status = "FAIL";
    receipt.failure = error.message;
  } finally {
    if (browser) {
      try {
        await browser.close();
        receipt.cleanup.browser = "closed";
      } catch (error) {
        receipt.cleanup.browser = "failed";
        failure ??= error;
      }
    } else receipt.cleanup.browser = "not_started";
    try {
      if (server.listening) {
        await new Promise((done, reject) =>
          server.close((error) => (error ? reject(error) : done())),
        );
        receipt.cleanup.server = "closed";
      } else receipt.cleanup.server = "not_started";
    } catch (error) {
      receipt.cleanup.server = "failed";
      failure ??= error;
    }
    if (failure) receipt.status = "FAIL";
    await writeFile(
      join(evidence, "results.json"),
      JSON.stringify(receipt, null, 2) + "\n",
      { flag: "wx" },
    );
  }
  if (failure) throw Object.assign(failure, { evidence });
  return receipt;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const args = parseOptions(process.argv.slice(2), [
      "--website-root",
      "--evidence-root",
    ]);
    console.log(
      JSON.stringify(
        await checkPublicLaunchBrowser({
          websiteRoot: args["--website-root"],
          evidenceRoot: args["--evidence-root"],
        }),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        status: "FAIL",
        message: error.message,
        evidence: error.evidence,
      }),
    );
    process.exitCode = 1;
  }
}
