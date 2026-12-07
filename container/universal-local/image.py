#!/usr/bin/env python3
"""Prepare and build the local ARM64 Universal image from the released archives."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile


BASE_TAG = "daedlo-universal:r6-1d1a876-runtime"
BASE_ID = "sha256:9edaf604f0cb4f2e2286d6f9d9183754f47f214909e71acc79a24f1ce6af7780"
RECIPE = Path(__file__).with_name("Dockerfile")
ARCHIVES = {
    "workspace.tgz": (334165, "7cda746ce1b5e31bb5a558d330dd29b453f81a47d7ee6d185ffb7c60bd2414b4"),
    "recorder.tgz": (70757, "40c49a9152870bd31a0df87354f0ef55c00830f6a6d41da9c4e1155d09cc261a"),
}


def read_regular(path, limit):
    def open_input(name, flags):
        return os.open(name, flags | os.O_NONBLOCK | os.O_NOFOLLOW)

    with open(path, "rb", opener=open_input) as file:
        if not stat.S_ISREG(os.fstat(file.fileno()).st_mode):
            raise ValueError(f"{path} must be a regular file")
        data = file.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"{path} exceeds the expected size")
    return data


def release_archive(path, name):
    size, digest = ARCHIVES[name]
    data = read_regular(path, size)
    if len(data) != size or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"{name} differs from its published SHA-256")
    return data


def write_context(path, files):
    path.mkdir(mode=0o700)
    created = []
    try:
        for name, data in files.items():
            member = path / name
            with member.open("xb") as file:
                created.append(member)
                file.write(data)
    except BaseException:
        for member in created:
            member.unlink(missing_ok=True)
        path.rmdir()
        raise


def prepare(args):
    files = {
        "Dockerfile": read_regular(RECIPE, 16384),
        "workspace.tgz": release_archive(args.workspace, "workspace.tgz"),
        "recorder.tgz": release_archive(args.recorder, "recorder.tgz"),
    }
    write_context(args.context, files)
    print(args.context.resolve())


def inspect(reference):
    output = subprocess.check_output(["docker", "image", "inspect", reference])
    return json.loads(output)[0]


def build(args):
    # Snapshot only these three inputs for the build. Never forward a checkout
    # or unverified files from a previous preparation to the Docker daemon.
    expected = {"Dockerfile", *ARCHIVES}
    if {p.name for p in args.context.iterdir()} != expected:
        raise ValueError("The prepared context must contain only Dockerfile, workspace.tgz and recorder.tgz")
    recipe = read_regular(RECIPE, 16384)
    if read_regular(args.context / "Dockerfile", len(recipe)) != recipe:
        raise ValueError("The prepared Dockerfile differs from this recipe")
    files = {"Dockerfile": recipe}
    for name in ARCHIVES:
        files[name] = release_archive(args.context / name, name)
    base = inspect(BASE_TAG)
    if base["Id"] != BASE_ID or (base["Os"], base["Architecture"]) != ("linux", "arm64"):
        raise ValueError("The cached R6 runtime tag must identify the pinned Linux ARM64 image")
    with tempfile.TemporaryDirectory(prefix="daedlo-local-image-") as directory:
        staged = Path(directory) / "context"
        iid_file = Path(directory) / "image-id"
        write_context(staged, files)
        # Use the daemon's local image store directly. The classic builder
        # checks that store before any pull when --pull=false.
        subprocess.run(
            ["docker", "build", "--force-rm", "--pull=false", "--network=none", "--platform=linux/arm64",
             "--iidfile", str(iid_file), str(staged)],
            env={**os.environ, "DOCKER_BUILDKIT": "0"}, check=True,
        )
        iid = iid_file.read_text().strip()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", iid):
        raise ValueError("Docker returned an invalid image ID")
    image = inspect(iid)
    parent = base["RootFS"]["Layers"]
    layers = image["RootFS"]["Layers"]
    if not parent or len(layers) <= len(parent) or layers[:len(parent)] != parent:
        raise ValueError(f"Image {iid} does not extend the exact cached runtime layers")
    for key in ("User", "Entrypoint", "Healthcheck"):
        if image["Config"].get(key) != base["Config"].get(key):
            raise ValueError(f"Image {iid} changes the base image's {key}")
    print(image["Id"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    stage = commands.add_parser("prepare", help="verify the two release archives and create a fresh context")
    stage.add_argument("workspace", type=Path)
    stage.add_argument("recorder", type=Path)
    stage.add_argument("context", type=Path)
    stage.set_defaults(run=prepare)
    make = commands.add_parser("build", help="build an untagged image and verify its local base layers")
    make.add_argument("context", type=Path)
    make.set_defaults(run=build)
    args = parser.parse_args()
    try:
        args.run(args)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
