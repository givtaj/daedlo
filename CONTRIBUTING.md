# Contributing to Daedlo

Daedlo is a local browser QA workbench with a Rust application model and a
Node/Playwright runtime. Useful contributions include reproducible bugs, clearer
instructions, accessible viewer controls, contract tests and small fixes.
The repository is public; anyone can clone the source and propose a contribution.
The commands below use the independent contributor fixture.

You can develop and test the shared product without Codex, another AI agent,
model API keys, Docker or access to the private Roots application. The independent
notebook supplies a disposable local application for this work. Roots remains the
source of the recorded product examples; its integration suites are optional and
require separately available customer source and fixtures.

## Set up a source checkout

Install Git, Node.js **24.22.2** with **npm 11.21.2**, and Rust through rustup.
If you use nvm, the source checkout selects Node 24.22.2 in `.nvmrc`;
`nvm install` and `nvm use` select it without changing another project's pin. CI also selects Node **22.23.4**. Keep supported Node lines on current security patches. Rust builds
also need your host's native compiler/linker tools (for example, Xcode Command
Line Tools on macOS or the C build toolchain on Linux). The repository
pins **Rust 1.96.0** in [rust-toolchain.toml](rust-toolchain.toml); keep that pin
rather than changing your other projects' toolchains. npm installs the locked
Playwright version. Its matching Chromium is a separate download.

```sh
git clone https://github.com/givtaj/daedlo.git
cd daedlo
# With nvm, select the pinned version first: nvm install && nvm use
npm install --global npm@11.21.2 --ignore-scripts --no-audit --no-fund
npm ci
rustup show active-toolchain
cargo build --workspace --locked
npx playwright install --no-remove chromium
```

On Linux, install Chromium's system libraries with
`npx playwright install --no-remove --with-deps chromium` if they are missing; that
command may need administrator privileges. Use a supported Linux or macOS
development host.
The CI matrix selects Ubuntu with Node 22.23.4 and 24.22.2, both using npm
11.21.2. Actual run results are recorded in [verification](docs/verification.md),
separately from the
published assisted macOS arm64 customer-onboarding claim. Windows development
and customer onboarding are not yet verified.

The runtime's `node >=22` declaration and portable compatibility checks still
express the existing major-version contract; they do not enforce security patch
floors. Use the patched versions above. The npm 11.21.2 bundled dependency audit
retains two moderate glob/minimatch advisories; it has no high or critical
matches in the November 6 review. The same two findings also affect npm 12.2.2.

Run the independent fixture to inspect a visible browser flow:

```sh
npm run demo:notebook
```

Open the loopback viewer URL printed by the command. Edit, save or discard a note,
then use Ctrl+C once in the terminal and wait for owned-resource cleanup. The
fixture uses disposable in-memory data. See its [README](examples/notebook/README.md)
for behavior and limits. `npm run demo` instead opens the recorded Roots archive;
it does not start a live Roots application.

## Find the right code

| Path | Responsibility |
| --- | --- |
| `crates/daedlo-engine/` | Shared Rust model contract and JSON Lines protocol |
| `packages/runtime/src/` | Node session, guarded actions, lifecycle, CLI and viewer |
| `packages/runtime/tests/` | Runtime contracts and focused browser checks |
| `examples/notebook/`, `examples/notebook-engine/` | Independent browser fixture and typed customer model |
| `tests/`, `scripts/release/` | Source acceptance, packaging and managed-update checks |
| `skills/daedlo/` | Optional agent onboarding instructions and references |
| `examples/roots/archive/` | Sanitized historical product evidence |
| `integrations/` | Customer-owned integration examples with separate prerequisites |
| `website/` | Website source and release-download presentation |

Read [contracts](docs/contracts.md), [architecture](docs/architecture.md) and
[development workflow](docs/development-workflow.md) before changing behavior.
The [roadmap](ROADMAP.md) lists useful contribution areas; the
[verification record](docs/verification.md) owns actual results and limits.

## Pick the checks for your change

Run commands from the repository root after setup. A compilation or dependency
failure is a setup failure, not a reproduced browser defect. For new behavior or
fixes, add a meaningful regression or acceptance assertion, record its real
failure, then implement the fix and rerun the affected checks. Do not add retries
or relax assertions to turn an unexplained failure green.

**Quick source checks** require no browser:

```sh
npm run check
npm test
npm run test:rust
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
```

For a focused Node regression, run `node --test path/to/the-test.test.mjs`. The current-tree privacy check is
`node scripts/check-public-metadata.mjs`; it rejects private conversation links,
personal home paths, consumer-mailbox addresses and tracked customer material. See [public launch controls](docs/public-launch.md)
for the separate historical review and repository settings.
Documentation-only edits usually need link/command review and formatting checks,
not a new behavior test. Explain what you actually checked in the pull request.

CI keeps the full Node 22/24 source, browser and exact-installed package suites
for product changes, shipped documentation, every main push and manual run.
Rust formatting, Clippy and contract tests run once in the Node 24 lane; both
lanes build their independent Rust fixture. Cargo dependency/workspace caches
accelerate builds without skipping checks or reusing installed-consumer outputs.
Only PRs consisting of ordinary edits to `docs/plan.md` and/or
`docs/verification.md` use the lighter record-only path. Metadata, secrets and
CI-policy checks still run, and both required Node statuses explicitly report
that source/browser/package checks were **NOT RUN**. The selector checks the
actual merge and includes base-branch changes; uncertain, empty, renamed,
deleted or newly added records retain full verification. PRs limited to
`website/` and `.claude/` (optionally with those two records) use the website
path instead: regular files there may also be added or deleted, and the Node 24
lane runs `npm run check`, the website tests that run on the committed files
and the publisher's own pre-credential checks. The publisher repeats these on
the staged site before it deploys. Renames, links, executable modes and any
other path retain full verification. All other Markdown, including installation
instructions and skill references, stays on the full path. These records and
website files still affect the source digest; a light PR pass is not evidence
for a newly built package. Main and manual runs verify that exact source fully.

