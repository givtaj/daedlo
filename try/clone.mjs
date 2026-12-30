// The project's owner names Daedlo by version and commits. A colleague clones it elsewhere and runs it.
// Only this machine knows the two packages: a server stands in for npm's @daedlo scope, a folder for crates.io.
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { promisify } from "node:util";
const run = promisify(execFile), wait = (ms) => new Promise((r) => setTimeout(r, ms)), say = (...x) => console.log("TRY", ...x);
const TREE = process.cwd(), W = process.argv[2], light = process.env.TRY_LIGHT === "1", D = "qa/daedlo";
fs.mkdirSync(W); const inW = (p) => join(W, p);
const seconds = async (what, f) => { const a = Date.now(), r = await f(); say(`  ${what}: ${((Date.now() - a) / 1000).toFixed(1)} s`); return r; };
fs.writeFileSync(inW("user"), ""); fs.writeFileSync(inW("global"), "");
const env = { ...process.env, NPM_CONFIG_USERCONFIG: inW("user"), NPM_CONFIG_GLOBALCONFIG: inW("global"), NPM_CONFIG_CACHE: inW("npm-cache"), PLAYWRIGHT_BROWSERS_PATH: inW("browsers"), CARGO_PROFILE_DEV_DEBUG: "0" };
const packs = {}; let asked = [], origin;
const add = async (dir) => { const [{ filename, integrity, shasum }] = JSON.parse((await run("npm", ["pack", dir, "--json", "--ignore-scripts", "--pack-destination", W], { env })).stdout);
  packs[JSON.parse(fs.readFileSync(join(dir, "package.json"))).name] = { filename, manifest: { ...JSON.parse(fs.readFileSync(join(dir, "package.json"))), dist: { integrity, shasum, tarball: `${origin}/${filename}` } } }; };
const server = http.createServer((q, s) => { const path = decodeURIComponent(q.url.slice(1)), p = packs[path]; asked.push(path);
  if (p) return s.end(JSON.stringify({ name: path, "dist-tags": { latest: p.manifest.version }, versions: { [p.manifest.version]: p.manifest } }));
  if (Object.values(packs).some((x) => x.filename === path)) return s.end(fs.readFileSync(inW(path))); s.writeHead(404).end("{}"); });
