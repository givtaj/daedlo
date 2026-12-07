"""Verify an immutable local Universal image against the two published archives."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile


def archive_files(path, expected_digest):
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected_digest:
        raise ValueError(f"Incorrect release archive: {path.name}")
    files = {}
    with tarfile.open(path, "r:gz") as archive:
        for entry in archive:
            parts = PurePosixPath(entry.name).parts
            if not parts or parts[0] != "package" or ".." in parts:
                raise ValueError(f"Unexpected package path: {entry.name}")
            if entry.isdir():
                continue
            key = "/".join(parts[1:])
            if not entry.isfile() or not key or key in files:
                raise ValueError(f"Unexpected package entry: {entry.name}")
            files[key] = hashlib.sha256(archive.extractfile(entry).read()).hexdigest()
    return files


def docker(*args, stdin=None):
    process = subprocess.run(
        ["docker", *args], input=stdin, text=True, capture_output=True, timeout=45,
    )
    if process.returncode:
        raise RuntimeError(f"Docker exited {process.returncode}: {process.stderr.strip()}")
    return process.stdout


# Exercise the packaged CLIs separately from the service's catalog/ownership tests.
COLD_CHECK = r"""
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

assert.equal(process.platform, "linux");
assert.equal(process.arch, "arm64");
assert.equal(process.getuid(), 1000);
const checks = [
  ["workspace", "/opt/daedlo/universal", "@daedlo/universal", "0.1.0-alpha.7"],
  ["recorder", "/opt/daedlo/packages/recorder", "@daedlo/universal-runtime", "0.1.0-alpha.6"],
];
function inventory(root, dir = root, files = {}) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) inventory(root, file, files);
    else {
      assert(entry.isFile(), file);
      files[path.relative(root, file)] = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    }
  }
  return files;
}
const packages = {};
for (const [role, root, name, version] of checks) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json")));
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, version);
  packages[role] = {name, version, files: inventory(root)};
}
const require = createRequire("/opt/daedlo/packages/recorder/package.json");
const playwright = require("playwright/package.json").version;
assert.equal(playwright, "1.65.0");
const chromiumPath = fs.realpathSync(require("playwright").chromium.executablePath());
assert(chromiumPath.startsWith("/ms-playwright/"));
fs.accessSync(chromiumPath, fs.constants.X_OK);
const {loadTools} = await import("/opt/daedlo/universal/src/tools.mjs");
assert.equal(typeof (await loadTools("workspace")).openWorkspace, "function");
assert.equal(typeof (await loadTools("run-journal")).openRunJournal, "function");
assert.match(execFileSync("daedlo-universal-runtime", ["--help"], {encoding:"utf8"}), /--project/);
const runtime = await import("/opt/daedlo/packages/recorder/src/index.mjs");
assert.equal(typeof runtime.createDriverSession, "function");
assert.equal(runtime.RUNTIME_CAPABILITIES.runJournal, 1);
for (const name of ["/opt/daedlo/acceptance", "/opt/daedlo/models/notebook-engine", "/opt/daedlo/model-source", "/opt/daedlo/examples/notebook", "/workspace/data", "/proof", "/integration"]) {
  assert(!fs.existsSync(name), name);
}
console.log(JSON.stringify({packages, playwright, chromiumPath, node: process.version, uid: process.getuid()}));
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True)
    parser.add_argument("--workspace", type=Path, required=True)
    parser.add_argument("--recorder", type=Path, required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", args.image):
        parser.error("Pass the complete local image ID")
    workspace = archive_files(args.workspace, "7cda746ce1b5e31bb5a558d330dd29b453f81a47d7ee6d185ffb7c60bd2414b4")
    recorder = archive_files(args.recorder, "40c49a9152870bd31a0df87354f0ef55c00830f6a6d41da9c4e1155d09cc261a")
    base_id = "sha256:9edaf604f0cb4f2e2286d6f9d9183754f47f214909e71acc79a24f1ce6af7780"
    base, image = json.loads(docker("image", "inspect", base_id, args.image))
    assert image["Id"] == args.image
    layers = base["RootFS"]["Layers"]
    assert image["RootFS"]["Layers"][:len(layers)] == layers
    assert (image["Os"], image["Architecture"]) == ("linux", "arm64")
    assert image["Config"]["Entrypoint"] == base["Config"]["Entrypoint"]
    assert image["Config"]["Healthcheck"] == base["Config"]["Healthcheck"]
    assert not image["Config"].get("Volumes")
    bounded = ["run", "--rm", "--pull=never", "--network=none", "--read-only", "--cap-drop=ALL",
               "--security-opt=no-new-privileges:true", "--cpus=0.25", "--memory=160m", "--pids-limit=64"]
    usage = docker(*bounded, args.image, "--help")
    assert "daedlo-universal serve" in usage
    observed = json.loads(docker(*bounded, "-i", "--entrypoint=node", args.image,
                                 "--input-type=module", "-", stdin=COLD_CHECK))
    for role, expected in (("workspace", workspace), ("recorder", recorder)):
        files = observed["packages"][role].pop("files")
        assert files == expected, f"{role} image files differ from the verified release archive"
        observed["packages"][role]["matched_files"] = len(files)
    observed.update(image=args.image, size_bytes=image["Size"], base_size_bytes=base["Size"],
                    base_layers_reused=len(layers), added_layers=len(image["RootFS"]["Layers"])-len(layers),
                    entrypoint=image["Config"]["Entrypoint"], mounts=0)
    print(json.dumps(observed, indent=2))


if __name__ == "__main__":
    main()
