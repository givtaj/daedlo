// The exact installed tools and native startup gate, run the way CI runs it,
// against the frozen bundle and tools.
import fs from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const { W, K, O } = process.env;
const { runReleaseAcceptance } = await import(
  pathToFileURL(join(W, "tests/release-acceptance.mjs")).href
);
const identity = JSON.parse(
  await fs.readFile(join(K, "identity.json"), "utf8"),
);
await runReleaseAcceptance({
  bundle: join(K, "bundle"),
  toolsArchive: identity.tools.archive,
  expectedToolsSha256: identity.tools.sha256,
  expectedManifestSha256: identity.manifestSha256,
  output: join(O, "native-acceptance"),
});
console.log("Installed native acceptance passed");
