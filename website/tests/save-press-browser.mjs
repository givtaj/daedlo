import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Use the deployable policy too. The loopback server normally serves only files.
export async function checkSavePress(browser, origin, site) {
  const headers = await readFile(join(site, "public/_headers"), "utf8");
  const policy = headers.match(/Content-Security-Policy: (.+)/)[1];
  for (const [width, height] of [
    [1365, 850],
    [375, 812],
    [320, 640],
  ]) {
    const mobile = width < 600;
    const context = await browser.newContext({
      hasTouch: mobile,
      isMobile: mobile,
      viewport: { width, height },
      reducedMotion: mobile ? "reduce" : "no-preference",
    });
    try {
      const errors = [];
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await page.route("**/*", async (route) => {
        const request = route.request();
        if (
          new URL(request.url()).origin !== origin ||
          ["xhr", "fetch", "ping"].includes(request.resourceType())
        ) {
          errors.push(request.resourceType() + " request");
          return route.abort();
        }
        if (!request.isNavigationRequest()) return route.continue();
        const response = await route.fetch();
        await route.fulfill({
          response,
          headers: { ...response.headers(), "content-security-policy": policy },
        });
      });
      await page.goto(origin);
      const demo = page.getByRole("region", { name: "Synthetic save demo" });
      assert.equal(
        await demo.isVisible(),
        true,
        "Offer an explicitly labelled synthetic save demo",
      );
      assert.match(await demo.innerText(), /synthetic demo/i);
      const press = demo.getByRole("button", { name: "Press Save" });
      const lost = demo.getByRole("button", { name: "Lose change" });
      const kept = demo.getByRole("button", { name: "Keep change" });
      const result = demo.getByRole("status");
      const activate = async (control) => {
        if (mobile) await control.tap();
        else {
          await control.focus();
          await page.keyboard.press("Space");
        }
      };
      for (const [action, expected, actual] of [
        [press, "Change kept", "River"],
        [lost, "Change lost", "Lake"],
        [press, "Change lost", "Lake"],
        [kept, "Change kept", "River"],
      ]) {
        await activate(action);
        if (!mobile) {
          assert.equal(await press.getAttribute("aria-disabled"), "true");
          await demo.locator('[data-phase="saved"]').waitFor();
          await press.press("Enter");
          assert.equal(
            await demo.locator(".stage").getAttribute("data-phase"),
            "saved",
            "Ignore a second press during a save",
          );
          assert.equal(await demo.locator("[data-field]").innerText(), "River");
          assert.doesNotMatch(await result.innerText(), /Change (lost|kept)/i);
        }
        await demo.locator('[data-phase="done"]').waitFor();
        const receipt = (await result.innerText()).replace(/\s+/g, " ");
        assert.match(receipt, /Click\s+Completed/i);
        assert.match(receipt, /App\s+Saved/i);
        assert.match(receipt, new RegExp("Independent read\\s+" + actual, "i"));
        assert.match(receipt, /Expected\s+River/i);
        assert.match(receipt, new RegExp(expected, "i"));
        assert.equal(await demo.locator("[data-field]").innerText(), actual);
        assert.equal(
          await (actual === "River" ? kept : lost).getAttribute("aria-pressed"),
          "true",
        );
        assert.ok(
          await result.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.top >= 0 &&
              r.bottom <= innerHeight &&
              r.left >= 0 &&
              r.right <= innerWidth
            );
          }),
          "Receipt fits in the viewport",
        );
        const interactions = await demo.evaluate((el) => {
          const label = el.querySelector(".replay");
          const rect = label.getBoundingClientRect();
          return {
            visible: [rect.left + 2, rect.right - 2].every((x) =>
              document
                .elementFromPoint(x, rect.top + rect.height / 2)
                ?.closest(".machine"),
            ),
            transitions: el.getAnimations({ subtree: true }).length,
          };
        });
        if (mobile)
          assert.equal(
            interactions.transitions,
            0,
            "Reduced motion also disables press transitions",
          );
        assert.ok(
          interactions.visible,
          "The replay label must remain unobstructed",
        );
        assert.equal(page.url(), origin + "/");
      }
      const reset = demo.getByRole("button", { name: "Close receipt" });
      await activate(reset);
      await demo.locator('[data-phase="ready"]').waitFor();
      assert.equal(await result.isVisible(), false);
      assert.equal(
        await press.evaluate((el) => el === document.activeElement),
        true,
      );
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
}
