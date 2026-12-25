// Google Chrome itself on a throwaway runner: does Daedlo get in without a click on Allow?
// Usage, under a display: node try/chrome.mjs
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
const shop = createServer((request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><title>${request.url === "/orders" ? "Orders · Shop" : "Start · Shop"}</title><h1>${request.url}</h1><input>`);
});
await new Promise((done) => shop.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${shop.address().port}`;
const run = (command, ...args) => { try { return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch (error) { return `(${command} failed: ${error.status})`; } };
const shot = (name) => { run("import", "-window", "root", "-resize", "70%", "-colors", "32", `/tmp/${name}.png`); if (existsSync(`/tmp/${name}.png`)) for (const line of readFileSync(`/tmp/${name}.png`).toString("base64").match(/.{1,3000}/g)) console.log(`IMG ${name} ${line}`); };
async function openChrome(profile, ...args) {
  const chrome = spawn("google-chrome", [...args, "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--window-position=0,0", "--window-size=1200,800", `${origin}/`, `${origin}/orders`], { stdio: "ignore", detached: true });
  const file = join(profile, "DevToolsActivePort");
  for (let n = 0; n < 60 && !existsSync(file); n++) await wait(250);
  await wait(2500);
  const port = existsSync(file) ? readFileSync(file, "utf8").split("\n") : null;
  return { port: port?.[0], path: port?.[1]?.replace(/[0-9a-f-]{36}/, "ID"), close: async () => { try { process.kill(-chrome.pid, "SIGTERM"); } catch {} await wait(2500); } };
}
function daedlo(...args) {
  const child = spawn(process.execPath, ["packages/runtime/src/cli.mjs", "--project", "try/project.mjs", "--use-my-open-chrome", "--exit-after-startup", ...args], { env: { ...process.env, SHOP_URL: origin, CHROMIUM: "" }, stdio: ["ignore", "pipe", "pipe"] });
  const seen = { text: "", code: undefined };
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { seen.text += data; });
  child.on("close", (code) => { seen.code = code; });
  seen.end = async (seconds) => { for (let n = 0; n < seconds * 10 && seen.code === undefined; n++) await wait(100); return seen; };
  seen.stop = () => child.kill("SIGINT");
  return seen;
}
const tell = (title, seen) => { console.log(`${title}: exit ${seen.code ?? "none, still waiting"}`); for (const line of seen.text.trim().split("\n")) console.log(`   | ${line.replaceAll(origin, "ORIGIN").slice(0, 230)}`); };
console.log(run("google-chrome", "--version"));

const own = mkdtempSync(join(tmpdir(), "profile-"));
let chrome = await openChrome(own, `--user-data-dir=${own}`, "--remote-debugging-port=0");
console.log(`A. Own profile, started with a debugging port: port file ${chrome.port ? "written" : "missing"}, path ${chrome.path}`);
tell("A. --chrome-address of that port", await daedlo("--chrome-tab", "orders", "--chrome-address", `127.0.0.1:${chrome.port}`).end(80));
await chrome.close();

const standard = join(homedir(), ".config/google-chrome");
rmSync(standard, { recursive: true, force: true });
chrome = await openChrome(standard, "--remote-debugging-port=9333");
console.log(`B. The user's normal profile, started with a debugging port: port file ${chrome.port ? "written" : "missing"}`);
tell("B. by name", await daedlo("--chrome-tab", "orders").end(80));
await chrome.close();

rmSync(standard, { recursive: true, force: true }); mkdirSync(standard, { recursive: true });
writeFileSync(join(standard, "Local State"), JSON.stringify({ devtools: { remote_debugging: { "user-enabled": true } } }));
chrome = await openChrome(standard);
console.log(`C. The normal profile with remote debugging switched on in Chrome: port file ${chrome.port ? "written" : "missing"}, port ${chrome.port}, path ${chrome.path}`);
for (const [name, args] of [["found by itself", []], ["--chrome-address", ["--chrome-address", `127.0.0.1:${chrome.port}`]]]) {
  const seen = daedlo("--chrome-tab", "orders", ...args);
  await seen.end(8);
  tell(`C. ${name}, nobody has clicked for 8 seconds`, seen);
  const windows = run("xdotool", "search", "--onlyvisible", "--name", "").split("\n");
  for (const id of windows) console.log(`   window ${id}: ${run("xdotool", "getwindowname", id)} | ${run("xdotool", "getwindowgeometry", id).replaceAll("\n", " ")}`);
  shot(name.startsWith("--") ? "address" : "itself");
  // The Allow button, by keyboard and then by trying the dialog's lower right corner.
  if (process.env.ALLOW_AT) {
    run("xdotool", "mousemove", ...process.env.ALLOW_AT.split(","), "click", "1");
    await seen.end(20);
    tell(`C. ${name}, after a click on Allow`, seen);
    shot(name.startsWith("--") ? "address-after" : "itself-after");
  }
  if (seen.code === undefined) { seen.stop(); await seen.end(65); console.log(`   ended with ${seen.code}`); }
  await wait(1500);
}
await chrome.close();
shop.close();
