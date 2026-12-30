import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => fs.readFile(join(root, path), "utf8");

test("next release declares Apache-2.0 consistently without reusing alpha.3", async () => {
  const runtime = JSON.parse(await read("packages/runtime/package.json"));
  assert.equal(runtime.license, "Apache-2.0");
  assert.equal(runtime.version, "0.1.4-alpha.14");
  const lock = JSON.parse(await read("package-lock.json")).packages[
    "packages/runtime"
  ];
  assert.equal(lock.license, runtime.license);
  assert.equal(lock.version, runtime.version);
  assert.match(await read("Cargo.toml"), /^license = "Apache-2\.0"$/m);
  assert.match(
    await read("crates/daedlo-engine/Cargo.toml"),
    /^license\.workspace = true$/m,
  );
  assert.match(await read("skills/daedlo/SKILL.md"), /^license: Apache-2\.0$/m);
  const license = await read("LICENSE");
  assert.equal(license, await read("licenses/Apache-2.0.txt"));
  assert.match(license, /Grant of Patent License/);
  assert.doesNotMatch(license, /DRAFT|NOT OPERATIVE/);
  const legacy = await read("licenses/MIT-legacy.txt");
  // Pin the complete historical grant, including its attribution.
  assert.equal(
    createHash("sha256").update(legacy).digest("hex"),
    "940e838e3a280f3304236ed74b5a630535e1bc663034041116ae6556b2dc7248",
  );
  assert.match(legacy, /Permission is hereby granted/);
  const notices = await read("THIRD_PARTY_NOTICES.md");
  assert.match(notices, /0\.1\.4-alpha\.4/);
  assert.match(notices, /0\.1\.4-alpha\.3/);
  assert.match(notices, /previously granted permissions/);
});

test("every public component carries matching notices and excludes evaluation terms", async () => {
  const components = [
    "packages/runtime",
    "packages/universal-runtime",
    "crates/daedlo-engine",
    "skills/daedlo",
  ];
  const notices = [
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
    "licenses/Apache-2.0.txt",
    "licenses/MIT-legacy.txt",
  ];
  for (const component of components) {
    for (const notice of notices) {
      assert.equal(
        await read(`${component}/${notice}`),
        await read(notice),
        `${component} must ship the complete ${notice}`,
      );
    }
  }
  // This folder has no licenses of its own.
  for (const notice of ["LICENSE", "THIRD_PARTY_NOTICES.md"])
    assert.equal(
      await read(`docs/public-downloads/${notice}`),
      await read(notice),
      `docs/public-downloads must hold the complete ${notice}`,
    );
  for (const boundary of ["", ...components]) {
    const path = join(root, boundary, "EVALUATION-LICENSE.md");
    await assert.rejects(fs.access(path), { code: "ENOENT" });
  }
  const files = JSON.parse(await read("packages/runtime/package.json")).files;
  for (const path of ["LICENSE", "THIRD_PARTY_NOTICES.md", "licenses"])
    assert.ok(files.includes(path), `npm pack must include ${path}`);
  assert.ok(!files.includes("EVALUATION-LICENSE.md"));
});

const libraries = async (path) => {
  const found = [
    ...(await read(path)).matchAll(
      /^name = "(.+)"\nversion = "(.+)"\nsource = /gm,
    ),
  ];
  assert.ok(found.length > 0, `${path} must list its libraries`);
  return found;
};

test("the notices name every locked library and npm package", async () => {
  const notices = await read("THIRD_PARTY_NOTICES.md");
  // The workspace holds the engine; the Swagger engine ships its own lock file.
  for (const path of ["Cargo.lock", "integrations/swagger/engine/Cargo.lock"])
    for (const [, name, version] of await libraries(path))
      assert.match(
        notices,
        new RegExp(
          `\\b${name}( / [\\w-]+)* ${version.replaceAll(".", "\\.")}\\b`,
        ),
        `${path} pins ${name} ${version}`,
      );
  const { packages } = JSON.parse(await read("package-lock.json"));
  for (const [path, { link }] of Object.entries(packages)) {
    if (link || !path.includes("node_modules/")) continue;
    const name = path.split("node_modules/").at(-1);
    assert.match(
      notices,
      new RegExp(`(?<![\\w-])${name}(?![\\w-])`, "i"),
      `package-lock.json holds ${name}`,
    );
  }
  const { version } = packages["node_modules/playwright"];
  assert.ok(notices.includes(`Playwright and playwright-core ${version}`));
});

test("the other models hold the engine's libraries in the same versions", async () => {
  const engine = await libraries("Cargo.lock");
  for (const path of [
    "integrations/github/engine/Cargo.lock",
    "integrations/roots-demo/engine/Cargo.lock",
    "integrations/roots/checkin/Cargo.lock",
    "integrations/roots/edit/engine/Cargo.lock",
    "integrations/roots/engine/Cargo.lock",
  ]) {
    const lock = await read(path);
    for (const [, name, version] of engine)
      if (lock.includes(`name = "${name}"\n`))
        assert.ok(
          lock.includes(`name = "${name}"\nversion = "${version}"\n`),
          `${path} must hold ${name} ${version}`,
        );
  }
});
