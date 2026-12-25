// Rehearse alpha.14's promotion on this Mac with the publisher's own code.
//   node rehearse-promotion.mjs <publisher worktree> <release folder> <older kits folder> <new output folder>
// Real: the publisher code and website at the worktree's HEAD, the three alpha.14 release files, the twelve
// older kits. Not real: the signing key (made here, thrown away), the live feed (signed here with that key)
// and the network (answers below; anything else throws). Nothing leaves this Mac.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash, generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [tree, release, older, out] = process.argv.slice(2);
assert.ok(tree && release && older && out);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
fs.mkdirSync(out);
const base = fs.realpathSync(out);
const head = execFileSync("git", ["-C", tree, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
assert.equal(execFileSync("git", ["-C", tree, "status", "--porcelain"], { encoding: "utf8" }), "", "the worktree is not clean");
const source = join(base, "source");
fs.mkdirSync(source);
execFileSync("bash", ["-c", 'git -C "$1" archive "$2" website docs/update-trust scripts package.json | tar -x -C "$3"', "-", tree, head, source]);

const lib = (name) => import(pathToFileURL(join(source, "scripts/release", name)).href);
const { PRODUCTION_RENEWAL_POLICY, verifyNinjaRenewal } = await lib("ninja-renew.mjs");
const { prepareNinjaPromotion } = await lib("ninja-promotion.mjs");
const { publishNinjaCatalog } = await lib("ninja-publisher.mjs");

const keyId = fs.readdirSync(join(source, "docs/update-trust")).filter((n) => n.endsWith(".pem"));
assert.equal(keyId.length, 1);
const KEY = keyId[0].slice(0, -4);
const pair = generateKeyPairSync("ed25519");
const pem = Buffer.from(pair.publicKey.export({ type: "spki", format: "pem" }));
fs.writeFileSync(join(source, "docs/update-trust", keyId[0]), pem);
const privateKeyPath = join(base, "throwaway-key.pem");
fs.writeFileSync(privateKeyPath, pair.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });

const policy = structuredClone(PRODUCTION_RENEWAL_POLICY);
policy.publicKeyPemSha256 = sha(pem);
const VERSION = "0.1.4-alpha.14";
const names = [`daedlo-${VERSION}.zip`, "release.json", "SHA256SUMS"];
const files = Object.fromEntries(names.map((name) => [name, fs.readFileSync(join(release, name))]));
for (const name of names) {
  assert.equal(files[name].length, policy.assets[VERSION][name].bytes, `${name}: size differs from the pin`);
  assert.equal(sha(files[name]), policy.assets[VERSION][name].sha256, `${name}: digest differs from the pin`);
}
const olderVersions = Object.keys(policy.assets).filter((v) => v !== VERSION);
assert.equal(olderVersions.length, 12);
for (const v of olderVersions)
  for (const [name, pin] of Object.entries(policy.assets[v]))
    assert.equal(sha(fs.readFileSync(join(older, v, name))), pin.sha256, `${v}/${name}`);

// The feed before the promotion: every release up to alpha.13, signed with the throwaway key.
const ORIGIN = "https://daedlo.com", FEED = `${ORIGIN}/updates/preview.json`, now = Date.now();
const num = (v) => Number(v.split(".").at(-1));
const before = olderVersions.filter((v) => v.startsWith("0.1.4-")).sort((a, b) => num(a) - num(b));
const contracts = { ...policy.releaseContracts["0.1.4-alpha.13"], manager: 1 };
const releaseContracts = structuredClone(policy.releaseContracts);
delete releaseContracts[VERSION];
await publishNinjaCatalog({
  schemaVersion: 1, publisher: "daedlo", keyId: KEY, privateKeyPath, generation: 1,
  issuedAt: new Date(now - 86400000).toISOString(), expiresAt: new Date(now + 5 * 86400000).toISOString(),
  origin: ORIGIN, catalogUrl: FEED, notesUrl: `${ORIGIN}/updates.html`, channel: "preview",
  platforms: [{ os: "darwin", arch: "arm64" }], contracts, releaseContracts,
  kitDirectories: before.map((v) => fs.realpathSync(join(older, v))), output: join(base, "baseline"),
}, { now });
const feed = fs.readFileSync(join(base, "baseline/preview.json"));
const checkpointPath = join(base, "baseline/preview.json");

const API = "https://api.github.com/repos/givtaj/daedlo", tag = `v${VERSION}`;
const F = policy.alpha14Promotion.sourceCommit;
const requests = [];
function network(served) {
  const ok = (body) => new Response(body, { headers: { "content-length": String(Buffer.byteLength(body)), date: new Date().toUTCString() } });
  const json = (value) => ok(JSON.stringify(value));
  return async (url) => {
    requests.push(url);
    if (url === FEED) return ok(feed);
    if (url === API) return json({ id: 1391092739, full_name: "givtaj/daedlo" });
    if (url === `${API}/releases?per_page=100&page=1`)
      return json([{ id: 7, tag_name: tag, target_commitish: F, draft: false, prerelease: true }]);
    if (url === `${API}/git/ref/tags/${tag}`) return json({ ref: `refs/tags/${tag}`, object: { type: "commit", sha: F } });
    if (url === `${API}/releases/7/assets?per_page=100&page=1`)
      return json(names.map((name, i) => ({ id: i + 1, name, state: "uploaded", size: served[name].length })));
    const asset = url.match(/\/releases\/assets\/([123])$/);
    if (asset) return new Response(null, { status: 302, headers: { location: `https://release-assets.githubusercontent.com/${asset[1]}` } });
    const file = url.match(/^https:\/\/release-assets\.githubusercontent\.com\/([123])$/);
    if (file) return ok(served[names[file[1] - 1]]);
    const old = url.match(/^https:\/\/daedlo\.com\/downloads\/([^/]+)\/([^/]+)$/);
    if (old && olderVersions.includes(old[1])) return ok(fs.readFileSync(join(older, old[1], old[2])));
    throw Error(`unexpected request ${url}`);
  };
}
const deps = (served) => ({ policy, token: "rehearsal", sourceRoot: source, fetchImpl: network(served) });
const run = (name, served, options = { promoteAlpha14: true }) =>
  prepareNinjaPromotion({ privateKeyPath, output: join(base, name), checkpointPath, ...options }, deps(served));

// Must refuse: one changed byte in the ZIP, and an older promotion.
const bad = Buffer.from(files[names[0]]); bad[1000] ^= 1;
await assert.rejects(run("refused-byte", { ...files, [names[0]]: bad }), /asset integrity mismatch/);
await assert.rejects(run("refused-old", files, { promoteAlpha13: true }), /Promotion|release/);
console.log("PASS refused: a changed byte in the ZIP, and alpha.13's old promotion");
assert.ok(!fs.existsSync(join(base, "refused-byte")));

requests.length = 0;
const result = await run("renewal", files);
assert.equal(result.status, "PREPARED");
const verified = await verifyNinjaRenewal({ output: join(base, "renewal") }, deps(files));
assert.equal(verified.status, "PASS");
const after = JSON.parse(fs.readFileSync(join(base, "renewal/signed/preview.json"), "utf8")).signed;
const prior = JSON.parse(feed).signed;
assert.equal(after.generation, 2);
assert.deepEqual(after.releases.map((r) => r.version).sort((a, b) => num(a) - num(b)), [...before, VERSION]);
for (const entry of prior.releases)
  assert.deepEqual(after.releases.find((r) => r.version === entry.version), entry, `${entry.version} changed`);
console.log(`PASS promoted at ${head.slice(0, 8)}: generation 1 -> 2, ${before.length} earlier entries unchanged, alpha.14 added`);
console.log(`new entry ${JSON.stringify(after.releases.find((r) => r.version === VERSION))}`);
for (const v of olderVersions)
  for (const name of Object.keys(policy.assets[v]))
    assert.equal(sha(fs.readFileSync(join(base, "renewal/site/public/downloads", v, name))), policy.assets[v][name].sha256);
for (const name of names)
  assert.ok(fs.readFileSync(join(base, "renewal/site/public/downloads", VERSION, name)).equals(files[name]));
console.log(`PASS the staged site serves all ${olderVersions.length} older kits and alpha.14 with their pinned bytes`);
console.log(`requests: ${new Set(requests.map((u) => new URL(u).host)).size} hosts, all answered here; site ${result.sitePath}`);
