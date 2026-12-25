// Dialogs of other tabs belong to the user. A throwaway Chrome on a throwaway runner.
// Usage, under a display: node try/dialogs.mjs MODE...   (mode 1 is Chrome alone)
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
const run = (command, ...args) => { try { return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch (error) { return `(${command} failed: ${error.status})`; } };
const shot = (name) => { run("import", "-window", "root", "-resize", "60%", "-colors", "32", `/tmp/${name}.png`); if (existsSync(`/tmp/${name}.png`)) for (const line of readFileSync(`/tmp/${name}.png`).toString("base64").match(/.{1,3000}/g)) console.log(`IMG ${name} ${line}`); };
const click = (x, y) => run("xdotool", "mousemove", String(x), String(y), "click", "1");
const key = (name) => run("xdotool", "key", name);
let seen = [];
const full = "style=\"position:fixed;inset:0;width:100%;height:100%\"";
const pages = {
  "/orders": "<title>Orders · Shop</title><h1>Orders</h1>",
  "/ask": `<title>Ask · Mail</title><button ${full} onclick="const t = performance.now(), a = confirm('Delete the letter?'); fetch('/seen?a:' + a + ':' + Math.round(performance.now() - t))">Delete</button>`,
  "/draft": `<title>Draft · Mail</title><textarea id="t" ${full}></textarea><script>addEventListener("beforeunload", (event) => { if (t.value) event.preventDefault(); }); addEventListener("pagehide", () => navigator.sendBeacon("/seen?p:" + t.value.length));</script>`,
};
const serve = async () => {
  const server = createServer((request, response) => {
    if (request.url.startsWith("/seen?")) { seen.push(decodeURIComponent(request.url.slice(6))); response.writeHead(204).end(); return; }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html>${pages[request.url] ?? ""}`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
};
const shop = await serve(), mail = await serve();
const profile = join(homedir(), ".config/google-chrome");
console.log(run("google-chrome", "--version"));
for (const mode of process.argv.slice(2)) {
  rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true });
  writeFileSync(join(profile, "Local State"), JSON.stringify({ devtools: { remote_debugging: { "user-enabled": true } } }));
  const chrome = spawn("google-chrome", ["--no-first-run", "--no-default-browser-check", "--password-store=basic", "--window-position=0,0", "--window-size=1200,800", `${shop.origin}/orders`, `${mail.origin}/ask`, `${mail.origin}/draft`], { stdio: "ignore", detached: true });
  for (let n = 0; n < 60 && !existsSync(join(profile, "DevToolsActivePort")); n++) await wait(250);
  await wait(3500);
  let daedlo, text = "";
  if (mode !== "1") {
    daedlo = spawn(process.execPath, ["packages/runtime/src/cli.mjs", "--project", "try/project.mjs", "--use-my-open-chrome", "--chrome-tab", "orders"], { env: { ...process.env, SHOP_URL: shop.origin, CHROMIUM: "" }, stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [daedlo.stdout, daedlo.stderr]) stream.on("data", (data) => { text += data; });
    await wait(4000); click(761, 306);
    for (let n = 0; n < 100 && !/monitor: /.test(text); n++) await wait(100);
    await wait(1000);
  }
  console.log(`mode ${mode}: ${daedlo ? (/monitor: /.test(text) ? "connected" : "NOT connected: " + text.slice(-300)) : "Chrome alone"}`);
  seen = []; key("ctrl+2"); await wait(1200); click(600, 500); await wait(3000);
  console.log(`   tab 2: ${seen.join(", ") || "open"}`);
  if (mode === "1") shot("tab2");
  if (!seen.length) { key("Escape"); await wait(800); console.log(`   tab 2, Escape: ${seen.join(", ") || "nothing"}`); }
  seen = []; key("ctrl+3"); await wait(1200); click(600, 500); run("xdotool", "type", "--delay", "40", "hello again"); await wait(500); key("ctrl+w"); await wait(3000);
  console.log(`   tab 3: ${seen.join(", ") || "open"}`);
  if (mode === "1") shot("tab3");
  if (daedlo) { const ended = new Promise((done) => daedlo.on("close", done)); daedlo.kill("SIGINT"); console.log(`   ended with ${await Promise.race([ended, wait(20000, "no end")])}`); await wait(1500); console.log(`   tab 3, afterwards: ${seen.join(", ") || "open"}`); }
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  await wait(2000);
}
shop.server.close(); mail.server.close(); process.exit(0);
