# Standalone Universal recorder alpha.7

Install this recorder to drive a project from its local CLI. Save can use a healthy slow status reply. Stop requires fresh control status for the current run. A delayed request carrying an earlier run ID receives HTTP 409.

The GitHub prerelease identifier is `universal-recorder-v0.1.0-alpha.7` and the package is `@daedlo/universal-runtime@0.1.0-alpha.7`. The workspace kit `universal-v0.1.0-alpha.7` has its own distribution, containing workspace alpha.7, recorder alpha.6 and Rust SDK alpha.9. Its original assets and checksums remain available. This recorder is distributed as a GitHub tarball.

## Install the verified archive

Use Node 22.23.4 or 24.22.2 and npm 11.21.2. Run the following in a new directory. The SHA-256 below identifies the 72,517-byte tarball built twice from package source commit `7c1c34b629c51c044407003ca70ee8883993ba9e`.

```sh
set -eu
release=universal-recorder-v0.1.0-alpha.7
archive=daedlo-universal-runtime-0.1.0-alpha.7.tgz
base="https://github.com/givtaj/daedlo/releases/download/$release"
for file in "$archive" UNIVERSAL_RUNTIME_VERIFICATION.json ACCEPTANCE.json INSTALL.md SHA256SUMS; do
  curl --proto '=https' --fail --show-error --location "$base/$file" --output "$file"
done
printf '%s  %s\n' a4199e7bbcacbdac2644f5e22f3c17bd1275af13665ad48ba3b86e8d05b773a2 "$archive" | shasum -a 256 -c -
shasum -a 256 -c SHA256SUMS
npm install --prefix ./consumer --workspaces=false --ignore-scripts --no-audit --no-fund "./$archive"
./consumer/node_modules/.bin/daedlo-universal-runtime --help
```

The archive receipt lists all 28 members and their digests. The measured installed runtime build is `56d9189790d082a8e6098b912cb3c14530b5d5455aa9902fcc42644e10ba4aef`. Chromium for Playwright 1.65.0 is a separate install.

## Resume from the tagged source

Continue in the same directory. The disposable fixture launches the installed executable, delays real status replies, independently reads the saved row and checks the final report after exit. Each run needs a fresh output directory.

```sh
git clone --branch universal-recorder-v0.1.0-alpha.7 --depth 1 https://github.com/givtaj/daedlo.git source
./consumer/node_modules/.bin/playwright install --no-remove chromium
node source/tests/universal-installed-stop-timing.mjs "$PWD/consumer" "$PWD/timing-evidence"
```

Start with [AGENTS.md](../AGENTS.md), shared by Codex and Claude Code. The following paths own the behavior on `main`, where the recorder is packed from the one shared runtime in `packages/runtime/src` and `packages/universal-runtime` holds only the package metadata. At the alpha.7 tag the same files sit under `packages/universal-runtime/src/`.

| Area | Start here |
| --- | --- |
| Interface | `packages/runtime/src/viewer/monitor.mjs` expires Stop from poll start and keeps a slow status read. `packages/runtime/src/viewer/server.mjs` passes the expected run ID at dispatch. |
| Model and adapter | `crates/daedlo-engine/` defines model contracts. `examples/notebook/` supplies a disposable adapter. Each real application owns its facts, guards and readback. |
| Session | `packages/runtime/src/session.mjs` checks the current run ID, calls the optional `runJournal` barriers and preserves the observed effect through finalization. |
| Workspace | `packages/universal/src/` owns history and indexing. End-to-end managed launch with this recorder and authenticated workspace History remain open. |
| Delivery | `scripts/release/universal.mjs --recorder-only --output NEW_DIRECTORY` packs the committed recorder. Run it from the alpha.7 tag to compare the tarball digest above. `tests/universal-installed-stop-timing.mjs` verifies the installed CLI. |
| Checks | `npm run test:universal` runs the recorder, journal and workspace tests from source after `cargo build --workspace --locked`. |

## The recorder on main

`main` holds recorder `0.1.0-alpha.8`, an unreleased candidate. It has no release tag, download or install guide, and the alpha.7 archive above stays the published recorder. The candidate's help names its own command, `daedlo-universal-runtime`. Each full CI run packs it, installs it in a fresh consumer, repeats the installed viewer, CLI and timing checks, then records one notebook run into the published alpha.7 workspace and reopens that run from history.

Without `--recorder-only`, the release script rebuilds the published alpha.7 kit, which bundles recorder alpha.6. That works only from the `universal-v0.1.0-alpha.7` tag. On `main` the script stops and names the tag.

Publishing alpha.8 is a separate maintainer decision.

## Continuing work

The standalone recorder alpha.7 was reviewed on Universal base `dddcecc`. The basic runtime and the recorder now both develop on `main`. To investigate managed launch, begin at the bundled native installation check under `packages/universal/vendor/tools/lib/`. Establish acceptance for the recorder identity in a disposable registered workspace. Then launch one scoped run, independently read the saved row, and reopen its result in authenticated History. The CLI acceptance above covers the standalone route.

| Separate checkpoint | Branch | Commit |
| --- | --- | --- |
| Universal Areas preview | `codex/universal-areas-20261207` | `5ade9a5` |
| Areas handbook preview | `codex/universal-areas-website-20261207` | `1caa60a` |
| Reviewed Basic Stop port | `codex/runtime-foundations-stop-basic-review-20261204` | `a4f2b45` |
| HTML results and recording design | `codex/result-html-preview` | `bf94d5f` |

The normal Roots driver, Docker delivery experiments, private customer data and machine-local evidence are outside this release. The Areas and handbook branches are development previews. See [the measured acceptance record](verification.md#standalone-universal-recorder-alpha7) for installation scope.
