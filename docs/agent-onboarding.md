# Daedlo agent-led application onboarding

An agent installs Daedlo and helps product, development and QA contributors
turn a user story into a Rust state model, guarded browser flows and inspectable
evidence. The agent reads the application and does the integration work; the team
defines the intended behavior and what counts as success. Authored flows can then
run without an AI agent or model API key.

The alpha.14 candidate kit uses the Daedlo package names, commands and skill paths below.
Published alpha.3 and earlier kits retain their original `browser-driver` names;
follow the instructions bundled with the selected version.

This guide covers **0.1.4-alpha.14**, an assisted alpha for **macOS arm64 with a
coding agent**, covering one agreed existing application flow and a relevant
negative case. Exact package and representative-flow results belong to the
selected kit's published
`https://daedlo.com/downloads/VERSION/release.json`; current publication status
belongs in the
[verification record](https://github.com/givtaj/daedlo/blob/main/docs/verification.md).
This guide does not establish acceptance for a new customer. Earlier public-preview
and Roots candidate results retain their own identities. Linux, Windows, agents
other than Codex, fresh OS/toolchain installation and independent self-service
onboarding are not part of this alpha's acceptance claim.

Keep the current native Rust engine and Node/Playwright runtime. A customer's
backend can use JavaScript/TypeScript, Go, Rust, PHP or another language: the
integration operates through the web UI and customer-specific evidence hooks.
This is an architecture boundary, not a claim that onboarding has been tested on
every framework. No WASM conversion or application rewrite is required.

## Give an agent the onboarding job

The public entrypoint is [Get started](https://daedlo.com/install). It offers
the [sample save](https://daedlo.com/docs#sample-save) first, then a first-run
prompt for the application repository open in the reader's coding agent. That
prompt includes the frozen kit URL and archive digest, installation, one
existing flow and one negative case through the plain runtime CLI. It
deliberately leaves out native setup, Ninja-Update registration, the signed
feed and upgrade rehearsal. Those have their own later prompt on the
[updates page](https://daedlo.com/updates#setup-title). The source/template owns
this website handoff; the published alpha.3 kit remains immutable.

For every scoped npm install, use both `--prefix` and `--workspaces=false` and
verify ancestor manifests/locks remain unchanged, including when a bundled
example omits the workspace flag. Start a new QA integration with the plain
runtime CLI so the first flow needs no registration; add the managed contract
when the team asks for upgrades and rollback. Review unsupported existing
contracts without changing accepted behavior silently. A successful website copy
is not customer acceptance.

The portable [Daedlo skill](../skills/daedlo/SKILL.md) contains the
workflow and its supporting references. Start with the verified portable tools
package or a reviewed Daedlo source checkout at an explicit revision.
Explicitly read that skill and its references even if automatic discovery is
unavailable. For a packaged alpha kit, start with its `AGENT_START.md`; for an
identified tools package or checkout, use this request:

> Read `skills/daedlo/SKILL.md` in the chosen Daedlo tools package or checkout. Onboard this
> web app using the existing Rust engine and Node runtime. Inspect our current
> setup, then help us agree the nested Rust enum, transition diagram and acceptance
> for one useful flow. Reuse any agreement already recorded. Install the exact
> candidate, connect the model and adapter, verify the flow in a visible viewer,
> verify a relevant negative case, and preserve the assertions and final report.
> Close owned resources, relaunch from the recorded instructions, and repeat the
> authored flow. Leave evidence that another agent and our QA team can reuse.
> Preserve our existing services, data, dependency choices and unrelated work.

Specify an already-agreed story when one exists. If only onboarding is requested,
choose existing behavior with the user; installing a tool does not authorize
inventing or implementing a new product feature. A design-only request stops with
the proposed model and acceptance. Continue approved implementation without asking
the team to approve the same decisions again.

## Install the instructions for your agent

Install the complete skill folder in the customer repository so future
contributors inherit the workflow. The agent should inspect existing instructions
first and preserve them. The kit was written with Codex. The Claude Code
location below is compatibility guidance; it does not establish tested Claude
Code onboarding. For another agent, use the project skill location its own
documentation names, or read `SKILL.md` and its references explicitly.

| Host        | Project skill directory          | Explicit invocation                                   |
| ----------- | -------------------------------- | ----------------------------------------------------- |
| Codex       | `.agents/skills/daedlo/` | Select the skill, or use `$daedlo` in CLI/IDE |
| Claude Code | `.claude/skills/daedlo/` | `/daedlo`                                     |

From the customer repository root, the agent can copy the reviewed folder into a
fresh destination. Set `driver_source` to the installed tools package root (the
directory containing its `SOURCE.json`) or reviewed checkout, and choose one host's
`skill_parent`; these are placeholders, not an unattended installer:

```sh
driver_source=/absolute/path/to/daedlo
skill_parent=.agents/skills
# For Claude Code instead: skill_parent=.claude/skills
test -f "$driver_source/skills/daedlo/SKILL.md" &&
  mkdir -p "$skill_parent" &&
  test ! -e "$skill_parent/daedlo" &&
  cp -R "$driver_source/skills/daedlo" "$skill_parent/daedlo"
```

Copy supporting references and assets too. If the destination exists, compare it
and make a scoped update instead of overwriting local customizations. For teams
using both hosts, copy the same revision to both locations and record their source
revision in the application's onboarding record. Update the copies deliberately;
there is no automatic synchronization. Check discovery in the agent's skill list
and record whether it succeeded. If the skill is not visible, explicitly read its
`SKILL.md` and linked references and continue the assisted workflow. Installing
files and explicitly reading them do not prove automatic host discovery.

Add a short pointer to the project's existing `AGENTS.md` and/or `CLAUDE.md` when
appropriate. Point to the installed skill, the accepted application model, its flow
catalogue and the existing verification record. Do not replace those instruction
files or create a second source of behavioral rules.

Host paths and invocation were checked against the official
[Codex skill documentation](https://learn.chatgpt.com/docs/build-skills) and
[Claude Code skill documentation](https://code.claude.com/docs/en/skills) on
2026-10-05. This folder is an instruction distribution, not a published plugin,
MCP server or registry installer. It is not included in the current runtime tarball.

## Dependency preflight

Read the selected kit's manifests before installing. The requirements below
describe the alpha.14 candidate, which keeps the published alpha.13 dependency closure;
require this candidate's exact-package verification receipt before
customer promotion. Use the selected kit and independently supplied verification
values.
The existing public `0.1.2-rc.1` download is a different package identity. Follow
the selected manifests rather than silently upgrading a working consumer.

| Component                    | Current requirement                             | Purpose                                                                                                   |
| ---------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Node.js                      | Runtime declares `>=22`; CI selects patched 22.23.4 and 24.22.2 | Session runtime, CLI, viewer and browser adapter; Node 24 also satisfies the Roots fixture requirement    |
| npm                          | Source tooling selects npm 11.21.2                    | Install the exact runtime artifact and retain the consumer lockfile; repository development uses `npm ci` |
| Rust and Cargo               | Rust minimum 1.96; repository pins 1.96.0       | Build the customer's typed `ApplicationModel` against the shared crate                                    |
| Playwright                   | Candidate runtime pins `1.65.0`                           | Browser control; install its matching Chromium separately                                                 |
| Chromium system libraries    | Platform-dependent                              | Linux may need Playwright's system dependency installation; use the host's normal permission flow         |
| Docker                       | Conditional on the customer's fixture           | Roots uses an isolated PostgreSQL container; shared runtime and notebook acceptance do not require Docker |
| Application build/data tools | Customer-specific                               | Read the application's manifests and setup guide; its requirements may exceed the driver's                |

The shared Rust crate directly depends on `serde`, `serde_json` and `sha2`. The
workspace's TypeScript, Node type definitions, Prettier, rustfmt and Clippy support
development checks; they are not an AI service or customer backend requirement.
The core has no OpenAI/Anthropic SDK dependency. Agent access comes from the chosen
agent host. Node/browser downloads and application dependencies still need their
normal network access.

Prefer a repository-scoped Rust toolchain so an application with another Rust
version keeps its existing compiler. Use a separate integration package/workspace
where that avoids changing the application's normal dependencies. Check Docker
availability only if the selected fixture needs it; an unavailable backend is a
setup blocker, not permission to restart services used by other projects.

## Install the runtime and create the customer integration

The agent follows the skill's [installation reference](../skills/daedlo/references/onboarding.md)
and the selected tools package or checkout's [release guide](releases.md). The
distribution path is the selected verified kit and its exact bundle, or a reviewed
source checkout.
Registry publication is not established by these instructions: do not assume that
`npm install @daedlo/runtime` or `cargo add daedlo-engine` selects
the verified package pair.

Verify an acquired bundle against its independently supplied manifest digest,
install its exact runtime tarball, and compile the customer's engine against the
matching extracted crate. Keep the chosen artifacts available for reproducible
builds and rollback. A release store's `update` command selects artifact paths;
the agent must still perform the consumer installation and build.

The customer integration owns:

- A nested Rust enum and typed facts, commands, guards, recipes and outcomes through
  `ApplicationModel`; reuse an appropriate existing model rather than adding a
  parallel one. This is the QA observation/decision model and does not replace the
  application's authorization or production state machine.
- A JavaScript adapter that observes facts, collects evidence and performs effects
  through the runtime's guarded primitives. Keep behavioral decisions in Rust.
- A project module for `daedlo --project PATH`, plus explicit startup,
  authentication, readiness, fixture and cleanup instructions.
- A flow catalogue connecting story, state/transition, guard, recipe, assertion and
  evidence. Keep planned, implemented and actually verified coverage distinct.

By default the CLI creates an owned browser and context. For an integration
that needs the user's signed-in desktop Chrome tab, a launcher that lists
`--use-my-open-chrome` in its help supports an interactive handoff. Have the
user complete sign-in in Chrome and follow the terminal prompt to request
access. Chrome asks for approval. If the help also lists `--chrome-tab`, pass a
part of the tab's title with it: Daedlo then asks nothing in the terminal, and the
user only approves in Chrome. The viewer's **Disconnect** button leaves the tab
open. See [CLI browser selection](contracts.md#cli-browser-selection).
The public session API also accepts a caller-supplied page and context.

### Habits that save a first integration time

- **Wait for the app to draw.** Single-page apps (React, Vue, Svelte and
  similar) often draw after the browser's load event, so the first observation
  sees an empty page and the first step fails as an unrecognised page. Give the
  project module a `ready({page,signal})` check that resolves once the app shows
  something it always shows when drawn, such as a heading or a sign-in button,
  for example `ready: ({ page }) => page.getByRole("heading").first().waitFor()`.
  The CLI waits for it (15 s by default, `readyTimeoutMs` to change) and, if it
  times out, says what the page showed.
- **Check `passed`, not `ok`.** `ok:true` only says the step ran. A step whose
  result could not be confirmed is `ok:true` with outcome `unknown`. Test
  `result.passed` or `result.outcome.kind` in project checks.
- **Declare which commands write.** Mark each command descriptor
  `writes: true` (it saves, creates or deletes something) or `writes: false`
  (it only moves around or edits a draft). Daedlo then reports navigation as
  no write without asking `effectStatus()`, and flags a declared write that the
  adapter reported as not attempted.
- **Fill long text at once.** `x.fill(locator, value)` types one guarded
  character at a time so the viewer shows typing. For long or test-only text,
  such as a value one character over a limit, use
  `x.fill(locator, value, { instant: true })`: one guarded step.
- **Type like a person to catch a jumping cursor.** `x.click` waits until a
  field can be clicked, and `x.fill` focuses it again before each character, so
  both can hide a cursor that jumps away while someone types. Open the page and
  type in one `x.effect` instead. As two steps, typing can start after the jump
  and pass, because Daedlo reads the page in between. Make `text` one long word:
  typing must still be going on when the page changes, and a space could press a
  button. Afterwards, the field must hold exactly `text`. If it does not, look at
  `document.activeElement`: on another field or a button, the cursor jumped; if
  not, the field may have been locked or covered when it was clicked.
  ```js
  await x.effect(async () => {
    await open.click(); // or page.reload({ waitUntil: "commit" })
    await notes.waitFor(); // the empty field, as soon as a person could see it
    await notes.click({ force: true }); // even while it is still locked
    await page.keyboard.type(text, { delay: 40 });
  });
  ```
- **Serve fixture HTML as UTF-8.** An offline fixture served with Playwright's
  `route.fulfill` needs `contentType: "text/html; charset=utf-8"` (or a
  `<meta charset="utf-8">` in the page). Without it, characters such as "·" and
  "…" come out garbled, labels like "Unsaved draft · Will save to …" never match
  and the adapter fails in a confusing way. See
  `integrations/roots-demo/synthetic-test.mjs` in the source repository.
- **Let scripted checks end.** Checks that run inside a project's
  `createSession` finish before the viewer starts. Add `--exit-after-startup`
  so the command exits when they are done, and set `process.exitCode` in the
  project when a check fails.

For a requested demonstration of an accepted flow, use the shared
[presentation mode](presentation.md): customer-owned titles/explanations and holds
decorate the existing command or Rust recipe. Configure it on that session or in
the CLI project module. Choose human-readable holds separately from execution
speed; do not reconstruct the transition graph or silently reset an application
to make a presentation continue.

## Small executable starter

The portable tools include `examples/starter/`: a disposable synthetic note model,
Rust-owned flow, guarded adapter, request accounting and shipped real-browser
acceptance. Its README documents copying it into a separate QA area and building
against the exact selected engine crate. Run the copied acceptance against the
exact installed runtime, including a rejected model hello and uncertain save.
The fixture is a reference for authoring; it does not establish customer acceptance
or replace the accepted product demonstration.

Start request observation before the activity being measured. An attached adapter
cannot recover requests whose start events predate its listeners. The plain CLI
navigates before constructing its adapter; if initial navigation starts relevant
work, use the reviewed custom-session launcher to attach observation first or an
application readiness contract. Never infer that an empty observed set proves
there were no preexisting requests. The starter retains missing terminal events
as unresolved and documents explicit cancellation before navigation when supported.

## Managed integration and evidence

For an existing custom runner, use the shipped
[managed integration reference](managed-integration.md). It reuses the starter
model and keeps the selected native runtime/session intact. Read
[evidence reporting](evidence-reporting.md) before connecting independent
persistence proofs or archiving per-run results. The 200-event report bound
remains explicit; an archived bounded report is not a complete trace.

## Complete the first onboarding

A first flow uses the plain CLI and report procedure below. It needs no
registration.

After the team adds managed updates, use the [native setup guide](native-setup.md)
around its Ninja registration instead. Doctor separates static setup blockers;
setup validates the first complete installation; start/status return the exact
Codex viewer handoff and reuse the owned runner. Native commands and immediate
managed-run archiving are alpha.4 additions, absent from alpha.3. For managed
native use, inspect the immediate `supervisor/run-reports/` archive and Ninja's
final shutdown report, then verify safe stop and relaunch. Preserve custom
skills and registration through explicit source refresh and Ninja updates.

Product contributors review the outcome, language and useful branches. Developers
review feasibility, observability and integration boundaries. QA contributors review
prerequisites, failure/recovery cases and assertions. One person may cover all three
perspectives; an agent review does not invent human agreement.

Agree one useful flow before attempting a whole application map. For new behavior,
follow the customer's test-first requirements. For already-working behavior,
establish truthful passing coverage instead of manufacturing a failure. Verify the
actual UI and any persistence/retry claims with appropriate independent read-back.

Complete the assisted handoff against the exact installed package pair:

1. Record the environment, application/model/runtime identities, verified kit
   path, integration lockfiles, fixture prerequisites and build/launch commands.
2. Run the agreed flow and negative case through the visible viewer. Check the
   actual fields and application outcomes; record independent persistence
   assertions for any save and a no-write assertion where rejection requires it.
   Read the stored data again a few seconds later, before any reload: a late
   second write shows only then.
3. Preserve the customer assertions and useful completed reports. The runtime
   retains only the latest 16 completed reports in memory. An integration using
   the session API can capture `session.report({runId})` after each run or
   subscribe with `session.onRunCompleted(listener)`; raw application
   observations and persistence evidence require separate records.
4. Launch the CLI with `--report` pointing to a fresh file in a git-ignored
   report directory that you create before launch. When finished, send Ctrl+C
   once and wait for finalization, or use `--exit-after-startup` for checks
   that run inside `createSession`. Inspect the final session report and
   owned-resource cleanup before claiming success. The report file keeps up to
   1,000 completed runs in `runs`, so the flow and the negative case can share one
   report file. For each run, read `lastResult.passed`, `outcome` and `effect`,
   not `ok`. The file is written at shutdown and is not crash-proof.
5. If cleanup fails, retain the reported handles, investigate the owned resource,
   then use the CLI's documented Ctrl+C or SIGTERM retry. Preserve attached
   services and sessions. If a viewer is intentionally retained for inspection,
   record its owner, close procedure and pending shutdown; this leaves the
   shutdown acceptance step open.
6. Relaunch using the same recorded package/model/adapter combination and a new
   report filename. Re-establish only the documented fixture prerequisites and
   repeat the authored flow. Record the result and final cleanup.

Onboarding is complete when another contributor or agent can follow this handoff
and inspect its evidence and limitations. Keep private reports, credentials and
raw traces out of shared records. A concrete setup or application blocker belongs
in the result as blocked, failed or not run; it is not completed onboarding.

The Roots experience is the source of this workflow. Read the public kit manifest
and tools receipt for artifact provenance. Repository examples and docs/verification.md
are not included in portable tools. Customer acceptance still requires running
the chosen package, model and adapter combination.

## Worked first-flow handoff

**A first flow on the plain CLI.** The
[sample save](https://daedlo.com/docs#sample-save) is the worked example for a
first run. From a source checkout, `npm run sample:save` starts the plain CLI on
a disposable note editor, saves one note, refuses a second save over a pending
draft and prints both report paths.

| What to inspect | Evidence from the sample |
| --- | --- |
| Saved report | `saved.json`: under `lastResult`, execution `completed`, outcome `success` and effect `saved`. The sample read back one matching note from its API. |
| Negative case | `rejected.json`: execution `rejected`, error code `recipe_disabled` and effect `not_attempted`. The pending draft was preserved and the API still had exactly one note. |
| Viewer | It opens on the refused result, because both checks finish before the viewer starts. |
| Repeat | Running the command again creates a fresh editor and a new report directory. |

**For your own app**, leave its actual working directory, fixture setup and
tested launch command in the integration's README. A first flow launches the
plain CLI from the QA integration, with `driver_integration` set to its
absolute path:

```sh
mkdir -p "$driver_integration/reports"
"$driver_integration/node_modules/.bin/daedlo" \
  --project "$driver_integration/project.mjs" \
  --report "$driver_integration/reports/first-session.json"
```

Open the printed viewer URL and run the agreed flow. Send Ctrl+C once to write
the report, then relaunch with a new report file name for the negative case and
for the repeat. Record installation, the flow and the negative case separately
as **PASS**, **FAIL**, **BLOCKED** or **NOT RUN**. Managed registration and
upgrade/rollback stay **NOT RUN** until the team adds managed updates.

**After managed updates are added.** The managed starter shows how a managed
integration reports a write. For product context, the
[recorded Roots keyboard save](https://daedlo.com/demo.html#roots-recording)
shows how an independent readback and browser reload were used in a real app.

| What to inspect | Evidence from the starter |
| --- | --- |
| Viewer result | Saving `Managed native proof` reached the saved editor state. The viewer showed `Application effect: Saved`. |
| Independent readback | A separate `GET /api/notes` returned exactly one note with that text. The selected app recorded one write and the second app recorded zero. |
| Negative case | With Save excluded from the local policy, the viewer command returned HTTP 409. Its effect was `not_attempted` and the app's write count stayed unchanged. |
| Reopen | Restarting the managed owner preserved the write count and prior reports. The runner then stopped its owners and disposed of the fixtures. |

**Rerun from a Daedlo contributor checkout.** Use the source setup in
[CONTRIBUTING.md](https://github.com/givtaj/daedlo/blob/main/CONTRIBUTING.md),
including the matching Chromium and the Rust dependencies for the starter.
From the repository root, run the block below. Each invocation creates a fresh
fixture and a private directory for its evidence.

```sh
mkdir -p artifacts &&
  handoff_dir="$(mktemp -d "$(pwd -P)/artifacts/first-flow.XXXXXX")" &&
  printf 'Evidence directory: %s\n' "$handoff_dir/run" &&
  DAEDLO_MANAGED_OUTPUT="$handoff_dir/run" npm run test:managed-starter
```

In the printed evidence directory, check `status` and `cleanup` in
`result.json`, then open `native-saved.png`. The first app's immutable reports
are in `first/store/supervisor/run-reports/`. Match the run ID in the screenshot
to `report.runId` inside the JSON files. Check that `report.lastResult.command`
is `save` and `report.lastResult.effect.status` is `saved`. Keep the folder path with
the handoff so a returning contributor can compare both runs. This source
rehearsal exercises a prepared installation. Mark the public kit install and
upgrade/rollback rehearsal **NOT RUN** when this command is their only evidence.

**For your own app with managed updates**, leave its actual working directory,
fixture setup and tested launch command in its private project instructions.
For example, from the extracted kit directory, start the viewer with
the fixture running and `project_config` set to the accepted configuration's
absolute path.

```sh
node installed-tools/node_modules/@daedlo/release-tools/lib/native.mjs start --config "$project_config"
```

Open the returned viewer URL. Use `status` in a second terminal to recover the
URL and `stop` for guarded shutdown. Reopening the managed viewer leaves the
flow waiting for an explicit action. In the disposable installed starter,
**Save an example note** added one record, restarting kept the count at one,
and choosing the recipe again added the second record.
For standalone Swagger, include the CLI command and allowed-operation profile
from the [Swagger guide](../integrations/swagger/README.md#start-from-the-verified-installed-kit).
Once managed updates are in use, record installation, first-flow acceptance,
managed registration and upgrade/rollback separately as **PASS**, **FAIL**,
**BLOCKED** or **NOT RUN**. For standalone Swagger, mark the two managed checks
**NOT RUN** and name the standalone route as the reason.

## Swagger API integration

The alpha.14 candidate tools ship `integrations/swagger/README.md`, a generic Rust
model, an isolated model builder and a standalone project launcher. Start there
for OpenAPI 3.0/3.1/3.2 JSON documents displayed by Swagger UI 5. The same modules
serve different applications through explicit profiles; Roots routes and
business rules are not part of the shared runtime. Use the exact selected runtime
and core crate, then verify the actual application's supported operations.

Mark credential-bearing manual fields `type:"password"`. Defaults and canonical
recipe parameters remain public metadata, and masking does not make arbitrary
customer output safe to publish. Keep credentials in private browser sessions or
local inputs and verify sanitized reports before sharing.
