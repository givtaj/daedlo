# Daedlo assisted alpha {{VERSION}}

Daedlo is a local, visible browser QA workbench. This kit contains the runtime,
shared Rust engine library, portable release tools and agent instructions. An
agent helps connect one existing application flow to a customer model and adapter;
the kit does not discover your application or include a prebuilt customer engine.

The alpha onboarding scope is **macOS arm64 with Codex**, using one agreed
existing application flow and a relevant negative case. Consult the selected
kit's release receipt for exact-package verification. Record your own
application's acceptance after running those flows.

Read [LICENSE](LICENSE), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the
included component notices for the applicable permissions. Daedlo is the product
brand operated under its owner's autónomo activity; it is not a separate company.

## Before installing

Use existing Node.js 22+ with npm, Rust/Cargo 1.96.0+, and the runtime's pinned
Playwright 1.65.0 with matching Chromium. Docker is needed only when your
application's chosen fixture requires it. Linux, Windows, Claude Code onboarding,
fresh OS/toolchain installation and independent self-service onboarding are
outside this alpha's acceptance claim. Read the selected version's verification
receipt for measured results and limits.

The portable tools have no npm dependencies or install scripts and install
offline. Runtime dependencies, Chromium, Rust dependencies and missing toolchains
need their normal downloads or populated caches. Installation from this kit
requires no source checkout.

