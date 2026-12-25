// Runs the code block of docs/agent-onboarding.md, as it stands there, on small pages.
// Usage, from the root of a checkout with node_modules and Chromium: node try/cursor-guide.mjs [runs]
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createDriverSession } from "../packages/runtime/src/index.mjs";

const runs = Number(process.argv[2] ?? 5), text = "internationalization";
const guide = readFileSync("docs/agent-onboarding.md", "utf8");
const block = guide.slice(guide.indexOf("**Type like a person to catch a jumping cursor.**")).match(/```js\n([\s\S]*?)```/)[1];
const opening = "await open.click();";
if (!block.includes(opening) || !block.includes('page.reload({ waitUntil: "commit" })')) throw new Error(`The guide's block changed:\n${block}`);
const code = (source) => new (async () => {}).constructor("x", "page", "open", "notes", "text", source);
const oneStep = code(block), reload = code(block.replace(opening, 'await page.reload({ waitUntil: "commit" });')), typing = code(block.replace(opening, ""));

// lock: how the fields are locked, for `locked` ms. jump: when the cursor leaves, and where to.
// hide: the form shows only then. swap: the notes are replaced by a copy, which has no cursor.
const pages = {
  "locked, then the cursor jumps": { lock: "disabled", jump: 500 },
  "never locked, the cursor jumps": { jump: 300 },
  "never locked, it jumps to Save": { jump: 300, to: "#save" },
  "shows once it can be used": { hide: 500, jump: 500 },
  "never locked, no jump": {},
  "locked, no jump: disabled": { lock: "disabled" },
  "locked, no jump: read-only": { lock: "readonly" },
  "covered, no jump": { lock: "cover" },
  "the field is replaced": { swap: 300 },
  "faulty while the page loads": { lock: "disabled", jump: 500, load: true },
  "sound while the page loads": { hide: 500, jump: 500, load: true },
  "read-only for 3 s, no jump": { lock: "readonly", locked: 3000 },
  "disabled for 3 s, no jump": { lock: "disabled", locked: 3000 },
};
const html = ({ lock = "none", locked = 500, jump = 0, to = "#date", hide = 0, swap = 0, load = false }) => `<!doctype html><meta charset="utf-8"><h1>Journal</h1>
<button id="open">Open entry</button><form hidden onsubmit="return false" style="position:relative">
<label>Date <input id="date"></label> <label>Notes <textarea id="notes"></textarea></label> <button id="save" type="button">Save</button>
<div id="cover" hidden style="position:absolute;inset:0;background:#8888"></div></form><script>
const $ = (selector) => document.querySelector(selector);
window.saves = 0; $("#save").onclick = () => window.saves++;
const lock = (on) => { for (const field of [$("#date"), $("#notes")]) { if ("${lock}" === "disabled") field.disabled = on; if ("${lock}" === "readonly") field.readOnly = on; } if ("${lock}" === "cover") $("#cover").hidden = !on; };
const show = () => {
  if (${hide}) setTimeout(() => { $("form").hidden = false; }, ${hide}); else $("form").hidden = false;
  lock(true); setTimeout(() => lock(false), ${lock === "none" ? 0 : locked});
  if (${jump}) setTimeout(() => $("${to}").focus(), ${jump});
  if (${swap}) setTimeout(() => { const old = $("#notes"), fresh = old.cloneNode(); fresh.value = old.value; old.replaceWith(fresh); }, ${swap});
};
if (${load}) show(); else $("#open").onclick = show;
</script>`;
const server = createServer((request, response) => {
  const spec = pages[decodeURIComponent(request.url.slice(1))];
  response.writeHead(spec ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(spec ? html(spec) : "");
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}/`;

const keys = (page, x) => x.effect(() => page.keyboard.type(text, { delay: 40 }));
const ways = {
  "x.fill": async (x, page, open, notes) => { await x.click(open); await x.fill(notes, text); },
  "x.click, then keys": async (x, page, open, notes) => { await x.click(open); await x.click(notes); await keys(page, x); },
  "the guide's block": oneStep,
  "the guide's block, reload": reload,
  "typing as a second step": async (x, page, open, notes) => { await x.click(open); await typing(x, page, open, notes, text); },
};
const browser = await chromium.launch();
const line = (page, way, note, result) => console.log(`${page.padEnd(31)} | ${way.padEnd(32)} | ${note.padEnd(15)} | ${result}`);
async function attempt(name, way, { slow = 0, separate = false } = {}) {
  const context = await browser.newContext(), page = await context.newPage();
  await page.goto(origin + encodeURIComponent(name));
  const open = page.locator("#open"), notes = page.locator("#notes");
  const session = await createDriverSession({ page, context, enginePath: fileURLToPath(new URL("model.mjs", import.meta.url)),
    adapter: { model: { id: "cursor_try", version: "1" },
      observe: async () => { if (slow) await new Promise((done) => setTimeout(done, slow)); return { session: "s", connected: true, facts: { notes: await notes.inputValue() } }; },
      ...(separate && { settle: () => page.locator("#notes:enabled").waitFor() }),
      handlers: { open_entry: (_, x) => x.click(open), type_text: (_, x) => (separate ? typing : ways[way])(x, page, open, notes, text) },
      close: async () => {} } });
  try {
    if (separate) await session.execute("open_entry", {}, (await session.snapshot()).revision);
    const result = await session.execute("type_text", {}, (await session.snapshot()).revision);
    const end = await page.evaluate(() => ({ held: document.querySelector("#notes").value, saves: window.saves, cursor: document.activeElement.id || document.activeElement.tagName.toLowerCase() }));
    const held = end.held === text ? "all" : end.held === "" ? "nothing" : text.startsWith(end.held) ? "the beginning" : text.endsWith(end.held) ? "the end" : "another text";
    return { outcome: result.outcome?.kind ?? result.error_code, held, cursor: end.cursor, saves: end.saves };
  } finally { await session.close(); await context.close(); }
}
async function expect(name, way, outcome, cursor, options = {}, note = "") {
  const seen = [];
  for (let run = 0; run < runs; run++) {
    const got = await attempt(name, way, options).catch((error) => ({ outcome: String(error.message).split("\n")[0].slice(0, 90) }));
    seen.push(got);
  }
  const said = seen.map((got) => `${got.outcome}, holds ${got.held}, cursor on ${got.cursor}, Save pressed ${got.saves} times`);
  for (const one of new Set(said)) line(name, way, note, `${said.filter((other) => other === one).length}/${runs} ${one}`);
  if (!seen.every((got) => got.outcome === outcome && got.saves === 0 && (!cursor || got.cursor === cursor))) {
    console.log(`  DIFFERS: expected ${outcome}${cursor ? `, cursor on ${cursor}` : ""}, Save never pressed`);
    process.exitCode = 1;
  }
}
const block1 = "the guide's block";
try {
  await expect("locked, then the cursor jumps", "x.fill", "success");
  await expect("never locked, the cursor jumps", "x.fill", "success");
  await expect("shows once it can be used", "x.fill", "success");
  await expect("locked, then the cursor jumps", block1, "unknown", "date");
  await expect("never locked, the cursor jumps", block1, "unknown", "date");
  await expect("never locked, it jumps to Save", block1, "unknown", "save");
  await expect("faulty while the page loads", "the guide's block, reload", "unknown", "date");
  await expect("shows once it can be used", block1, "success", "notes");
  await expect("never locked, no jump", block1, "success", "notes");
  await expect("sound while the page loads", "the guide's block, reload", "success", "notes");
  // A check that fails although no cursor jumps: the cursor is on no other field or button.
  await expect("locked, no jump: disabled", block1, "unknown", "body");
  await expect("locked, no jump: read-only", block1, "unknown", "notes");
  await expect("covered, no jump", block1, "unknown", "body");
  await expect("the field is replaced", block1, "unknown", "body");
  // Why opening and typing are one step: these two say success on the faulty page.
  await expect("locked, then the cursor jumps", "a command of its own", "success", "notes", { separate: true }, "waits till ready");
  await expect("locked, then the cursor jumps", "typing as a second step", "success", "notes", { slow: 600 }, "reads for 0.6 s");
  await expect("locked, then the cursor jumps", block1, "unknown", "date", { slow: 600 }, "reads for 0.6 s");
  // x.click waits for a disabled field, not for a read-only one.
  await expect("disabled for 3 s, no jump", "x.click, then keys", "success", "notes");
  await expect("read-only for 3 s, no jump", "x.click, then keys", "unknown", "notes");
} finally { await browser.close(); server.close(); }
