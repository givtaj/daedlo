# Local Universal image for Linux ARM64

This recipe packages the released Universal workspace `0.1.0-alpha.7` and recording runtime `0.1.0-alpha.6` on the existing local R6 service image. It inherits the non-root ownership service, health check, Node 24.22.2, Playwright 1.65.0 and Chromium. The original R6 context inventory in the image describes the base. The two release hashes identify the packages added by this recipe. [Universal release and checksums](https://github.com/givtaj/daedlo/releases/tag/universal-v0.1.0-alpha.7)

With Python 3.8 or newer on macOS or Linux and the two release archives already on disk, run these commands from the repository root. Choose a new context directory. The helper validates both SHA-256 values before creating the directory.

```sh
python3 container/universal-local/image.py prepare \
  /path/to/daedlo-universal-0.1.0-alpha.7.tgz \
  /path/to/daedlo-universal-runtime-0.1.0-alpha.6.tgz \
  /path/to/new-context
python3 container/universal-local/image.py build /path/to/new-context
```

The local Docker daemon must support the classic builder and already contain `daedlo-universal:r6-1d1a876-runtime` at `sha256:9edaf604f0cb4f2e2286d6f9d9183754f47f214909e71acc79a24f1ce6af7780`. The base image and its ownership service come from the separate R6 source at `1d1a87646003b7e03b01a16693317a1e166ee21b`. This checkout requires that privately cached base. The helper checks the base, runs the builder with pulling disabled and each build step offline, then verifies that every base filesystem layer is present in order. The final output line is the full untagged image ID.

Use the image ID for the R6 service and its ownership coordinator. The existing `daedlo-universal` entrypoint serves the workspace. Its `run-reviewed` command starts a supplied integration runner inside the ownership boundary. The installed `daedlo-universal-runtime` CLI accepts that integration's `--project` file. The image contains the workspace at `/opt/daedlo/universal` and the recorder at `/opt/daedlo/packages/recorder`. Supply application code, models and writable workspace volumes separately.

### Verify the local candidate

Set `DAEDLO_IMAGE_ID` to the full `sha256:…` printed by the build. The first check compares every installed package file with its release archive and exercises both CLIs without mounts or networking.

```sh
python3 tests/universal-image-contents.py --image "$DAEDLO_IMAGE_ID" \
  --workspace /path/to/daedlo-universal-0.1.0-alpha.7.tgz \
  --recorder /path/to/daedlo-universal-runtime-0.1.0-alpha.6.tgz
```

For the full Docker Desktop check, use a new evidence directory outside the checkout. The harness requires Compose and the cached ARM64 R6 notebook fixture image `sha256:702b378647dc8d6783fcf24942551d22652c2dc9d51d1f16bd141262b993a0ba`. Set `PLAYWRIGHT_MODULE` to an installed host Playwright package with its Chromium browser available so the check also opens the saved run in the operator UI. Set `NODE_BINARY` if the host Node executable is outside `PATH`.

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/node_modules/playwright \
  python3 tests/universal-image-acceptance.py --image "$DAEDLO_IMAGE_ID" \
  --output /absolute/path/to/new-evidence-directory
```

This starts the disposable notebook on loopback, checks six idle restarts, saves once through `daedlo-universal run-reviewed`, reopens its history and reads the fixture once after shutdown. It removes its Compose project and samples the Docker Desktop sparse disk through 120 seconds after teardown. The exported report, history and measurements stay in the evidence directory.

The recorded run used an existing ARM64 Docker Desktop cache for both R6 images. Delivery to an independent native Linux ARM64 host remains an acceptance gate. That check requires loading the exact candidate by image ID, restarting it, confirming one save with one independent readback, reopening its report, and verifying clean teardown.
