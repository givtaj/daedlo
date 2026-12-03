import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const starter = new URL("../examples/starter/", import.meta.url);

test("the copied starter guide identifies the engine pin from its own model manifest", async () => {
  const guide = await readFile(new URL("README.md", starter), "utf8");
  const manifest = await readFile(new URL("model/Cargo.toml", starter), "utf8");
  const pinned = manifest.match(
    /^daedlo-engine\s*=\s*\{[^}]*version\s*=\s*"=([^"]+)"/m,
  );
  assert.ok(pinned, "The starter model must declare its exact engine version.");
  for (const [, version] of guide.matchAll(
    /`daedlo-engine\s*=\s*([0-9][^\s`]+)`/g,
  )) {
    assert.equal(
      version,
      pinned[1],
      "The documented starter pin must match the copied model.",
    );
  }
  assert.match(
    guide,
    /\]\(model\/Cargo\.toml\)/,
    "A copied starter must link to the manifest containing its engine pin.",
  );
});
