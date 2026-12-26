import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Universal bundles a frozen snapshot of the release tools. Fixes made to
// scripts/release do not reach it, and it must not be edited in place: a
// change is a separate, reviewed re-vendoring with a new inventory. One guide
// differs from the commit that SOURCE.json names: two lines of
// docs/ninja-update.md have other words.
const tools = fileURLToPath(
  new URL("../packages/universal/vendor/tools/", import.meta.url),
);

async function listFiles(directory) {
  const files = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    assert.ok(
      entry.isDirectory() || entry.isFile(),
      "Unexpected vendored member type: " + relative(tools, path),
    );
    if (entry.isDirectory()) files.push(...(await listFiles(path)));
    else files.push(relative(tools, path).replaceAll("\\", "/"));
  }
  return files;
}

test("the vendored release tools match their frozen alpha.9 inventory byte for byte", async () => {
  const inventory = JSON.parse(
    await fs.readFile(join(tools, "SOURCE.json"), "utf8"),
  );
  assert.equal(inventory.kind, "browser-driver-release-tools");
  assert.equal(inventory.version, "0.1.4-alpha.9");
  assert.equal(
    inventory.source.commit,
    "3587be1cb084720656e1682ef46d8bc02cb2f93a",
  );
  assert.equal(inventory.source.dirty, false);
  assert.deepEqual(inventory.changedSinceSource, ["docs/ninja-update.md"]);
  const listed = inventory.files.map(({ file }) => file).sort();
  assert.deepEqual(
    (await listFiles(tools)).filter((file) => file !== "SOURCE.json").sort(),
    listed,
    "Vendored tools gained or lost a file without a new inventory",
  );
  for (const { file, bytes, sha256 } of inventory.files) {
    const contents = await fs.readFile(join(tools, file));
    assert.equal(contents.length, bytes, file);
    assert.equal(
      createHash("sha256").update(contents).digest("hex"),
      sha256,
      "Vendored tools are frozen; do not edit in place: " + file,
    );
  }
});
