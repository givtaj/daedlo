// Trusted, disposable CLI fixture. Its gate holds one browser save before
// dispatch or during evidence collection after the application has replied.
import assert from "node:assert/strict";

export function createProject() {
  const url = process.env.STOP_FIXTURE_URL;
  const state = async () => (await fetch(url + "/state")).json();
  async function hold(signal) {
    try {
      await (await fetch(url + "/gate", { signal })).text();
    } catch (error) {
      if (!signal?.aborted) throw error;
    }
  }
  return {
    url,
    enginePath: process.env.STOP_FIXTURE_ENGINE,
    createAdapter({ page }) {
      let saved;
      return {
        model: { id: "test", version: "1" },
        beginRun() {
          saved = false;
        },
        async observe() {
          if (!(await state()).observation)
            throw Error("Observation unavailable");
          return {
            connected: true,
            session: "disposable",
            facts: {
              text: "Demo",
              saved: (await page.locator("output").innerText()) !== "0",
            },
          };
        },
        handlers: {
          async save(_, execution) {
            if ((await state()).hold === "before") await hold();
            await execution.effect(async () => {
              const response = page.waitForResponse(
                (r) =>
                  r.url() === url + "/records" &&
                  r.request().method() === "POST",
              );
              await page.getByRole("button", { name: "Save record" }).click();
              const result = await response;
              assert.equal(result.status(), 201);
              const { id } = await result.json();
              await page.waitForFunction(
                (value) =>
                  document.querySelector("output").textContent ===
                  String(value),
                id,
              );
              saved = true;
            });
          },
          async edit() {
            throw Error("Unexpected edit");
          },
        },
        async effectStatus({ signal }) {
          if ((await state()).hold === "after") await hold(signal);
          return { status: saved ? "saved" : "not_attempted" };
        },
      };
    },
  };
}
