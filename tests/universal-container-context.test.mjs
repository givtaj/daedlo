import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const verifierUrl = new URL(
  "../container/universal/verify-context.mjs",
  import.meta.url,
);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function fixture(t) {
  let module;
  try {
    await fs.access(verifierUrl);
    module = await import(verifierUrl);
  } catch (error) {
    if (error.code === "ENOENT") {
      t.skip("Setup only: context verifier has not been implemented yet");
      return null;
    }
    throw error;
  }
  assert.equal(typeof module.verifyContainerContext, "function");
  const root = await fs.mkdtemp(join(tmpdir(), "universal-context-"));
  t.after(() => fs.rm(root, { recursive: true }));
  const files = [];
  for (const [path, content, mode] of [
    ["package.json", '{"name":"context-fixture"}\n', 0o644],
    [
      "packages/runtime/src/index.mjs",
      'export const value = "fixture";\n',
      0o644,
    ],
    [
      "container/universal/entrypoint.mjs",
      "#!/usr/bin/env node\nprocess.exit(0);\n",
      0o755,
    ],
  ]) {
    const bytes = Buffer.from(content);
    await fs.mkdir(dirname(join(root, path)), { recursive: true });
    await fs.writeFile(join(root, path), bytes, { flag: "wx", mode });
    await fs.chmod(join(root, path), mode);
    files.push({ path, bytes: bytes.length, sha256: hash(bytes), mode });
  }
  const manifest = {
    schemaVersion: 1,
    kind: "daedlo-universal-container-context",
    source: {
      commit: "a".repeat(40),
      dirty: false,
      treeSha256: "b".repeat(64),
    },
    universal: { version: "0.1.0-alpha.6", sha256: "c".repeat(64) },
    files,
  };
  async function seal() {
    const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
    await fs.writeFile(join(root, "CONTEXT.json"), bytes, { mode: 0o644 });
    await fs.writeFile(
      join(root, "CONTEXT.sha256"),
      [...manifest.files, { path: "CONTEXT.json", sha256: hash(bytes) }]
        .map((entry) => `${entry.sha256}  ${entry.path}\n`)
        .join(""),
      { mode: 0o644 },
    );
  }
  await seal();
  return {
    root,
    manifest,
    seal,
    verify: () => module.verifyContainerContext(root),
  };
}

async function snapshot(root) {
  const rows = [];
  async function visit(path, relative) {
    const stat = await fs.lstat(path);
    rows.push({
      path: relative,
      mode: stat.mode,
      inode: stat.ino,
      modified: stat.mtimeMs,
      ...(stat.isFile() ? { sha256: hash(await fs.readFile(path)) } : {}),
    });
    if (stat.isDirectory()) {
      for (const name of (await fs.readdir(path)).sort())
        await visit(join(path, name), join(relative, name));
    }
  }
  await visit(root, ".");
  return rows;
}

test("bounded container context verifies its exact files without changing input", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  const before = await snapshot(f.root);
  await f.verify();
  assert.deepEqual(await snapshot(f.root), before);
});

test("container context refuses modified listed bytes and retains them for inspection", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  const path = join(f.root, "packages/runtime/src/index.mjs");
  await fs.writeFile(path, 'export const value = "changed";\n');
  const before = await snapshot(f.root);
  await assert.rejects(f.verify, "Changed source must never pass verification");
  assert.deepEqual(await snapshot(f.root), before);
});

test("container context refuses a missing listed file", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  await fs.unlink(join(f.root, "package.json"));
  await assert.rejects(f.verify);
});

test("container context refuses unlisted files that a directory COPY would otherwise ship", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  const injected = join(f.root, "packages/runtime/private.json");
  await fs.writeFile(injected, '{"unexpected":"retained"}\n', { flag: "wx" });
  const before = await snapshot(f.root);
  await assert.rejects(
    f.verify,
    "Checksumming listed files alone is insufficient",
  );
  assert.deepEqual(await snapshot(f.root), before);
});

