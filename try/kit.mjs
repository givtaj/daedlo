// Build the bundle, tools and public kit once from the frozen commit, the way CI
// builds them (.github/workflows/ci.yml), and record their identity.
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const { W, K, F } = process.env;
const load = (path) => import(pathToFileURL(join(W, path)).href);
const { buildBundle } = await load("scripts/release/build.mjs");
const { buildToolsArchive } = await load("scripts/release/tools.mjs");
const { buildPublicKit } = await load("scripts/release/public-kit.mjs");
const sha256 = async (path) =>
  createHash("sha256").update(await fs.readFile(path)).digest("hex");

const bundle = await buildBundle({
  repoRoot: W,
  output: join(K, "bundle"),
  allowDirty: false,
});
const tools = await buildToolsArchive({
  repoRoot: W,
  output: join(K, "tools"),
  allowDirty: false,
});
const kit = await buildPublicKit({
  repoRoot: W,
  bundle: join(K, "bundle"),
  tools: join(K, "tools"),
  output: join(K, "kit"),
  expectedManifestSha256: bundle.manifestSha256,
  expectedToolsSha256: tools.sha256,
});
if (kit.source.commit !== F || kit.source.dirty !== false)
  throw Error(
    `The kit's source is ${kit.source.commit} (dirty: ${kit.source.dirty}), not the clean frozen ${F}`,
  );

const identity = {
  version: kit.version,
  source: kit.source,
  manifestSha256: bundle.manifestSha256,
  artifacts: kit.bundle.artifacts,
  tools: { archive: tools.archivePath, sha256: tools.sha256 },
  kit: {
    dir: join(K, "kit"),
    archive: kit.archive,
    releaseJsonSha256: await sha256(join(K, "kit", "release.json")),
    sha256sumsSha256: await sha256(join(K, "kit", "SHA256SUMS")),
  },
};
await fs.writeFile(
  join(K, "identity.json"),
  JSON.stringify(identity, null, 2) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify(identity, null, 2));
