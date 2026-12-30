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
// docs/ninja-update.md have other words. The package around the tools has an
// inventory of its own.
const universal = fileURLToPath(
  new URL("../packages/universal/", import.meta.url),
);

async function listFiles(root, directory = root) {
  const files = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    assert.ok(
      entry.isDirectory() || entry.isFile(),
      "Unexpected member type: " + relative(root, path),
    );
    if (entry.isDirectory()) files.push(...(await listFiles(root, path)));
    else files.push(relative(root, path).replaceAll("\\", "/"));
  }
  return files;
}

async function readInventory(root) {
  const inventory = JSON.parse(
    await fs.readFile(join(root, "SOURCE.json"), "utf8"),
  );
  assert.equal(
    inventory.source.commit,
    "3587be1cb084720656e1682ef46d8bc02cb2f93a",
  );
  assert.equal(inventory.source.dirty, false);
  assert.deepEqual(
    (await listFiles(root)).filter((file) => file !== "SOURCE.json").sort(),
    inventory.files.map(({ file }) => file).sort(),
    "A file was added or removed without a new inventory",
  );
  for (const { file, bytes, sha256 } of inventory.files) {
    const contents = await fs.readFile(join(root, file));
    assert.equal(contents.length, bytes, file);
    assert.equal(
      createHash("sha256").update(contents).digest("hex"),
      sha256,
      "Changed without a new inventory: " + file,
    );
  }
  return inventory;
}

test("the vendored release tools match their frozen alpha.9 inventory byte for byte", async () => {
  const inventory = await readInventory(join(universal, "vendor/tools"));
  assert.equal(inventory.kind, "browser-driver-release-tools");
  assert.equal(inventory.version, "0.1.4-alpha.9");
  assert.deepEqual(inventory.changedSinceSource, ["docs/ninja-update.md"]);
});

test("the Universal package matches its own inventory byte for byte", async () => {
  const inventory = await readInventory(universal);
  const { name, version } = JSON.parse(
    await fs.readFile(join(universal, "package.json"), "utf8"),
  );
  assert.equal(inventory.kind, "daedlo-universal");
  assert.equal(inventory.name, name);
  assert.equal(inventory.version, version);
});
