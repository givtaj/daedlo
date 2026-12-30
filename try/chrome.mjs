// Google Chrome itself on a throwaway runner, with remote debugging switched on in its settings.
// A script clicks Allow there, in a profile made for this try. Usage, under a display: node try/chrome.mjs
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
const titles = { "/": "Start · Shop", "/orders": "Orders · Shop", "/stuck": "Stuck · Shop", "/busy": "Busy · Shop" };
let answered = 0;
const shop = createServer((request, response) => {
  if (request.url === "/answered") answered++;
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><title>${titles[request.url] ?? "Other"}</title><h1>${request.url}</h1><input>${request.url === "/stuck" ? "<script>setTimeout(() => { confirm('Wait for me'); fetch('/answered'); }, 500)</script>" : request.url === "/busy" ? "<script>setTimeout(() => { for (;;); }, 1500)</script>" : ""}`);
});
await new Promise((done) => shop.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${shop.address().port}`;
const run = (command, ...args) => { try { return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch (error) { return `(${command} failed: ${error.status})`; } };
const shot = (name) => { run("import", "-window", "root", "-resize", "70%", "-colors", "32", `/tmp/${name}.png`); if (existsSync(`/tmp/${name}.png`)) for (const line of readFileSync(`/tmp/${name}.png`).toString("base64").match(/.{1,3000}/g)) console.log(`IMG ${name} ${line}`); };
const front = () => run("xdotool", "search", "--onlyvisible", "--name", "Google Chrome").split("\n").map((id) => run("xdotool", "getwindowname", id)).find((name) => name.includes("Shop")) ?? "no window";
const click = (x, y) => run("xdotool", "mousemove", String(x), String(y), "click", "1");
const standard = join(homedir(), ".config/google-chrome");
rmSync(standard, { recursive: true, force: true }); mkdirSync(standard, { recursive: true });
writeFileSync(join(standard, "Local State"), JSON.stringify({ devtools: { remote_debugging: { "user-enabled": true } } }));
const flags = ["--no-first-run", "--no-default-browser-check", "--password-store=basic", "--window-position=0,0", "--window-size=1200,800"];
const chrome = spawn("google-chrome", [...flags, `${origin}/`, `${origin}/orders`], { stdio: "ignore", detached: true });
const file = join(standard, "DevToolsActivePort");
for (let n = 0; n < 60 && !existsSync(file); n++) await wait(250);
await wait(3000);
const port = readFileSync(file, "utf8").split("\n")[0];
console.log(`${run("google-chrome", "--version")}, port ${port}, in front: ${front()}`);

const allow = [761, 306], cancel = [673, 306];
// Starts Daedlo without a terminal, waits, clicks once in Chrome's question and tells how it ended.
async function start(title, { args, button, code, says, inFront }) {
  const child = spawn(process.execPath, ["packages/runtime/src/cli.mjs", "--project", "try/project.mjs", "--use-my-open-chrome", "--exit-after-startup", ...args], { env: { ...process.env, SHOP_URL: origin, CHROMIUM: "" }, stdio: ["ignore", "pipe", "pipe"] });
  let text = "", ended;
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { text += data; });
  child.on("close", (value) => { ended = value; });
  await wait(4000);
  const early = ended !== undefined || /Using the tab/.test(text);
  shot(`${title.replace(/\W+/g, "-")}-1`);
  const clicked = Date.now();
  click(...button);
  for (let n = 0; n < 900 && ended === undefined; n++) await wait(100);
  const seconds = ((Date.now() - clicked) / 1000).toFixed(1);
  await wait(700);
  const seen = front();
  const fine = !early && ended === code && text.includes(says.replaceAll("ORIGIN", origin)) && seen.startsWith(inFront);
  console.log(`${fine ? "pass" : "FAIL"} ${title}: ${early ? "went on before the click, " : ""}exit ${ended ?? "none"} ${seconds} s after the click, in front: ${seen}`);
  for (const line of text.trim().split("\n").slice(2)) console.log(`   | ${line.replaceAll(origin, "ORIGIN").slice(0, 260)}`);
  if (!fine) shot(`${title.replace(/\W+/g, "-")}-2`);
  if (ended === undefined) { child.kill("SIGINT"); for (let n = 0; n < 650 && ended === undefined; n++) await wait(100); }
  await wait(1500);
}
const none = "No open tab at ORIGIN has \"invoices\" in its title.";
await start("Cancel", { args: ["--chrome-tab", "orders"], button: cancel, code: 1, says: "Could not connect to open Chrome.", inFront: "Start" });
await start("two tabs with the name", { args: ["--chrome-tab", "shop"], button: allow, code: 1, says: "2 open tabs at ORIGIN have \"shop\" in their titles.", inFront: "Start" });
await start("no tab with the name", { args: ["--chrome-tab", "invoices"], button: allow, code: 1, says: none, inFront: "Start" });
await start("one tab with the name", { args: ["--chrome-tab", "orders"], button: allow, code: 0, says: "Using the tab \"Orders · Shop\" at ORIGIN.", inFront: "Orders" });
run("xdotool", "key", "ctrl+1"); await wait(700);
await start("one tab, address given", { args: ["--chrome-tab", "ORDERS", "--chrome-address", `127.0.0.1:${port}`], button: allow, code: 0, says: "Using the tab \"Orders · Shop\" at ORIGIN.", inFront: "Orders" });
const held = "If you did, a tab holds up the connection";
run("google-chrome", ...flags, `${origin}/stuck`); await wait(3000);
console.log(`the tab in front asks a question: ${front()}`);
await start("a question is open in a tab", { args: ["--chrome-tab", "orders"], button: allow, code: 1, says: held, inFront: "Stuck" });
console.log(`${answered ? "FAIL" : "pass"} the question still waits for the user: answered ${answered} times`);
run("xdotool", "key", "Escape"); await wait(500); run("xdotool", "key", "ctrl+w"); await wait(1000);
run("google-chrome", ...flags, `${origin}/busy`); await wait(800); run("xdotool", "key", "ctrl+1"); await wait(3000);
console.log(`a tab hangs in the background, in front: ${front()}`);
await start("a tab hangs", { args: ["--chrome-tab", "orders"], button: allow, code: 1, says: held, inFront: "Start" });
try { process.kill(-chrome.pid, "SIGTERM"); } catch {}
shop.close();