await new Promise((r) => server.listen(0, "127.0.0.1", r)); origin = `http://127.0.0.1:${server.address().port}`;
await add(join(TREE, "packages/runtime")); if (light) for (const p of ["playwright", "playwright-core"]) await add(join(TREE, "node_modules", p));
fs.writeFileSync(inW("user"), light ? `registry=${origin}/\n` : `@daedlo:registry=${origin}/\n`);
const V = packs["@daedlo/runtime"].manifest.version;
await run("cargo", ["package", "--no-verify", "--allow-dirty", "--locked", "--manifest-path", join(TREE, "crates/daedlo-engine/Cargo.toml"), "--target-dir", inW("target")], { env });
const crate = inW(`target/package/daedlo-engine-${V}.crate`), crates = inW("crates");
await run("cargo", ["vendor", "--locked", "--versioned-dirs", crates], { cwd: TREE, env }); execFileSync("tar", ["-xzf", crate, "-C", crates]);
fs.writeFileSync(join(crates, `daedlo-engine-${V}/.cargo-checksum.json`), JSON.stringify({ files: {}, package: createHash("sha256").update(fs.readFileSync(crate)).digest("hex") }));
fs.mkdirSync(inW(".cargo")); fs.writeFileSync(inW(".cargo/config.toml"), `[source.crates-io]\nreplace-with = "folder"\n[source.folder]\ndirectory = ${JSON.stringify(crates)}\n`);
say(`packed from this commit: @daedlo/runtime and daedlo-engine ${V}, node ${process.version}, npm ${(await run("npm", ["-v"])).stdout.trim()}`);
// The owner: two lines, two lock files, one commit
const own = inW("owner"), git = (...a) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...a], { encoding: "utf8" });
fs.cpSync(join(TREE, "try/reading-list"), own, { recursive: true });
const change = (file, a, b) => { const p = join(own, D, file), s = fs.readFileSync(p, "utf8"), n = s.replace(a, b); if (n === s) throw Error("not found: " + file); fs.writeFileSync(p, n); };
change("package.json", /"file:[^"]+"/, `"${V}"`); change("engine/Cargo.toml", /daedlo-engine = \{[^}]*\}/, `daedlo-engine = "=${V}"`);
await run("npm", ["install", "--package-lock-only", "--workspaces=false", "--ignore-scripts"], { cwd: join(own, D), env });
await run("cargo", ["+1.96.0", "generate-lockfile"], { cwd: join(own, D, "engine"), env });
git("init", "-q", own); git("-C", own, "add", "-A"); git("-C", own, "commit", "-qm", "Name Daedlo by version");
say("the owner's commit:", git("-C", own, "ls-files").trim().split("\n").join(", "));
say("a path of a computer in it:", /\/Users\/|\/home\/|\/private\/|"file:|path = "/.test(git("-C", own, "grep", "-h", "", "HEAD")) ? "YES" : "no");
// The colleague
const mine = inW("colleague"); git("clone", "-q", own, mine); asked = []; env.NPM_CONFIG_CACHE = inW("npm-cache-2"); let ended, log = "", child;
try {
  await seconds("npm ci", () => run("npm", ["ci", "--prefix", D, "--workspaces=false", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: mine, env }));
  say("  asked for Daedlo's own:", asked.join(", "));
  const { packages } = JSON.parse(fs.readFileSync(join(mine, D, "package-lock.json"))); for (const [k, v] of Object.entries(packages)) if (k) say(`  installed ${k.replace("node_modules/", "")} ${v.version} from ${new URL(v.resolved).hostname}`);
  if (light) { say("the light part ends here"); }
  else {
    await seconds("the browser", () => run("node", [`${D}/node_modules/playwright/cli.js`, "install", "chromium"], { cwd: mine, env, maxBuffer: 1e8 }));
    await seconds("cargo build --locked", () => run("cargo", ["+1.96.0", "build", "--locked", "--manifest-path", `${D}/engine/Cargo.toml`, "--target-dir", `${D}/target`], { cwd: mine, env, maxBuffer: 1e8 }));
    fs.mkdirSync(join(mine, D, "reports"));
    child = spawn(`${D}/node_modules/.bin/daedlo`, ["--project", `${D}/project.mjs`, "--port", "4313", "--report", `${D}/reports/try.json`], { cwd: mine, env, stdio: ["ignore", "pipe", "pipe"] });
    for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { log += d; }); child.on("close", (c) => { ended = c; });
    for (let n = 0; n < 600 && !/Daedlo monitor: /.test(log) && ended === undefined; n++) await wait(100);
    if (ended !== undefined || !/Daedlo monitor: /.test(log)) throw Error("Daedlo didn't start: " + log);
    for (const flow of ["add_book", "refuse_duplicate"]) { const r = await run("node", [`${D}/flow.mjs`, "http://127.0.0.1:4313", flow], { cwd: mine, env }).catch((e) => e); say(`  ${flow}: ${(r.stdout || r.message).replace(/\s+/g, " ").slice(0, 260)}`); }
  }
} finally {
  if (child && ended === undefined) child.kill("SIGINT"); for (let n = 0; child && n < 200 && ended === undefined; n++) await wait(100);
  if (child && ended === undefined) { child.kill("SIGKILL"); say("Daedlo did not stop by itself"); } server.closeAllConnections(); server.close();
}
if (!light) say(`Daedlo ended with ${ended}; report written: ${fs.existsSync(join(mine, D, "reports/try.json"))}`);
