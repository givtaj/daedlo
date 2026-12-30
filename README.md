# Daedlo

[Website](https://daedlo.com/) · [Case study](https://givtaj.github.io/projects/daedlo/)

**Make “it works” something you can show.** Free and open source.

Daedlo is a local browser QA workbench for developers who build a web app with a
coding agent. You can watch a browser flow run, see what the application reported,
and check what it kept. Authored flows run without an AI agent or model API key.
For setup, evidence and troubleshooting, see the [Technical docs](https://daedlo.com/docs).

<a id="the-first-alpha-journey"></a>

## Start here: run a sample save

On macOS or Linux, with Node.js 22 or 24, npm, [rustup](https://rustup.rs) and a
C linker (Xcode Command Line Tools on macOS, `build-essential` on Debian or
Ubuntu), run three commands from this source tree. No coding agent, account or
Docker is needed. The sample does not run on macOS 13, Ubuntu 20.04, Debian 11
or anything older.

```sh
npm ci
npx playwright install --no-remove chromium
npm run sample:save
```

The third command starts a disposable note editor, saves one note, refuses a
second save over a pending draft, and prints a local viewer URL and both report
paths. Both checks finish before the viewer opens. Stop it with Ctrl+C before
you close the terminal. The sample has been run on Apple silicon Macs and, in
CI, on Ubuntu; Intel Macs and Windows are untested. Node 26 has not been tried.
[Sample walkthrough](https://daedlo.com/docs#sample-save).

**See a recorded run.** In Roots, our own app, one keyboard save added one
journal entry. An independent API read found the new row, and reloading the
browser returned the same row with zero new writes.
[Inspect the recorded save](https://daedlo.com/demo.html#roots-recording).

## Verify your first flow

After the sample, open your application repository in your coding agent on an
Apple silicon Mac: Codex, Claude Code, Gemini CLI or a similar one. Run the
agent on that Mac, not as a cloud task.
[Copy the first-run prompt](https://daedlo.com/install#agent) and add one line
under it: one existing flow, the outcome you want to check, a relevant negative
case and where test writes are safe. Your agent verifies the release kit and
connects the flow in a separate QA directory.
This route is an assisted alpha for Apple silicon Macs with a coding agent.
Linux, Intel Macs and Windows are unverified. Claude Code rehearsed an earlier
wording of the prompt with no one watching. Codex ran an earlier wording once
the same way: it built a working integration, but its sandbox kept Chromium from
starting, so approve Codex's request to run the launch outside its sandbox.
Gemini CLI has not yet run it; the [verification record](docs/verification.md)
says what has been run.

The first run uses the plain `daedlo` CLI. Managed registration, signed updates
and rollback are a separate, later step with
[their own prompt](https://daedlo.com/updates#setup-title).

| What you want to verify | What your agent connects | What you can run again |
| --- | --- | --- |
| A journey through your app | Your app’s Rust model, JavaScript browser adapter, disposable fixture and outcome checks | The `daedlo` CLI command for your project. The [managed viewer](docs/native-setup.md) comes later, with managed updates. |
| An API operation in Swagger UI | The shipped model and adapter, your schema and an explicit list of allowed operations. Writes need separate permission. | The [standalone Swagger CLI](integrations/swagger/README.md#start-from-the-verified-installed-kit) with your project profile |

At each launch, your agent gives you the viewer's address and waits until you
say you are watching. Watch the flow in the viewer. For a save, read the record
back independently and check it after reload. For a rejected save, check that
the write count stayed
the same. The plain CLI writes its report when you stop it with Ctrl+C, and each
report keeps up to 1,000 completed runs of that launch, so
use a new report file for every launch. Keep the reports, the steps that reset
your test data and the launch command, then reopen and repeat.
The [worked handoff](docs/agent-onboarding.md#worked-first-flow-handoff)
shows what to inspect and how to rehearse it from source.

For the first flow, have Node 22 or 24, npm, Rust/Cargo 1.96+ through rustup and the
runtime’s matching Playwright Chromium. Managed updates also need Python 3.
Docker is needed only for a fixture that uses it. The verified kit includes
version-specific instructions in `START_HERE.md` and `AGENT_START.md`. The
[onboarding guide](docs/agent-onboarding.md) covers managed registration,
separate acceptance results and upgrade/rollback prerequisites. Linux, Intel
Macs, Windows and independent self-service onboarding remain unverified, and no
coding agent has run the first-run prompt with a person watching yet.

Testing Daedlo with someone new? Follow the [tester guide](docs/tester-guide.md):
time the session and note every time they need help.

To develop Daedlo itself, [run the independent notebook from source](#contribute-from-source).
The source CLI can also [use your open Chrome tab](packages/runtime/README.md#use-my-open-chrome)
when your application needs an existing sign-in. The [GitHub integration](integrations/github/README.md)
checks the signed-in account and opens its repository list, and can create a
guarded test issue in a private repository.
For product scope and tested environments, see [alpha delivery](docs/alpha-release.md)
and the [verification record](docs/verification.md).

[Daedlo Universal alpha.7](docs/universal-alpha7-release.md) is a separate local installation for durable multi-target history and live recording.
Alpha.7 runs help, history, backup and restore through the installed `daedlo-universal` command. Existing alpha.6 installations can use the [alpha.6 CLI instructions](docs/universal-alpha6-cli.md).
The [standalone Universal recorder alpha.7](docs/standalone-recorder-alpha7.md) includes the Save and Stop checks, a verified tarball installation and the contributor handoff.

[Contribute](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Get help](SUPPORT.md) ·
[Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md)

## Product evidence and development

Roots supplied the real journeys that shaped Daedlo: draft retention, save/retry
behavior and session protection. Its [work archive](examples/roots/README.md)
distinguishes original-driver evidence from extracted candidate acceptance.
Historical receipts retain their original application and package identities.
The independent notebook is an engineering conformance fixture.

Read [contracts](docs/contracts.md),
[development and promotion](docs/development-workflow.md), and the
[implementation plan](docs/plan.md) before changing the shared product or an
application integration. Applications own their states, semantic actions,
fixtures and acceptance checks.

## Contribute from source

To add Daedlo to an existing development stack, follow the
[local Docker Compose setup](docs/compose.md). Build the runtime and matching
model SDK locally from the repository's Dockerfile, package your application's
model and adapter, then add the generic `app-daedlo` service beside `app-portal`.
The guide includes the build, start, viewer and stop commands. No prebuilt Daedlo
registry image is required, and these commands do not push images. Native Linux
ARM64 and AMD64 conformance checks are recorded separately from application
acceptance and the published macOS kit.

Use Node 24.22.2 (`.nvmrc`), npm 11.21.2 and the Rust 1.96.0 toolchain pinned
in this repository. CI also selects Node 22.23.4; keep both supported lines on
current security patches. The sample save at the top of this page does not need
these exact versions.
From a source checkout:

```sh
npm ci
cargo build --workspace --locked
npx playwright install --no-remove chromium
npm run check
npm test
npm run test:rust
npm run demo:notebook
```

The independent notebook lets contributors inspect and test the shared product
without a coding agent, API keys, Docker or private Roots source. Open its
printed local viewer URL and close it with Ctrl+C when finished. On Linux,
missing browser libraries may require
`npx playwright install --no-remove --with-deps chromium`.

[CONTRIBUTING.md](CONTRIBUTING.md) contains the fresh-clone setup, repository map,
focused checks, full browser/release gates and review workflow. Installed-package
acceptance is a separate release gate; source checks do not establish customer
acceptance, complete Roots replacement or remote CI success.

## Swagger API driving — alpha.10

A reusable [Swagger integration](integrations/swagger/README.md) reads OpenAPI
3.0/3.1/3.2 catalogs and drives the supported request/response subset through
Swagger UI 5 using the same guarded execution facade. Projects supply URLs,
operation permissions, authentication and independent business evidence.
The portable tools include the generic model source, isolated builder and
standalone launcher. Independent Swagger UI fixtures, exact installed checks and
actual Roots acceptance are recorded in [verification](docs/verification.md).
The integration is included in the alpha.10 portable kit. Its compatibility table
lists unsupported features explicitly; the verification record distinguishes
accepted artifacts from production publication.

## Teaching mode — planned

The [teaching-mode plan](docs/teaching-mode.md) proposes explained demonstrations,
guided practice and independent attempts, beginning with Roots Journal draft
retention. Teaching mode is not included in the current release. The plan links
the historical workflow evidence, new learner-observation requirements and
isolated acceptance gates.

## Version notes

The [Get started page](https://daedlo.com/install) identifies the kit
available to download. These notes also cover changes in the source checkout.

Alpha.14 can use your open Chrome tab and wait for single-page apps with
`ready()`. When a step does not pass in a `createAdapter` project, the report
keeps a short excerpt of the page's visible text and a screenshot. Daedlo masks
the form fields that it finds, but it can miss one, so look at the picture before
you share it. Set `pageEvidence: false` in your project to turn both off. A
project with its own `createSession`, such as the Swagger integration, and a
managed launcher keep neither unless they pass `pageEvidence: true` to
`createDriverSession`. The report also names the first failed check, if your
project records one. `--report` now keeps up to 1,000 completed runs, not only
the last. Read `passed`, not `ok`, in project checks.
A Rust model that builds `CommandDescriptor` with a struct literal adds
`writes: None` when rebuilt. A managed installation must follow the order in
[`START_HERE.md`](docs/public-downloads/START_HERE.md).
[Alpha.14 delivery](docs/alpha-release.md)

Alpha.13 added opt-in fresh-fixture preflight to the native release tools.
A project selector prepares separate inputs for acceptance, health and live use.
Daedlo checks the request and registered source again before consuming each
input. Prepare the fixture before setup or launch, then issue the save explicitly.
[Prepare a fresh fixture](docs/native-setup.md#prepare-a-fresh-fixture)

Alpha.12 added shared native status polling, phase timings for slow reads, and
private setup diagnostics for the runtime permissions and selected Chromium.
Its managed starter shows how to measure draft and write safety independently
when the application observer fails. Existing integrations supply those facts
from their own application. Install the verified release tools in a new
directory and reopen the accepted installation after a guarded stop. See
[native setup](docs/native-setup.md) and the [managed starter](docs/managed-integration.md).

Alpha.11 added reviewed abandonment when model observation fails and
explicit review of model descriptor migrations. Recovery preserves original run
reports and requires fresh independent draft and pending-effect safety. Model
migration retains the accepted runtime, store, reports and rollback history.
These commands require new release tools; a runtime-only update cannot deliver
them or change an already running older controller. Follow
[native setup](docs/native-setup.md), [reviewed abandonment](docs/managed-abandonment.md)
and [model migration](docs/model-migration.md). Publication and the exact upgrade
results belong in the verification record linked above.

The alpha.10 kit combines the live application/flow/results grid, bounded large
state maps and explicit pending/stalled finalization with reusable Swagger API
driving and masked password parameters. Existing integrations require the
reviewed QA dependency migration and retain their accepted installation for
recovery. Customer incident recovery and independent application acceptance
remain separate from the release's technical checks.

Alpha.7 separates native observation failures from stopped ownership, reports
unknown draft safety explicitly and documents guarded recovery. The supervisor
fix requires a separately verified tools bootstrap; a runtime-only update retains
the old tools. Use the same registration, configuration, store and publisher trust
after a safe stop; retain the accepted tools and installation for recovery.
Customer incident recovery and application acceptance remain unconfirmed.

Alpha.6 introduced groups for recipes with identical authored starting steps and complete
ordered previews. Viewing a path is read-only; every recipe keeps its own
availability and executes its full guarded sequence. Existing model, protocol,
public API and managed configuration contracts remain unchanged. Published
alpha.5 tools passed the live update, restart and rollback drill unchanged.

Alpha.5 adds a complete [managed custom-runner reference](docs/managed-integration.md)
and [persistence/reporting guide](docs/evidence-reporting.md). Keep the injected
native session intact, connect independent proof before finalization, and archive
each completed canonical report. Reports retain their explicit 200-event bound;
archiving cannot restore truncated history.

[Operation Ninja-Update](docs/ninja-update.md) prepares a separate installation,
validates the existing project, restarts at a safe boundary and supports complete
rollback. One-time managed registration and a pinned publisher key are required.
The [signed preview feed](https://daedlo.com/updates/preview.json) and
[setup guide](https://daedlo.com/updates#setup-title) are live. Daily catalog renewal remains
scheduled at 04:23 UTC; execution can be delayed. Expiry blocks new checks/downloads
while accepted local use and rollback remain available. Customer registration and business-flow acceptance
remain separate; everyday Roots dependencies are unchanged.

Alpha.5 retains [safe validation diagnostics](docs/contracts.md), a
[small tested starter](examples/starter/README.md), and named frontend startup
with isolated lifecycle.

It also includes the [native setup workflow](docs/native-setup.md):
one managed setup, read-only doctor, reusable foreground runner and exact Codex
Browser viewer handoff. It extends Ninja-Update with source refresh at the accepted
version and immediate durable run reports. The published alpha.3 instructions and
existing integrations remain supported. Exact installed and production HTTPS
checks belong in verification. Immutable alpha.3 tools report `migration_required`
before downloading alpha.4 or later; independently verified new tools support both families.

## Licensing and package names

From **0.1.4-alpha.4**, Daedlo-owned code,
documentation, examples and website source use **Apache-2.0**, subject to the
[licensing scope](docs/licensing.md) and preserved notices. The complete legacy
MIT grant and third-party notices remain in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `licenses/`. Published alpha.3
downloads retain their original `MIT AND Apache-2.0` terms. Customer applications
and their independently authored integrations remain separate.

Current source uses `@daedlo/runtime`, the `daedlo` CLI, `daedlo-engine`
(`daedlo_engine` in Rust), `@daedlo/release-tools` and `skills/daedlo`. Older
published kits keep their original `browser-driver` names and instructions.
Wire/report identifiers remain compatible. Read the [naming migration guide](docs/rename.md)
for CLI aliases, package imports and the required new-tools bootstrap before an
alpha.3 installation can use the renamed tools. Source naming does not imply a new
registry publication or customer dependency promotion. The repository is public
and welcomes community contributions. The [public-launch record](docs/public-launch.md)
records the retained-history decision, exposure review and repository protections.

## Questions and problems

[Open an issue on GitHub](https://github.com/givtaj/daedlo/issues/new). Everyone
can read it, so leave out passwords and private data.

We read every message, but we can't promise an answer or a date.