Acquire the exact selected ZIP and its independently supplied verification receipt.
For a published kit, use the selected [Daedlo release](https://daedlo.com/); do
not assume the website carries an unpublished candidate. Compare the ZIP's
SHA-256 with the digest in that receipt before extracting into a new directory
outside your application and any npm workspace. The extracted folder is
`daedlo-{{VERSION}}`:

```text
daedlo-{{VERSION}}/
├── START_HERE.md, AGENT_START.md
├── LICENSE, THIRD_PARTY_NOTICES.md, licenses/
├── bundle/    exact runtime .tgz, engine .crate, manifest.json, SHA256SUMS
└── tools/     tools .tgz, TOOLS_SHA256SUMS, TOOLS_VERIFICATION.json
```

The [manifest](bundle/manifest.json) identifies the runtime and crate; the
[tools receipt](tools/TOOLS_VERIFICATION.json) identifies the portable tools.
Checksums detect changed bytes when checked against a trusted expected digest;
the kit's own inventories do not independently authenticate its source.

## Verify and install the tools

Open a terminal inside the extracted `daedlo-{{VERSION}}` folder. The macOS alpha
path uses this block. It checks the tools archive before executing its code, creates
`installed-tools` inside the kit, and verifies the runtime/crate bundle:

```sh
(
  set -eu
  driver_kit="$(pwd -P)"
  node --input-type=module - "$driver_kit/tools/{{PACKAGE_PREFIX}}-tools-{{VERSION}}.tgz" <<'NODE'
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const digest = createHash('sha256').update(readFileSync(process.argv[2])).digest('hex');
if (digest !== '{{TOOLS_SHA256}}') throw new Error('Tools archive digest mismatch.');
console.log('Tools archive digest verified.');
NODE
  mkdir "$driver_kit/installed-tools"
  cd "$driver_kit/installed-tools"
  npm install --prefix "$driver_kit/installed-tools" --workspaces=false \
    --offline --ignore-scripts --no-audit --no-fund \
    "$driver_kit/tools/{{PACKAGE_PREFIX}}-tools-{{VERSION}}.tgz"
  node node_modules/{{TOOLS_NAME}}/lib/consumer-cli.mjs \
    verify --bundle "$driver_kit/bundle" --sha256 '{{MANIFEST_SHA256}}'
)
```

The explicit installation prefix keeps npm inside `installed-tools`, even when
an ancestor directory is an npm workspace. Stop if any step fails. `mkdir`
deliberately refuses an existing tools directory;
inspect a prior installation or choose another fresh kit location before retrying.
Do not bypass a digest or compatibility failure. A successful check establishes
package integrity and measured toolchain compatibility, not your application's
behavior. Keep the verified kit in a durable location for installation and rebuilds.

## Alpha.14 tools bootstrap for existing managed installations

Use the verified **tools bootstrap** above for alpha.14's contracts, onboarding
guide and skill. Its controller, installer and managed starter are the same as
alpha.13's. A runtime-only update keeps the previous controller and setup tools,
so coming from tools older than alpha.12, the bootstrap also brings status
polling shared by the CLI and Update page, setup diagnosis under a restrictive
umask, an optional `installation.playwrightBrowsersPath` and a managed starter
with independent `draftState()` evidence when model observation is unavailable.
Adapt that example to your application's own draft and write evidence using
the installed `docs/managed-integration.md`.
Retain the old tools, browser cache, accepted installations and original reports.

Safely stop the authenticated old owner using its original tools and unchanged
configuration before starting replacement tools. Preserve the same configuration,
registration, store, publisher trust and checkpoint, plus authored source and
application data. New tools cannot repair an already running older controller;
unknown draft or pending-effect safety remains a blocker. Do not reset trust,
delete ownership records or replay a save to make an upgrade proceed.

From this extracted kit root, use the new native entrypoint with your existing
absolute configuration path (replace `/same/absolute/FILE`):

```console
node installed-tools/node_modules/{{TOOLS_NAME}}/lib/native.mjs doctor --config /same/absolute/FILE
node installed-tools/node_modules/{{TOOLS_NAME}}/lib/native.mjs start --config /same/absolute/FILE
node installed-tools/node_modules/{{TOOLS_NAME}}/lib/native.mjs status --config /same/absolute/FILE
```

Verify the accepted existing slot with the new tools, then use its returned update
URL for **Check for updates → Install update → Restart Daedlo** in your isolated
fixture. Preserve the previous slot for **Revert update**. Verify the tools
bootstrap with the original configuration first. After a guarded stop, opt into
fresh-fixture preparation by registering a read-only selector and configuring a
private request, a fresh directory and a new generation as described in the
installed `docs/native-setup.md`. From the kit root, run:

```console
node installed-tools/node_modules/{{TOOLS_NAME}}/lib/native.mjs preflight --config /same/absolute/FILE
```

Use the separate acceptance, health and live inputs for their intended phases.
Wait for preflight to succeed before setup or launch. A save requires an
explicit action. Keep the original configuration and restore it at its original
path after a guarded stop before reopening the slot with alpha.13 tools.

Alpha.14 uses alpha.13's
Playwright dependency closure and manager contract. Review the installed `docs/native-setup.md`,
`docs/managed-abandonment.md` and `docs/model-migration.md` before using the new
operations. A reviewed model migration uses the accepted exact runtime and the
same store; it does not automatically download a runtime update.

A model written for alpha.13 or earlier that builds `CommandDescriptor` with a
struct literal adds `writes: None`. In a managed installation, first start the
accepted slot with the new tools: it does not start once its registered source
has changed. Then add the field to the registered model source and choose
**Install update**, which compiles that source against the new core. Without the
field the build fails and the accepted slot stays selected. Do not run `refresh`
in between: it compiles against the accepted core, which has no such field.

`None` declares nothing: the adapter still decides what a step wrote, and the
model descriptor stays the same. `Some(true)` or `Some(false)` declares whether
the command writes; that changes the descriptor and needs a reviewed model
migration after the update.

With fixture preflight, **Install update** also needs a preparation made from the
changed source, and a running launcher keeps the one it started with. After that
first start, `stop`, add the field, configure a fresh directory and generation,
and run `preflight`, then `start`. It reports a failed startup, because the
accepted slot's source has changed, but the launcher stays open: open its
`updateUrl` and choose **Check for updates → Install update → Restart Daedlo**.

## Existing alpha.3 managed installations

Alpha.3 tools cannot install renamed alpha.4 kits. The signed feed declares
manager contract 2; old tools report `migration_required` before download.
Verify and install this kit's new tools in the fresh directory above, retaining
the old tools. Stop the old manager at a safe boundary and wait for its owned
cleanup. Start `installed-tools/node_modules/{{TOOLS_NAME}}/lib/ninja.mjs` with
the **same existing configuration**, registration, store and public-key pin.
Preserve the configuration path, checkpoint, application source and data; never
run two managers against the same store or reset trust to bypass a refusal.

Before installing the candidate, use the new tools to recover, launch and health
check the accepted legacy slot. Then verify the candidate and rollback in an
isolated application fixture. New tools support both package families; general
package acceptance does not prove your application's migration or business flow.

## Drive a Swagger API

For Swagger API work, read
`installed-tools/node_modules/{{TOOLS_NAME}}/integrations/swagger/README.md`.
The kit includes the generic Rust model, isolated builder and standalone launcher
for the supported OpenAPI 3.0/3.1/3.2 JSON subset. Use that flow instead of writing
a customer state model or registering a native manager. Managed Swagger startup is not included. Configure the actual docs/schema URLs and permitted operations;
application-specific persistence evidence still belongs to the project.

Standalone Swagger upgrades require the matching runtime, core and tools plus a
rebuilt model; follow the integration guide and retain the accepted installation.

For existing alpha.7 managed integrations, alpha.9 changes Playwright's dependency
closure. Follow the explicit QA manifest/lock migration in the installed
`docs/ninja-update.md`; retain the accepted old installation and browser files.
Do not rewrite everyday application dependencies or bypass the updater's refusal.

## Connect your application

Open your application project in Codex and follow
[AGENT_START.md](AGENT_START.md). The agent reads the bundled instructions, reuses
accepted behavior and builds a separate QA integration. Your application keeps its
own implementation language. The integration supplies a native Rust model, a
guarded JavaScript adapter, a project module and evidence for one useful flow.

The tools directory contains the complete skill at
`node_modules/{{TOOLS_NAME}}/skills/{{SKILL_NAME}}`. Copy the whole
folder, including its references, assets and notices, only into an unused project
skill location. Preserve any existing customization. Explicitly read `SKILL.md`
and its linked references if automatic discovery is unavailable; copying or
reading the skill does not verify discovery.

After integration, the `{{SKILL_NAME}}` CLI opens a new controlled browser and
prints a local viewer URL. The default is headless Chromium with a visible viewer;
`--headed` opens a native browser window. Startup does not sign in or run authored
commands automatically. Authored flows execute without a model API key or Daedlo
account; the coding agent uses your chosen agent host. The kit provides no hosted
QA service.

## Finish the first flow

Your agent leaves the exact build and project-specific launch commands. Launch
with `--report` pointing to a fresh file in an existing ignored report directory.
Run the agreed flow and its negative case in the viewer. For a save, independently
read back the intended persisted data. Preserve those assertions alongside the
report; a screenshot or completed execution alone does not establish persistence.

When finished, send Ctrl+C once in the CLI terminal and wait for finalization.
Inspect the written session report and owned-resource cleanup. The report holds the
final session view and up to 1,000 completed runs; `runsOmitted` counts any that are
missing. It does not hold the application's private persistence evidence; preserve
that separately. When a step did not pass in a `createAdapter` project, the report
also holds the first 500 characters of the page's visible text and a screenshot of
the page, so treat the file as private. `pageEvidence: false` in the project turns
this off.
Attached application services and browser sessions remain their owner's resources.
If cleanup fails, retain the handles and follow the CLI's Ctrl+C or SIGTERM retry
after investigating the owned resource. Do not terminate unrelated services.

Relaunch from the recorded integration with a new report filename and repeat the
authored flow from its documented prerequisites. Inspect and record final cleanup.
If the viewer is intentionally retained for inspection, record its owner and close
procedure; shutdown verification remains pending. A first-flow handoff is complete
when the agreed outcome, relevant rejection, repeat run and cleanup have evidence,
or a specific remaining blocker is reported without claiming completion.

## Future updates

Alpha.3 includes Operation Ninja-Update. Read
`installed-tools/node_modules/{{TOOLS_NAME}}/docs/ninja-update.md`.
The tools include the pinned production public key and preview feed metadata in
`docs/update-trust/production.json`. An agent registers the accepted model, flows,
adapter, dependency locks, isolated validation hooks and managed launcher once.
Then the local update screen offers Check, Install, Validate, Restart and Revert.
The complete previous installation stays available; rollback preserves business
writes and does not overwrite the authored project. A failed validation leaves
the accepted installation selected. Never substitute production data in test hooks.

The signed feed is `https://daedlo.com/updates/preview.json`. Trust the public key
bundled with this verified kit; do not automatically trust a replacement key from
the feed. Catalog expiry blocks new checks/installation, not existing local use
or rollback. The publisher renews signed metadata separately from release bytes.

Manual installation of a verified separate kit remains available. The legacy
portable `check` and `download` commands use GitHub and expect a different release
asset format; they are not the managed updater. The legacy local `update` command
selects archives only. No background installation or customer migration is enabled.
