// Check a published release from the outside, the way a new user and an updating user meet it.
//   SOURCE=<checkout of the release tag, with node_modules> RELEASE=<its three files> BASELINE=<the three files
//   of the release before it> FEED_BEFORE=<the feed before the promotion> OUT=<new folder> node live-check.mjs
// With ORIGIN=http://127.0.0.1:PORT, PUBLIC_KEY=<pem> and "rehearse" it checks a staged site, without the live upgrade.
// It reads the site and writes only into OUT. It stops at the first difference.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash, createPublicKey } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const rehearse = process.argv[2] === "rehearse";
const ORIGIN = process.env.ORIGIN ?? "https://daedlo.com";
assert.equal(rehearse, ORIGIN !== "https://daedlo.com");
const { SOURCE: W, RELEASE, BASELINE, FEED_BEFORE, OUT: E } = process.env;
assert.ok(W && RELEASE && BASELINE && FEED_BEFORE && E);
const VERSION = JSON.parse(fs.readFileSync(join(W, "packages/runtime/package.json"))).version;
const NEXT = Number(VERSION.split(".").at(-1)), PREV = NEXT - 1, PREVIOUS = `0.1.4-alpha.${PREV}`;
const KIT = `daedlo-${VERSION}`, FILES = [`${KIT}.zip`, "release.json", "SHA256SUMS"];
const literal = (text) => new RegExp(text.replaceAll(".", "\\."));
fs.mkdirSync(E);
const say = (line) => {
  const text = `${new Date().toTimeString().slice(0, 8)} ${line}`;
  console.log(text);
  fs.appendFileSync(join(E, "summary.txt"), text + "\n");
};
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const get = async (path) => {
  const response = await fetch(ORIGIN + path, { headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(60000) });
  assert.equal(response.status, 200, `${path}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};
const until = async (what, probe, ms = 60000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
    const value = await probe();
    if (value) return value;
  }
  throw Error(`timed out: ${what}`);
};
const expected = Object.fromEntries(FILES.map((name) => [name, fs.readFileSync(join(RELEASE, name))]));

try {
  // 1. The signed feed: this release last, the earlier entries as they were.
  const { verifyNinjaCatalog } = await import(pathToFileURL(join(W, "scripts/release/ninja-catalog.mjs")).href);
  const key = "daedlo-release-2026-10";
  const pem = fs.readFileSync(process.env.PUBLIC_KEY ?? join(W, "docs/update-trust", `${key}.pem`));
  const feed = await get("/updates/preview.json");
  verifyNinjaCatalog({ bytes: feed, trustedKeys: [{ id: key, publicKey: createPublicKey(pem) }], publisher: "daedlo" });
  const signed = JSON.parse(feed).signed;
  const before = JSON.parse(fs.readFileSync(FEED_BEFORE)).signed;
  assert.equal(before.releases.at(-1).version, PREVIOUS);
  assert.deepEqual(signed.releases.slice(0, -1), before.releases, "an earlier entry changed");
  const entry = signed.releases.at(-1);
  assert.equal(entry.version, VERSION);
  for (const [field, name] of [["kit", FILES[0]], ["metadata", FILES[1]], ["checksums", FILES[2]]])
    assert.deepEqual(entry[field], { url: `https://daedlo.com/downloads/${VERSION}/${name}`, bytes: expected[name].length, sha256: sha(expected[name]) });
  if (!rehearse) assert.ok(signed.generation > before.generation);
  say(`PASS feed: signature valid, generation ${signed.generation}, ${signed.releases.length} releases, the last is ${VERSION}; the ${before.releases.length} earlier entries are unchanged; expires ${signed.expiresAt}`);

  // 2. The three files from the site are the GitHub prerelease's.
  const pub = join(E, "public");
  fs.mkdirSync(pub);
  for (const name of FILES) {
    const bytes = await get(`/downloads/${VERSION}/${name}`);
    assert.ok(bytes.equals(expected[name]), `${name} differs from the tested file`);
    fs.writeFileSync(join(pub, name), bytes, { flag: "wx" });
  }
  if (!rehearse) {
    for (const name of FILES) {
      const response = await fetch(`https://github.com/givtaj/daedlo/releases/download/v${VERSION}/${name}`, { signal: AbortSignal.timeout(60000) });
      assert.equal(response.status, 200);
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(expected[name]), `the prerelease's ${name} differs from the tested file`);
    }
  }
  say(`PASS files: the site${rehearse ? "" : " and the GitHub prerelease"} serve${rehearse ? "s" : ""} the three tested files`);

  // 3. The pages name this release.
  const text = async (path) => (await get(path)).toString("utf8").replace(/\s+/g, " ");
  const home = await text("/"), install = await text("/install"), updates = await text("/updates");
  assert.match(home, literal(`Available now · ${VERSION}`));
  assert.ok(home.includes(`releases/tag/v${VERSION}`));
  assert.ok(install.includes(`downloads/${VERSION}/${FILES[0]}`) && install.includes(sha(expected[FILES[0]])));
  assert.match(updates, literal(`Current release: <strong>${VERSION}</strong>`));
  assert.match(updates, literal(`Upgrade from alpha.${PREV} to alpha.${NEXT}`));
  for (const page of [home, install]) assert.ok(!page.includes(`Available now · ${PREVIOUS}`));
  say(`PASS pages: the homepage, the install page and the update page name alpha.${NEXT}`);

  // 4. A new user: unpack the kit and run the install page's own commands, as published.
  const unescape = (html) => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const blocks = [...(await get("/install")).toString("utf8").matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => unescape(m[1]).trim());
  const at = blocks.indexOf(`cd ${KIT}`);
  assert.ok(at >= 0 && blocks[at + 1].includes("installed-tools"), "the install page's commands changed");
  execFileSync("unzip", ["-q", join(pub, FILES[0]), "-d", E]);
  const installed = execFileSync("bash", ["-c", blocks[at] + "\n" + blocks[at + 1]], { cwd: E, encoding: "utf8" });
  fs.writeFileSync(join(E, "install.log"), installed);
  assert.match(installed, /Tools archive digest verified\./);
  const kit = join(E, KIT), tools = join(kit, "installed-tools/node_modules/@daedlo/release-tools");
  say("PASS install: the page's own commands verified and installed the tools");

  // 5. The guide's integration steps with the kit's starter: runtime, crate, model.
  const qa = join(E, "integration");
  fs.mkdirSync(join(qa, "vendor"), { recursive: true });
  fs.mkdirSync(join(qa, "reports"));
  fs.writeFileSync(join(qa, "package.json"), '{ "private": true, "type": "module" }\n');
  const log = (name, command, args, options = {}) => {
    const out = execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024, ...options });
    fs.writeFileSync(join(E, name), out);
    return out;
  };
  log("runtime-install.log", "npm", ["--prefix", qa, "install", "--save-exact", "--ignore-scripts", "--no-audit", "--no-fund", join(kit, `bundle/daedlo-runtime-${VERSION}.tgz`)]);
  execFileSync("tar", ["-xzf", join(kit, `bundle/daedlo-engine-${VERSION}.crate`), "-C", join(qa, "vendor")]);
  fs.cpSync(join(tools, "examples/starter"), join(qa, "starter"), { recursive: true });
  const built = JSON.parse(log("model-build.log", "node", [join(qa, "starter/build-model.mjs"), "--crate", join(qa, `vendor/daedlo-engine-${VERSION}`), "--output", join(qa, "build")]));
  assert.equal(JSON.parse(fs.readFileSync(join(qa, "node_modules/@daedlo/runtime/package.json"))).version, VERSION);
  say(`PASS integration: runtime ${VERSION} installed and the starter's model built against the kit's crate`);

  // 6. One save and one refused save in the same launch, watched in the viewer, with --report.
  const report = join(qa, "reports/first.json");
  const cli = spawn(join(qa, "node_modules/.bin/daedlo"), ["--project", join(qa, "starter/project.mjs"), "--report", report], {
    env: { ...process.env, DAEDLO_STARTER_ENGINE: built.enginePath }, stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [cli.stdout, cli.stderr]) stream.on("data", (chunk) => (output += chunk));
  const ended = new Promise((resolve) => cli.once("exit", (code, signal) => resolve({ code, signal })));
  let browser;
  try {
    const viewer = (await until("the viewer's address", () => output.match(/Daedlo monitor: (http\S+)/)?.[1]));
    const { chromium } = createRequire(join(qa, "package.json"))("playwright");
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    await page.goto(viewer, { waitUntil: "domcontentloaded" });
    const status = () => page.evaluate(() => fetch("/status").then((r) => r.json()));
    const idle = () => until("an idle session", async () => { const s = await status(); return !s.driver.busy && s.driver.revision && s; });
    const command = async (body) => {
      const { driver } = await idle();
      return page.evaluate((value) => fetch("/command", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) }).then((r) => r.json()), { ...body, revision: driver.revision });
    };
    const app = (await idle()).frontend?.targetOrigin ?? output.match(/https?:\/\/127\.0\.0\.1:\d+/g).find((url) => !viewer.startsWith(url));
    const notes = async () => (await (await fetch(new URL("/api/notes", app))).json()).items;
    assert.deepEqual(await notes(), []);
    const saved = await command({ id: "save_example", recipe: true });
    assert.deepEqual([saved.execution, saved.outcome?.kind, saved.effect?.status], ["completed", "success", "saved"]);
    const stored = await notes();
    assert.equal(stored.length, 1);
    const pill = page.locator("#outcome-kind");
    await until("the save's label", async () => (await pill.innerText().catch(() => "")) === "Success");
    const edit = await command({ id: "edit", params: { text: "Pending draft", category: "plain" } });
    assert.equal(edit.outcome?.kind, "success");
    const refused = await command({ id: "save_example", recipe: true });
    assert.deepEqual([refused.execution, refused.effect?.status], ["rejected", "not_attempted"]);
    await until("the refusal's label", async () => (await pill.innerText().catch(() => "")) === "Refused");
    await page.screenshot({ path: join(E, "refused.png") });
    assert.deepEqual(await notes(), stored, "the refused save wrote something");
    await browser.close();
    browser = undefined;
    cli.kill("SIGINT");
    const end = await Promise.race([ended, new Promise((r) => setTimeout(() => r("timeout"), 30000))]);
    assert.deepEqual(end, { code: 0, signal: null }, "the CLI did not stop cleanly");
    const kept = JSON.parse(fs.readFileSync(report));
    const runs = kept.runs.map((run) => run.lastResult?.runId ?? run.runId);
    assert.deepEqual(runs, [saved.runId, edit.runId, refused.runId], "the report does not hold every run");
    assert.equal(kept.runsOmitted, 0);
    say("PASS two saves in one launch: the first was saved once, the second was refused, the viewer said Refused, nothing more was written, and the report kept all 3 runs");
  } finally {
    await browser?.close();
    if (cli.exitCode === null && cli.signalCode === null) cli.kill("SIGTERM");
    fs.writeFileSync(join(E, "cli.log"), output);
  }

  // 7. An updating user: the release before it, the live feed over HTTPS, then the way back.
  if (!rehearse) {
    const drill = spawn("node", ["tests/alpha4-upgrade-acceptance.mjs", `--alpha${NEXT}-upgrade`, "--production-https"], {
      cwd: W,
      env: {
        ...process.env,
        DAEDLO_UPGRADE_BASELINE: PREVIOUS,
        ALPHA4_LEGACY_KIT: BASELINE,
        ALPHA4_CANDIDATE_KIT: pub,
        ALPHA4_CANDIDATE_SHA256: sha(expected[FILES[0]]),
        ALPHA4_UPGRADE_OUTPUT: join(E, "drill"),
      },
      stdio: ["ignore", fs.openSync(join(E, "drill.log"), "wx"), fs.openSync(join(E, "drill-errors.log"), "wx")],
    });
    const code = await new Promise((resolve) => drill.once("exit", resolve));
    assert.equal(code, 0, "the live upgrade failed; see drill.log and drill-errors.log");
    const [name] = fs.readdirSync(join(E, "drill"));
    const result = JSON.parse(fs.readFileSync(join(E, "drill", name, "result.json")));
    assert.equal(result.status, "PASS");
    assert.equal(result.transport, "production-https");
    assert.ok(result.checks.every((check) => check.status === "PASS"));
    say(`PASS upgrade over the live feed from alpha.${PREV}, and back: ${result.checks.length} of ${result.checks.length} checkpoints`);
  }
  say(`RESULT PASS ${rehearse ? "rehearsal" : "live"} ${ORIGIN}`);
} catch (error) {
  say(`RESULT FAIL: ${error.message}`);
  fs.writeFileSync(join(E, "error.txt"), String(error.stack) + "\n" + (error.stderr ?? ""));
  process.exitCode = 1;
}
