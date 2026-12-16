import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readArchive } from "../scripts/release/public-kit.mjs";

test("standalone recorder archives bind every member to the committed recorder and shared runtime", async (t) => {
  const dir = await fs.mkdtemp(join(tmpdir(), "recorder-pack-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const source = join(dir, "source");
  await fs.cp(
    new URL("../scripts/release/", import.meta.url),
    join(source, "scripts/release"),
    { recursive: true },
  );
  const recorder = join(source, "packages/universal-runtime");
  await fs.cp(
    new URL("../packages/universal-runtime/", import.meta.url),
    recorder,
    { recursive: true },
  );
  // Git keeps one runtime. The recorder package holds only its own metadata
  // and ships the shared runtime source.
  await assert.rejects(fs.stat(join(recorder, "src")), { code: "ENOENT" });
  const shared = join(source, "packages/runtime");
  await fs.cp(
    new URL("../packages/runtime/src/", import.meta.url),
    join(shared, "src"),
    {
      recursive: true,
    },
  );
  const git = (...args) =>
    execFileSync("git", args, { cwd: source, encoding: "utf8" }).trim();
  git("init", "--quiet");
  git(
    "add",
    "packages/universal-runtime",
    "packages/runtime",
    "scripts/release",
  );
  git(
    "-c",
    "user.name=Daedlo",
    "-c",
    "user.email=27139265+givtaj@users.noreply.github.com",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "--quiet",
    "-m",
    "Record packing inputs",
  );

  const pack = (output) =>
    spawnSync(
      process.execPath,
      ["scripts/release/universal.mjs", "--recorder-only", "--output", output],
      { cwd: source, encoding: "utf8" },
    );
  const output = join(dir, "candidate");
  const first = pack(output);
  assert.equal(
    first.status,
    0,
    "The standalone recorder must pack without the workspace or full kit: " +
      first.stderr,
  );
  const receipt = JSON.parse(
    await fs.readFile(join(output, "UNIVERSAL_RUNTIME_VERIFICATION.json")),
  );
  const { name, version } = JSON.parse(
    await fs.readFile(join(recorder, "package.json")),
  );
  assert.equal(receipt.name, name);
  assert.equal(receipt.version, version);
  assert.equal(receipt.sourceCommit, git("rev-parse", "HEAD"));
  const bytes = await fs.readFile(join(output, receipt.archive.file));
  const hash = (data) => createHash("sha256").update(data).digest("hex");
  assert.equal(receipt.archive.sha256, hash(bytes));
  assert.equal(receipt.archive.bytes, bytes.length);
  const archive = readArchive(bytes, "package");
  assert.deepEqual(
    receipt.files.map((f) => f.file).sort(),
    [...archive.keys()].sort(),
  );
  assert.ok(
    receipt.files.some(({ file }) => file === "src/capabilities.json"),
    "The recorder must advertise the shared runtime's journal capability",
  );
  for (const { file, bytes: size, sha256 } of receipt.files) {
    const member = archive.get(file).bytes;
    const origin = file.startsWith("src/") ? shared : recorder;
    assert.deepEqual(member, await fs.readFile(join(origin, file)));
    assert.equal(member.length, size);
    assert.equal(hash(member), sha256);
  }
  // The package installs only `daedlo-universal-runtime`. Its help must name
  // that command, not the basic runtime's `daedlo`, which is absent here.
  const installed = join(dir, "installed");
  for (const [file, member] of archive) {
    await fs.mkdir(dirname(join(installed, file)), { recursive: true });
    await fs.writeFile(join(installed, file), member.bytes);
  }
  const help = spawnSync(
    process.execPath,
    [join(installed, "src/cli.mjs"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(help.status, 0, help.stderr);
  assert.match(
    help.stdout,
    /^daedlo-universal-runtime --project PATH /,
    "Recorder help must name its installed command",
  );
  assert.doesNotMatch(help.stdout, /^daedlo --project/m);
  assert.notEqual(pack(output).status, 0, "Existing output must be preserved");
  assert.equal(
    hash(await fs.readFile(join(output, receipt.archive.file))),
    receipt.archive.sha256,
  );
  await fs.appendFile(join(shared, "src/cli.mjs"), "\n// Uncommitted change\n");
  const dirtyOutput = join(dir, "dirty");
  const dirty = pack(dirtyOutput);
  assert.notEqual(dirty.status, 0);
  assert.match(dirty.stderr, /committed|clean/i);
  await assert.rejects(fs.stat(dirtyOutput), { code: "ENOENT" });
});

test("the frozen kit build names its tag when the checkout holds a newer recorder", async (t) => {
  const dir = await fs.mkdtemp(join(tmpdir(), "universal-kit-refusal-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const root = fileURLToPath(new URL("../", import.meta.url));
  const { version } = JSON.parse(
    await fs.readFile(
      join(root, "packages/universal-runtime/package.json"),
      "utf8",
    ),
  );
  // The published alpha.7 kit bundles recorder alpha.6. This checkout packs a
  // newer recorder from the shared runtime, so the kit is rebuilt from its tag.
  assert.notEqual(version, "0.1.0-alpha.6");
  const output = join(dir, "kit");
  const result = spawnSync(
    process.execPath,
    ["scripts/release/universal.mjs", "--output", output],
    { cwd: root, encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /universal-v0\.1\.0-alpha\.7/,
    "Name the tag that reproduces the published kit",
  );
  assert.match(result.stderr, /--recorder-only/);
  assert.match(result.stderr, new RegExp(version.replaceAll(".", "\\.")));
  assert.doesNotMatch(result.stderr, /AssertionError/);
  await assert.rejects(fs.stat(output), { code: "ENOENT" });
});
