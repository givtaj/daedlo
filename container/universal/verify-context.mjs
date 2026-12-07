import fs from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export async function verifyContainerContext(root) {
  const manifestBytes = await fs.readFile(join(root, "CONTEXT.json"));
  if (manifestBytes.length > 4 * 1024 * 1024)
    throw Error("Context manifest is too large.");
  const manifest = JSON.parse(manifestBytes);
  if (!Array.isArray(manifest.files) || manifest.files.length > 10000)
    throw Error("Invalid context manifest.");
  const expected = new Map();
  for (const entry of manifest.files) {
    if (
      typeof entry.path !== "string" ||
      !/^[A-Za-z0-9_.\/-]+$/.test(entry.path) ||
      entry.path.split("/").some((p) => !p || p === "." || p === "..") ||
      ["CONTEXT.json", "CONTEXT.sha256"].includes(entry.path) ||
      expected.has(entry.path) ||
      !Number.isSafeInteger(entry.bytes) ||
      entry.bytes < 0 ||
      !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      ![0o644, 0o755].includes(entry.mode)
    )
      throw Error("Invalid context file record.");
    expected.set(entry.path, entry);
  }
  expected.set("CONTEXT.json", {
    bytes: manifestBytes.length,
    sha256: hash(manifestBytes),
    mode: 0o644,
  });
  const checksums = await fs.readFile(join(root, "CONTEXT.sha256"), "utf8");
  const expectedSums = [...expected]
    .map(([path, e]) => `${e.sha256}  ${path}`)
    .sort();
  if (
    JSON.stringify(checksums.trimEnd().split("\n").sort()) !==
    JSON.stringify(expectedSums)
  )
    throw Error("Context checksum inventory differs.");
  const seen = new Set();
  async function walk(relative = "") {
    for (const name of await fs.readdir(join(root, relative))) {
      const path = relative ? `${relative}/${name}` : name;
      const stat = await fs.lstat(join(root, path));
      if (stat.isSymbolicLink()) throw Error("Context links are forbidden.");
      if (stat.isDirectory()) {
        if (![...expected.keys()].some((p) => p.startsWith(path + "/")))
          throw Error("Unexpected context directory.");
        await walk(path);
        continue;
      }
      if (!stat.isFile()) throw Error("Nonregular context input.");
      if (path === "CONTEXT.sha256") continue;
      const entry = expected.get(path);
      if (
        !entry ||
        stat.size !== entry.bytes ||
        (stat.mode & 0o7777) !== entry.mode ||
        hash(await fs.readFile(join(root, path))) !== entry.sha256
      )
        throw Error(`Context integrity mismatch: ${path}`);
      seen.add(path);
    }
  }
  await walk();
  if (seen.size !== expected.size) throw Error("Missing context input.");
  return manifest;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await verifyContainerContext(resolve(process.argv[2] ?? "."));
