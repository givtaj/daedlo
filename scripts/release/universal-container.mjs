import fs from "node:fs/promises";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { sourceSnapshot } from "./build.mjs";
import { buildUniversalArchive } from "./universal.mjs";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export async function prepareUniversalContainer({
  repoRoot,
  output,
  allowDirty = false,
}) {
  repoRoot = resolve(repoRoot);
  output = resolve(output);
  const before = await sourceSnapshot(repoRoot);
  if (before.source.dirty && !allowDirty)
    throw Error(
      "Container inputs require clean source; explicit candidates may use --allow-dirty.",
    );
  await fs.mkdir(output); // Never reuse or remove an existing context or package.
  const packages = join(output, "packages");
  const archive = await buildUniversalArchive({
    repoRoot,
    output: packages,
    allowDirty,
  });
  const after = await sourceSnapshot(repoRoot);
  if (JSON.stringify(before.source) !== JSON.stringify(after.source))
    throw Error(
      "Source changed during container preparation; retain partial output.",
    );
  const context = join(output, "context");
  await fs.mkdir(context);
  const runtimePackage = JSON.parse(
    before.files.find((file) => file.path === "packages/runtime/package.json")
      .bytes,
  );
  const runtimeFiles = ["package.json", ...runtimePackage.files];
  const selected = before.files.filter(
    ({ path }) =>
      [
        "package.json",
        "package-lock.json",
        "Cargo.toml",
        "Cargo.lock",
        "LICENSE",
        "THIRD_PARTY_NOTICES.md",
        "tests/universal-container-context.test.mjs",
      ].includes(path) ||
      (path.startsWith("packages/runtime/") &&
        runtimeFiles.some(
          (file) =>
            path === `packages/runtime/${file}` ||
            path.startsWith(`packages/runtime/${file}/`),
        )) ||
      [
        "crates/daedlo-engine/",
        "examples/notebook-engine/",
        "examples/notebook/",
        "licenses/",
        "container/universal/",
        "tests/fixtures/r6/",
      ].some((prefix) => path.startsWith(prefix)),
  );
  const tracked = new Set(
    execFileSync("git", ["ls-files", "-z"], {
      cwd: repoRoot,
      encoding: "utf8",
    }).split("\0"),
  );
  const newInputs = new Set([
    "container/universal/Dockerfile",
    "container/universal/entrypoint.mjs",
    "container/universal/ownership.mjs",
    "container/universal/ownership-guard.mjs",
    "container/universal/paths.mjs",
    "container/universal/healthcheck.mjs",
    "container/universal/verify-context.mjs",
    "container/universal/compose.yaml",
    "tests/fixtures/r6/acceptance.mjs",
    "tests/fixtures/r6/runner.mjs",
    "tests/fixtures/r6/ownership-fault.mjs",
    "tests/universal-container-context.test.mjs",
  ]);
  for (const file of selected)
    if (!tracked.has(file.path) && !newInputs.has(file.path))
      throw Error(`Unreviewed container input: ${file.path}`);
  for (const required of [
    "container/universal/Dockerfile",
    "container/universal/entrypoint.mjs",
    "container/universal/ownership.mjs",
  ]) {
    if (!selected.some((file) => file.path === required))
      throw Error(`Missing tracked container input: ${required}`);
  }
  const archiveBytes = await fs.readFile(archive.archivePath);
  if (hash(archiveBytes) !== archive.sha256)
    throw Error("Universal archive changed before context capture.");
  selected.push({ path: "universal.tgz", mode: 0o644, bytes: archiveBytes });
  const receipt = {
    schemaVersion: 1,
    kind: "daedlo-universal-container-context",
    source: before.source,
    universal: { version: archive.version, sha256: archive.sha256 },
    files: selected
      .map((file) => ({
        path: file.path,
        bytes: file.bytes.length,
        sha256: hash(file.bytes),
        mode: file.mode,
      }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
  selected.push({
    path: "CONTEXT.json",
    mode: 0o644,
    bytes: Buffer.from(JSON.stringify(receipt, null, 2) + "\n"),
  });
  for (const file of selected) {
    const dest = join(context, file.path);
    await fs.mkdir(dirname(dest), { recursive: true });
    await fs.writeFile(dest, file.bytes, { flag: "wx", mode: file.mode });
  }
  await fs.writeFile(
    join(context, "CONTEXT.sha256"),
    selected.map((file) => `${hash(file.bytes)}  ${file.path}\n`).join(""),
    { flag: "wx" },
  );
  return { context, receipt, archivePath: archive.archivePath };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [output, flag, ...extra] = process.argv.slice(2);
  if (!output || extra.length || (flag && flag !== "--allow-dirty"))
    throw Error(
      "Usage: node scripts/release/universal-container.mjs NEW_OUTPUT [--allow-dirty]",
    );
  const result = await prepareUniversalContainer({
    repoRoot: resolve(dirname(fileURLToPath(import.meta.url)), "../.."),
    output,
    allowDirty: flag === "--allow-dirty",
  });
  console.log(
    JSON.stringify(
      {
        context: result.context,
        source: result.receipt.source,
        universal: result.receipt.universal,
        archivePath: result.archivePath,
      },
      null,
      2,
    ),
  );
}
