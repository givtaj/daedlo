// Both packages, installed by name and version alone. Nothing is published and no
// account is used: a server on this computer stands in for npm's registry, and a
// folder for crates.io.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const repo = fileURLToPath(new URL("../", import.meta.url));
const run = promisify(execFile);
const packages = new Map();
let root, server, registry, npm, cratePackaging;

async function pack(directory) {
  const { stdout } = await npm([
    ...["pack", join(repo, directory), "--json", "--offline"],
    ...["--pack-destination", root],
  ]);
  const [{ filename, integrity, shasum }] = JSON.parse(stdout);
  const manifest = JSON.parse(
    await fs.readFile(join(repo, directory, "package.json"), "utf8"),
  );
  const dist = { integrity, shasum, tarball: `${registry}/${filename}` };
  packages.set(manifest.name, { filename, manifest: { ...manifest, dist } });
}

before(async () => {
  root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "registries-")));
  server = createServer(async ({ url }, response) => {
    const path = decodeURIComponent(url.slice(1));
    if (packages.has(path)) {
      const { name, version, ...rest } = packages.get(path).manifest;
      response.end(
        JSON.stringify({
          name,
          "dist-tags": { latest: version },
          versions: { [version]: { name, version, ...rest } },
        }),
      );
    } else if ([...packages.values()].some((p) => p.filename === path))
      response.end(await fs.readFile(join(root, path)));
    else response.writeHead(404).end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  registry = `http://127.0.0.1:${server.address().port}`;
  // No settings of this computer's user, so no token either.
  for (const name of ["user", "global"])
    await fs.writeFile(join(root, `${name}.npmrc`), "");
  npm = (args, cwd = root) =>
    run("npm", args, {
      cwd,
      env: {
        ...process.env,
        NPM_CONFIG_REGISTRY: registry,
        NPM_CONFIG_USERCONFIG: join(root, "user.npmrc"),
        NPM_CONFIG_GLOBALCONFIG: join(root, "global.npmrc"),
        NPM_CONFIG_CACHE: join(root, "cache"),
        NPM_CONFIG_IGNORE_SCRIPTS: "true",
        NPM_CONFIG_AUDIT: "false",
        NPM_CONFIG_FUND: "false",
        NPM_CONFIG_UPDATE_NOTIFIER: "false",
      },
    });
  for (const name of ["playwright", "playwright-core"])
    await pack(`node_modules/${name}`);
  await pack("packages/runtime");
  cratePackaging = await run("cargo", [
    ...["package", "--no-verify", "--allow-dirty", "--locked", "--offline"],
    ...["--manifest-path", join(repo, "crates/daedlo-engine/Cargo.toml")],
    ...["--target-dir", join(root, "target")],
  ]);
});
after(async () => {
  server?.closeAllConnections();
  server?.close();
  await fs.rm(root, { recursive: true, force: true });
});

test("npm would publish the runtime's alpha as public and as the newest version", async () => {
  const { filename } = packages.get("@daedlo/runtime");
  const { stderr } = await npm([
    ...["publish", "--dry-run", filename],
    ...["--registry", `${registry}/empty/`],
  ]);
  assert.match(
    stderr,
    /Publishing to http:\/\/127\.0\.0\.1:\d+\/empty\/ with tag latest and public access \(dry-run\)/,
  );
});

test("both packages lead back to this repository", () => {
  const { repository } = packages.get("@daedlo/runtime").manifest;
  assert.deepEqual(repository, {
    type: "git",
    url: "git+https://github.com/givtaj/daedlo.git",
    directory: "packages/runtime",
  });
  assert.doesNotMatch(cratePackaging.stderr, /manifest has no/);
});

test("a colleague's clone gets both packages by name and version", async () => {
  const { version } = packages.get("@daedlo/runtime").manifest;
  const project = join(root, "project");
  const files = {
    ".gitignore": "node_modules/\ntarget/\n",
    "package.json":
      '{ "name": "notes-check", "private": true, "type": "module" }\n',
    "engine/Cargo.toml": `[package]
name = "notes-model"
version = "0.1.0"
edition = "2021"

[workspace]

[dependencies]
daedlo-engine = "=${version}"
`,
    "engine/src/lib.rs": "pub use daedlo_engine::serve;\n",
  };
  await fs.mkdir(join(project, "engine/src"), { recursive: true });
  for (const [name, text] of Object.entries(files))
    await fs.writeFile(join(project, name), text);

  // crates.io as a folder: the locked crates of this workspace, and the engine.
  const crates = join(root, "crates");
  await run("cargo", ["vendor", "--locked", "--versioned-dirs", crates], {
    cwd: repo,
  });
  const crate = join(root, `target/package/daedlo-engine-${version}.crate`);
  await run("tar", ["-xzf", crate, "-C", crates]);
  const sha256 = createHash("sha256").update(await fs.readFile(crate));
  await fs.writeFile(
    join(crates, `daedlo-engine-${version}/.cargo-checksum.json`),
    JSON.stringify({ files: {}, package: sha256.digest("hex") }),
  );
  const cargo = (cwd, ...args) =>
    run(
      "cargo",
      [
        ...["--config", 'source.crates-io.replace-with="folder"'],
        ...["--config", `source.folder.directory=${JSON.stringify(crates)}`],
        ...["--offline", ...args],
      ],
      { cwd },
    );

  await npm(["install", "--save-exact", "@daedlo/runtime"], project);
  await cargo(join(project, "engine"), "generate-lockfile");
  const git = (...args) =>
    run("git", [
      ...["-c", "user.name=Test", "-c", "user.email=test@example.invalid"],
      ...args,
    ]);
  await git("init", "-q", project);
  await git("-C", project, "add", "-A");
  await git("-C", project, "commit", "-qm", "Add the check");
  const clone = join(root, "somewhere-else");
  await git("clone", "-q", project, clone);

  const { dependencies } = JSON.parse(
    await fs.readFile(join(clone, "package.json"), "utf8"),
  );
  assert.deepEqual(dependencies, { "@daedlo/runtime": version });
  await npm(["ci"], clone);
  const daedlo = join(clone, "node_modules/.bin/daedlo");
  assert.match((await run(daedlo, ["--help"])).stdout, /--project PATH/);
  const { stdout } = await cargo(
    join(clone, "engine"),
    ...["metadata", "--locked", "--format-version", "1"],
  );
  const engine = JSON.parse(stdout).packages.find(
    ({ name }) => name === "daedlo-engine",
  );
  assert.equal(engine.version, version);
  assert.match(engine.source, /^registry\+https:\/\/github\.com\/rust-lang\//);
});
