// Old form: the notes show at once but are locked for 500 ms; on unlocking the cursor jumps to the date.
// Fixed form: nothing shows until it can be used, with the cursor in the date.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
// Usage: node try-guide.mjs <folder whose node_modules has playwright> <runtime src/index.mjs>
// The third way (type_without_waiting) runs the code block of the guide.
const [folder, runtime] = process.argv.slice(2);
if (!folder || !runtime) throw new Error("Give the Playwright folder and the runtime's src/index.mjs.");
const require = createRequire(resolve(folder, "package.json"));
const { chromium } = require("playwright");
const { createDriverSession } = await import(pathToFileURL(resolve(runtime)));
const html = (form) => `<!doctype html><button id="open">Open entry</button><p id="wait" hidden>Loading</p><form hidden>
<label>Date <input id="date" type="date" value="2026-12-01"></label><label>Notes <textarea id="notes"></textarea></label></form><script>
const form = document.querySelector("form"), fields = [date, notes];
open.onclick = () => { const old = ${form === "old"};
  if (old) { form.hidden = false; fields.forEach((f) => f.disabled = true); } else wait.hidden = false;
  setTimeout(() => { fields.forEach((f) => f.disabled = false); form.hidden = false; wait.hidden = true; date.focus(); }, 500); };
document.querySelector("#open").onclick = open.onclick;</script>`;
const browser = await chromium.launch();
for (const form of ["old", "fixed"]) for (const way of ["type_with_fill", "type_like_a_person", "type_without_waiting"]) {
  const results = [];
  for (let n = 0; n < 5; n++) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.setContent(html(form));
    const notes = page.locator("#notes"), open = page.locator("#open"), text = "ripe and sweet";
    const session = await createDriverSession({ page, context, enginePath: fileURLToPath(new URL("model.mjs", import.meta.url)),
      adapter: { model: { id: "cursor_try", version: "1" },
        observe: async () => ({ session: "s", connected: true, facts: { notes: await notes.inputValue() } }),
        handlers: {
          type_with_fill: async (_, x) => { await x.click(open); await x.fill(notes, text); },
          type_like_a_person: async (_, x) => { await x.click(open); await x.click(notes); await x.effect(() => page.keyboard.type(text, { delay: 40 })); },
          type_without_waiting: async (_, x) => { await x.click(open);
await x.effect(async () => {
  await notes.waitFor(); // as soon as a person could see it
  await notes.click({ force: true }); // even while it is still locked
  await page.keyboard.type(text, { delay: 40 });
});
          },
        },
        close: async () => {} } });
    const run = await session.execute(way, {}, (await session.snapshot()).revision);
    results.push(run.outcome?.kind ?? run.error_code);
    await session.close(); await context.close();
  }
  console.log(`${form} form`.padEnd(11), way.padEnd(21), results.join(" "));
  // type_like_a_person is printed for comparison only.
  const expected = way === "type_like_a_person" ? null : form === "old" && way === "type_without_waiting" ? "unknown" : "success";
  if (expected && !results.every((result) => result === expected)) {
    console.log(`  DIFFERS: expected ${expected} 5 of 5`);
    process.exitCode = 1;
  }
}
await browser.close();
