import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import patch

import image


class PrepareTests(unittest.TestCase):
    def test_partial_write_cleans_only_the_new_context(self):
        open_file = Path.open

        @contextmanager
        def delayed_failure(path, *args, **kwargs):
            with open_file(path, *args, **kwargs) as file:
                yield file
                if path.name == "recorder.tgz":
                    raise OSError("simulated disk failure")

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            existing = root / "existing"
            existing.write_bytes(b"keep")
            context = root / "context"
            with patch.object(Path, "open", delayed_failure):
                with self.assertRaisesRegex(OSError, "simulated disk failure"):
                    image.write_context(context, {"workspace.tgz": b"one", "recorder.tgz": b"two"})
            self.assertFalse(context.exists())
            self.assertEqual(existing.read_bytes(), b"keep")

    def test_fifos_refuse_without_reading_or_starting_docker(self):
        helper = str(Path(image.__file__).resolve())
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            os.mkfifo(root / "package")
            prepared = root / "prepared"
            prepared.mkdir()
            os.mkfifo(prepared / "Dockerfile")
            for name in image.ARCHIVES:
                (prepared / name).touch()
            for args in (
                ["prepare", root / "package", root / "unused", root / "context"],
                ["build", prepared],
            ):
                with self.subTest(command=args[0]):
                    result = subprocess.run(
                        [sys.executable, helper, *args], capture_output=True, text=True, timeout=1.5
                    )
                    self.assertEqual(result.returncode, 1)
                    self.assertIn("regular file", result.stderr)
            self.assertFalse((root / "context").exists())

    def test_build_failure_requests_intermediate_cleanup_and_removes_its_snapshot(self):
        snapshots = []

        def fail_build(command, **kwargs):
            self.assertIn("--force-rm", command)
            self.assertIn("--network=none", command)
            self.assertIn("--pull=false", command)
            self.assertEqual(kwargs["env"]["DOCKER_BUILDKIT"], "0")
            snapshots.append(Path(command[-1]))
            self.assertTrue(snapshots[0].is_dir())
            raise subprocess.CalledProcessError(1, command)

        with tempfile.TemporaryDirectory() as directory:
            context = Path(directory) / "prepared"
            files = {"Dockerfile": image.RECIPE.read_bytes(), **dict.fromkeys(image.ARCHIVES, b"fixture")}
            image.write_context(context, files)
            base = {"Id": image.BASE_ID, "Os": "linux", "Architecture": "arm64"}
            with patch.object(image, "release_archive", return_value=b"fixture"), \
                    patch.object(image, "inspect", return_value=base), \
                    patch.object(image.subprocess, "run", side_effect=fail_build):
                with self.assertRaises(subprocess.CalledProcessError):
                    image.build(SimpleNamespace(context=context))
            self.assertFalse(snapshots[0].parent.exists())
            self.assertEqual({p.name: p.read_bytes() for p in context.iterdir()}, files)


if __name__ == "__main__":
    unittest.main()