**Browser checks** need the built Rust workspace and matching Chromium:

```sh
cargo build --workspace --locked
npm run test:e2e
npm run test:motion
npm run test:controls
npm run test:cli
npm run test:viewer
npm run test:ninja:ui
npm run test:universal
```

Run affected groups during development and all groups for a runtime, protocol or
viewer change before review. Inspect the visible viewer for presentation changes;
a headless assertion alone does not establish that its layout is usable.
The standalone Universal recorder is packed from `packages/runtime/src`, and
`npm run test:universal` holds the only checks for its run-journal barriers and
slow-status recovery. `npm test` does not run them.

**Release and archive checks** are separate from customer acceptance. Install
**Python 3** as `python3` on `PATH` and have `tar` available before running this
group or reproducing the full CI packaging workflow. These are build/test tools,
not customer runtime dependencies:

```sh
npm run test:release
npm run test:roots-example
node tests/ninja-architecture-acceptance.mjs --test-published-config
```

Release-contract tests exercise disposable local stores and fixtures; they do not
publish a release or deploy the site. The published-config check inspects the
checked-in acceptance configuration and does not require the customer application.
Exact installed-package acceptance takes a freshly built bundle, a fresh output
folder and its independently recorded manifest digest:

```sh
node tests/release-acceptance.mjs /absolute/path/to/bundle /absolute/path/to/fresh-output EXPECTED_MANIFEST_SHA256
```

Replace those placeholders with the actual bundle and digest; do not run the
example literally. [CI](.github/workflows/ci.yml) shows the complete clean-checkout
bundle build, installed-browser acceptance and public-kit assembly. Release
maintainers follow the [release guide](docs/releases.md). Building a kit locally
does not authorize publishing it. Customer suites such as `test:roots-feature`
and `test:ninja:customer` need their documented isolated source and fixtures and
are not prerequisites for an ordinary core contribution.

### Reproduce native fixture preflight acceptance

Run the synthetic browser test with a locally verified kit, its populated
offline npm and Playwright caches, Cargo dependencies and OpenSSL. The test
starts a signed loopback feed, sets up a disposable native installation and
exercises the acceptance, health and live cases. To test a packed tools
candidate, set `DAEDLO_PREFLIGHT_NATIVE` to its installed `lib/native.mjs`.

```sh
DAEDLO_PREFLIGHT_KIT=/absolute/verified-kit-downloads \
DAEDLO_PREFLIGHT_NPM_CACHE=/absolute/npm-cache \
DAEDLO_PREFLIGHT_BROWSER_CACHE=/absolute/browser-cache \
DAEDLO_PREFLIGHT_OUTPUT=/absolute/fresh-evidence \
node tests/native-fixture-preflight-acceptance.mjs
```

## Propose and review a change

1. For a bug, include a small reproduction, expected and observed behavior,
   OS/toolchain/package versions, and safe evidence. Use the bug template.
2. Discuss broad API, dependency, release or architecture changes in an issue
   before implementing a large patch. Small corrections can go directly to a PR.
3. Create a branch or fork, keep the patch focused, and preserve unrelated work.
   Application states, selectors, fixtures and business outcomes belong in the
   integration; do not add Roots-specific behavior to the shared product.
4. Describe what changed, why, the checks run and any remaining limitation. Include
   the failed assertion for a behavioral fix and the passing result afterward.
   Record product verification only when it was actually performed; distinguish
   PASS, FAIL, BLOCKED and NOT RUN.
5. A maintainer reviews the patch and required CI. Keep dependency, lockfile and
   entrypoint changes together under one integration owner. Recheck affected
   behavior after a material review change.

Use your GitHub noreply address for commit metadata in this repository. Set it
with `git config --local user.email` in each independent clone, then inspect
`git var GIT_AUTHOR_IDENT` before committing. Choose the noreply address for
GitHub-created merges too; local Git configuration does not control GitHub web
commits. Changing the setting does not alter existing commits.

Keep personal home paths, private contact details, internal participant planning,
account billing details, credentials, cookies, customer data, private traces,
dependency installations and build output out of commits and issues. Synthetic account credentials are
still private. Share a minimal fixture or sanitized evidence; hashing a private
value does not anonymize it. Never run a candidate against somebody else's live
application or change their accepted dependencies as a side effect.

AI assistance is welcome under the same review and verification expectations.
Contributors remain responsible for understanding the change and for its source,
license and test claims. Follow [AGENTS.md](AGENTS.md) when using an agent here.

## License and community

Contributions intentionally submitted for inclusion are under **Apache-2.0**, as
specified in [LICENSE](LICENSE), unless explicitly stated otherwise. Submit only
material you have the right to contribute. Preserve existing copyright notices,
legacy grants and third-party licenses; identify new third-party material and its
license in your PR. See [licensing scope](docs/licensing.md).

Follow the [code of conduct](CODE_OF_CONDUCT.md). Use
[SUPPORT.md](SUPPORT.md) for questions and [SECURITY.md](SECURITY.md) for private
vulnerability reports. Do not post an unpatched security issue or private conduct
report in a public issue.