test("container context refuses a listed file symlink even when its bytes match", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  const root = await fs.mkdtemp(join(tmpdir(), "universal-context-link-"));
  t.after(() => fs.rm(root, { recursive: true }));
  const file = join(f.root, "package.json"),
    target = join(root, "package.json");
  await fs.copyFile(file, target);
  await fs.unlink(file);
  await fs.symlink(target, file);
  await assert.rejects(f.verify, "The build must not follow a source link");
  assert.ok((await fs.lstat(file)).isSymbolicLink());
});

test("container context refuses a directory symlink even when all listed content matches", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  const root = await fs.mkdtemp(join(tmpdir(), "universal-context-directory-"));
  t.after(() => fs.rm(root, { recursive: true }));
  const directory = join(f.root, "packages/runtime"),
    target = join(root, "runtime");
  await fs.rename(directory, target);
  await fs.symlink(target, directory);
  await assert.rejects(
    f.verify,
    "Matching child bytes do not authorize directory links",
  );
  assert.ok((await fs.lstat(directory)).isSymbolicLink());
});

test("container context refuses duplicate manifest paths with matching checksums", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  f.manifest.files.push({ ...f.manifest.files[0] });
  await f.seal();
  await assert.rejects(f.verify);
});

test("container context refuses unsafe or noncanonical manifest paths", async (t) => {
  for (const path of [
    "../package.json",
    "/package.json",
    "./package.json",
    "packages//runtime/src/index.mjs",
    "packages/runtime/../runtime/src/index.mjs",
    "packages\\runtime\\src\\index.mjs",
    "package.json\nextra",
    "package.json\u0000extra",
    "CONTEXT.json",
    "CONTEXT.sha256",
  ]) {
    await t.test(JSON.stringify(path), async (child) => {
      const f = await fixture(child);
      if (!f) return;
      f.manifest.files[0].path = path;
      await f.seal();
      await assert.rejects(f.verify);
    });
  }
});

test("container context checks declared byte size independently of its hash", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  f.manifest.files[0].bytes += 1;
  await f.seal();
  await assert.rejects(f.verify);
});

test("container context refuses changed executable permissions", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  await fs.chmod(join(f.root, "package.json"), 0o755);
  await assert.rejects(f.verify);
});

test("container context refuses special permission bits absent from its receipt", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  const path = join(f.root, "container/universal/entrypoint.mjs");
  await fs.chmod(path, 0o4755);
  if (((await fs.lstat(path)).mode & 0o7777) !== 0o4755) {
    t.skip(
      "This filesystem does not retain the requested special permission bit",
    );
    return;
  }
  await assert.rejects(
    f.verify,
    "An unrecorded setuid bit must not enter an image",
  );
});

test("container context refuses unsupported permissions recorded in its manifest", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  f.manifest.files[0].mode = 0o777;
  await fs.chmod(join(f.root, "package.json"), 0o777);
  await f.seal();
  await assert.rejects(f.verify);
});

test("container context verifies its checksum inventory and manifest digest", async (t) => {
  for (const mutation of ["manifest", "missing", "unexpected", "duplicate"]) {
    await t.test(mutation, async (child) => {
      const f = await fixture(child);
      if (!f) return;
      const path = join(f.root, "CONTEXT.sha256");
      let text = await fs.readFile(path, "utf8");
      if (mutation === "manifest") {
        f.manifest.source.commit = "d".repeat(40);
        await fs.writeFile(
          join(f.root, "CONTEXT.json"),
          JSON.stringify(f.manifest) + "\n",
        );
      } else if (mutation === "missing") {
        text = text.split("\n").slice(1).join("\n");
      } else if (mutation === "unexpected") {
        text += `${"e".repeat(64)}  unexpected.txt\n`;
      } else {
        text += text.split("\n")[0] + "\n";
      }
      if (mutation !== "manifest") await fs.writeFile(path, text);
      await assert.rejects(f.verify);
    });
  }
});
