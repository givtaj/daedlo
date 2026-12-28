# Daedlo alpha delivery — 23 December 2026

**0.1.4-alpha.14** adds these changes for people who write integrations:

- **Use your open Chrome tab.** `--use-my-open-chrome` connects to a tab you are
  already signed in to at the project's origin. **Disconnect** in the viewer
  leaves the tab and browser open.
  [CLI browser selection](contracts.md#cli-browser-selection)
- **Wait for single-page apps.** A project can export `ready()`. The CLI waits
  for it before the first step and, on timeout, says what the page showed.
  [First integration habits](agent-onboarding.md#habits-that-save-a-first-integration-time)
- **Read `passed`, not `ok`.** Every result says whether the step completed with
  a success outcome. [Read `passed`](evidence-reporting.md#read-passed-not-ok)
- **See the page when a step did not pass.** The report keeps up to 500 characters
  of the page's visible text and a screenshot, and the viewer shows both. Daedlo
  masks the form fields that it finds, but it can miss one, so look at the picture
  before you share it. The CLI turns this on for adapter projects;
  `pageEvidence: false` in the project turns it off.
  [Page evidence](evidence-reporting.md#see-the-page-when-a-step-did-not-pass)
- **See the first failed check.** An integration can call `recordFailure(check)`.
  The report and the viewer keep the first failed check, its step and whether a
  write was dispatched. [Public Node API](contracts.md#public-node-api)
- **Declare which commands write.** A command descriptor can say `writes: true`
  or `writes: false`. A Rust model that builds `CommandDescriptor` with a struct
  literal adds `writes: None` when it is rebuilt against this core. A managed
  installation must follow the order in
  [`START_HERE.md`](public-downloads/START_HERE.md).
  [Declared writes](evidence-reporting.md#connect-independent-verification-before-the-result-is-frozen)
- **Fill long text at once.** `fill(locator, value, { instant: true })` enters
  the whole value in one guarded step. [Public Node API](contracts.md#public-node-api)
- **Keep the earlier runs too.** `--report` keeps up to 1,000 completed runs, not
  only the last. `--exit-after-startup` ends the CLI after the project's startup
  checks.
  [CLI browser selection](contracts.md#cli-browser-selection)
- **Show a refusal as Refused.** The viewer shows a correct refusal with no write
  attempted as **Refused**, not Unknown, and counts a recipe's declared steps from
  the start. [Sample save](../README.md#start-here-run-a-sample-save)
- **Create a test issue on GitHub.** From a source checkout, the GitHub
  integration can create one issue titled `Daedlo check` in a private repository
  you name. Each step is checked before and after it acts, and the issue is read
  back through GitHub's pages.
  [GitHub integration](../integrations/github/README.md#create-a-test-issue-in-a-private-repository)

Alpha.14 keeps alpha.13's Playwright dependency closure and manager contract.
Install the alpha.14 tools separately, keep the accepted alpha.13 slot and tools,
and use the existing signed upgrade and rollback flow. The verification record
names the exact kit and its checks.
[Release verification](verification.md)

## Historical alpha.13 delivery — 27 November 2026

**0.1.4-alpha.13** added native fresh-fixture preflight for managed integrations.
Register a read-only selector, prepare a private request with a fresh generation,
and run `preflight` before setup or launch. The selector produces distinct
acceptance, health and live inputs. Each phase checks the prepared request
and registered source. An explicit application action is still required to save.
[Native setup](native-setup.md#prepare-a-fresh-fixture)

Install the alpha.13 tools separately, keep the accepted alpha.12 slot and tools,
and use the existing signed upgrade and rollback flow. The verification record
tracks the exact kit, installation and measured write counts.
[Release verification](verification.md)

## Historical alpha.12 delivery — 18 November 2026

The **0.1.4-alpha.12** release updated native status polling, managed
setup and the independent recovery example. The product's assisted onboarding
scope is macOS arm64 with Codex. Exact kit identities, installation checks and
publication status are recorded in [verification](verification.md).

- The CLI and Update page share one in-progress status observation. The
  controller distinguishes time spent waiting for the child, collecting its
  observation and verifying an installation. A safety decision takes a fresh
  measurement.
- Setup verifies signed runtime content with a restrictive POSIX umask such as
  `077`. A project can select an existing Chromium cache using
  `installation.playwrightBrowsersPath`. Doctor checks the directory and the
  installer records the executable selected by its installed Playwright copy.
- The managed starter measures drafts, requests, journals, unresolved writes,
  operations and leases independently of model observation. An unavailable
  measurement keeps the recovery decision unknown. Each integration needs its
  own equivalent evidence.

The upgrade from alpha.11 uses a separate **release tools bootstrap**. Safely
stop the existing owner, preserve its tools and store, and launch the verified
new tools against the same configuration. The Playwright dependency and manager
contract match alpha.11. Follow [native setup](native-setup.md) and the
[managed integration guide](managed-integration.md).

## Historical alpha.11 delivery — 11 November 2026

The alpha.11 release kit was **0.1.4-alpha.11**.

This release adds explicit reviewed abandonment for an owned session with failed
model observation, and reviewed model descriptor migration in the existing store.
Recovery requires fresh independent draft/pending-effect safety, preserves the
original report and closes only owned resources. Migration binds the complete
old/new descriptors and installation identities before activation, retaining
reports and the previous installation for rollback.

The new commands are delivered in **release tools**. Existing alpha.9 tools with
alpha.10 runtime require a separately verified tools bootstrap and safe stop of
the authenticated older owner. A runtime-only update does not add these commands;
new tools cannot retrofit a running older controller or bypass unknown safety.
The same registration, configuration, store, publisher trust and checkpoint must
be retained. See [native setup](native-setup.md), [abandonment](managed-abandonment.md)
and [model migration](model-migration.md).

The assisted macOS arm64 scope remains. This release does not change the
Playwright dependency closure or manager contract. Synthetic release acceptance
and customer incident recovery are separate; application-specific readback and
customer acceptance remain customer-side.

# Historical alpha.9 delivery — 9 November 2026

Release kit: **0.1.4-alpha.9**. Current publication and production acceptance
status are recorded in [verification](verification.md). Frozen source `30d2a98`
passed source CI and exact installed acceptance. Alpha.8 publication was held for
unmasked manual Access inputs; its frozen artifacts remain historical candidates.

Alpha.9 combines the workspace grid/finalization behavior with reusable Swagger
API driving, portable locked model sources and an exact-runtime standalone
launcher. It supports a bounded OpenAPI 3.0/3.1/3.2 JSON subset through Swagger UI
5; see the integration's compatibility table. Project configuration supplies
URLs, allowed operations and separate write authorization. Customer business
outcomes and persistence proof remain project-owned.

The explicit password parameter contract masks credential-bearing manual inputs
and clears them after submission. Existing models must mark sensitive fields;
text fields remain text. Descriptor defaults and recipe values remain public
metadata. Older runtimes reject the new type rather than displaying it as text.
The kit incorporates the reviewed Playwright 1.65.0, patched Node/npm and
deployment-tooling updates from the dependency security work.

The assisted macOS arm64 scope remains. Swagger uses the standalone CLI;
managed Ninja/native Swagger integration is not included. Existing managed flows
require their own regression, upgrade and rollback checks. Source checks,
exact installed artifacts, real Roots acceptance, hosted CI and public delivery
are separate gates recorded in [verification](verification.md). Preserve the
published alpha.7 kit, retained installations and everyday Roots dependencies.

## Historical alpha.7 delivery — 5 November 2026

Release: **0.1.4-alpha.7**. Status: **published assisted alpha; production acceptance passed**.
[Install](https://daedlo.com/install) · [Managed updates](https://daedlo.com/updates) ·
[Exact verification metadata](https://daedlo.com/downloads/0.1.4-alpha.7/release.json) ·
[Versioned release](https://github.com/givtaj/daedlo/releases/tag/v0.1.4-alpha.7)
(source access required). [PR #24](https://github.com/givtaj/daedlo/pull/24) is merged;
the repository remains private. Exact results belong in [verification](verification.md).

Alpha.7 distinguishes failed/unreachable observation from stopped ownership,
keeps unknown draft safety explicit and preserves sanitized reasons, run reports
and resource ownership. Fresh reads restore readiness without replay. Shutdown
still requires current execution, draft, archive and cleanup proof; the supervisor
can drain its own retained pause after fresh proof without resuming effects.

This is a **release-tools bootstrap**, not just a managed runtime update. Use a
separate verified tools directory with the same registration, configuration,
store, publisher trust and checkpoint after safely stopping the authenticated old
owner. Keep the old tools and installations for recovery. A new kit does not
hot-reload an already loaded adapter or bypass an unobservable session's guards.
See [native recovery and bootstrap](native-setup.md).

The assisted macOS arm64/Codex scope, protocol, model and managed configuration
contracts remain unchanged. Synthetic conformance does not establish a customer's
incident cause, application recovery, host-sleep durability or business acceptance.

| Gate | Observed result |
| --- | --- |
| Exact-source and publisher CI | PASS on Node 22/24 and metadata/secrets; merged tree equals the reviewed publisher head |
| Exact installed kit and references | PASS: runtime/tools/crate, both required native suites, 45 merged safety assertions and starter/evidence/managed references |
| Production tools bootstrap and upgrade | PASS: seven actual HTTPS alpha.6 → alpha.7 → alpha.6 checkpoints, fresh-manager restart, retained-slot rollback, source/configuration/trust/checkpoint/data preservation and owned cleanup |
| Public website and fresh installer | PASS: 36 HTTPS checks, 18 unchanged historical files, nine protected-path 404s, desktop/narrow browser and native clipboard, exact DOM-copied offline installer and 69 tools files |
| Ordinary signed-feed renewal | PASS: generation 27 retains every alpha.2–alpha.7 release entry and the existing publisher key; installer/update pages match the current signed catalog |
| Customer application acceptance | UNCONFIRMED: tracked separately in [acceptance #25](https://github.com/givtaj/daedlo/issues/25); publication does not complete customer retesting |

Immutable package source is `9cbff73ad1b8d5e64b11c7358050eebc3cd1d392`.
The ZIP is **311661 bytes**, SHA-256
`cb56901e85572c73dbbeb2c2566c97db31608fa15dd861704b674ef84ba1fd5e`.
The private GitHub prerelease and public download path hold the same three frozen
files. Publisher/status commits do not change them. All historical releases and
the existing publisher key remain intact. The independent notebook retained its
data across driver/manager changes; application-process restart durability and
customer fault recovery were not tested.

## Historical alpha.6 delivery — 28 October 2026

Release: **0.1.4-alpha.6**. Status: **published assisted alpha; production acceptance passed**.
[Install](https://daedlo.com/install) · [Managed updates](https://daedlo.com/updates) ·
[Versioned release](https://github.com/givtaj/daedlo/releases/tag/v0.1.4-alpha.6) ·
[Exact verification metadata](https://daedlo.com/downloads/0.1.4-alpha.6/release.json).

[PR #16](https://github.com/givtaj/daedlo/pull/16) adds expandable
shared recipe paths and complete ordered step previews. Grouping compares authored
command IDs and full parameters; viewing steps never executes them. Every recipe
retains its own availability and runs its complete guarded sequence.

No model, protocol, public API or managed configuration migration is required.
Viewer DOM ancestry changes; customer selectors tied to undocumented element
ancestry require their own review. The assisted macOS arm64/Codex scope and the
alpha.5 managed integration and reporting guidance remain unchanged.

The [verification record](verification.md) owns exact hashes and measured results.
Source and publisher CI, installed runtime/tools/references, signed publication,
seven actual HTTPS alpha.5 → alpha.6 → alpha.5 checkpoints and eight live website/
installer checks passed. The upgrade reused all 69 published alpha.5 tools files;
fresh-manager restart, retained-slot rollback, source/configuration/trust/data
preservation and owned cleanup passed. Desktop/narrow and lifecycle screenshots
were inspected. Customer application acceptance remains separate.

Immutable package source is `9f1210053c09ead91e0e71c3b3423c560a818ca1`.
The ZIP is **301268 bytes**, SHA-256
`536476e8a3f160d58b269873ffb6da55820e804357a95aa0f4358c9d5a515123`.
Publisher/status commits do not change these bytes. The public download path and
private GitHub release hold the same three files. Historical downloads and the
publisher key remain intact. Synthetic acceptance does not establish customer
business outcomes or application-process restart durability.

## Historical alpha.5 delivery — 26 October 2026

Release: **0.1.4-alpha.5**. Status: **published assisted alpha; production acceptance passed**.
[Install](https://daedlo.com/install) · [Managed updates](https://daedlo.com/updates) ·
[Versioned release](https://github.com/givtaj/daedlo/releases/tag/v0.1.4-alpha.5) ·
[Exact verification metadata](https://daedlo.com/downloads/0.1.4-alpha.5/release.json).

The scope remains assisted **macOS arm64 + Codex**. Alpha.5 adds an executable
managed custom-runner reference, private application-policy example, separate
model preflight and installation hooks, persistence-proof guidance and an optional
custom-runner report archive. The native injected session, protocol and managed
contracts remain unchanged. The in-memory cache remains limited to 16 completed reports; each report retains
at most 200 events. Archiving cannot reconstruct discarded history.

| Gate | Observed result |
| --- | --- |
| Source and publisher CI | PASS on Node 22/24 and metadata/secrets; reviewed publisher tree matches tested PR tree |
| Exact installed runtime and tools | PASS: browser 8, CLI 10, finalization 25, control 9, native 13; 69 tools/22 runtime files verified |
| Shipped references | PASS: starter 16, evidence 9, managed 8, real installation/hooks and independent review |
| Production upgrade | PASS: seven actual HTTPS alpha.4 → alpha.5 → alpha.4 checkpoints, restart, preservation and cleanup |
| Website and installer | PASS: 68 website tests, 14 browser and four layout checks; eight actual production checks and copied offline installer |
| Customer integration acceptance | Separate: native registration, customer upgrade/rollback and application fault coverage remain application-owned |

Immutable package source is `6577d8fd578c1df8f3cc74eb6436dc537061ba21`.
The ZIP is **298366 bytes**, SHA-256
`2d9cbae796edd4cd5967b76458020e3366fa9d33cc1eed65a3e1d523eb65122f`.
Publisher/status commits do not change those bytes. The private GitHub repository
holds exactly the same three release files as the public download path.
[Verification](verification.md) records the signed checkpoints, active deployment
and actual delivery evidence. Historical releases, licenses and trust identity
remain intact. Synthetic conformance does not establish customer business-flow
acceptance, database recovery or application-process restart durability.

## Historical alpha.4 delivery — 24 October 2026

Release: **0.1.4-alpha.4**. Status: **published assisted alpha; production acceptance passed**.
[Install](https://daedlo.com/install) · [Managed updates](https://daedlo.com/updates) ·
[Versioned release](https://github.com/givtaj/daedlo/releases/tag/v0.1.4-alpha.4) ·
[Exact public verification metadata](https://daedlo.com/downloads/0.1.4-alpha.4/release.json).
[Verification](verification.md) owns measured results and deployment identities.

The scope remains assisted **macOS arm64 + Codex** onboarding. Alpha.4 adds safe
field-level validation diagnostics, visible native startup, named frontend
isolation and a portable Rust/adapter starter with honest request/effect evidence.
The renamed tools use manager contract 2 and recover retained manager-1 slots.
Old alpha.3 tools refuse before download; use independently verified new tools
with the same configuration, registration, store, trust pin and checkpoint.

| Gate | Observed result |
| --- | --- |
| Exact-source and publisher CI | PASS on Node 22/24, including installed native/starter acceptance and metadata/secrets checks |
| Exact installed kit | PASS: 8 browser groups, 10 CLI, 25 finalization, 9 control and 13 native checks; 59 tools/22 runtime files verified |
| Shipped starter | PASS: 16 real-browser checks, exact Rust crate, independent readback and unresolved request evidence |
| Production upgrade | PASS: 7 checkpoints over actual HTTPS, old-client refusal, new-tools recovery, candidate restart, rollback, preservation and cleanup |
| Website and installer | PASS: 66 staged tests and 14 browser checks; 8 production assertions, live desktop/narrow inspection and exact copied installer with workspace preservation |
| Publication and renewal | PASS: retained generation 7 promotion followed by ordinary generation 8 renewal; all immutable entries preserved |
| Customer business-flow acceptance / normal Roots promotion | NOT RUN; outside this release's acceptance claim |

The immutable package source is `7bb3491aa49a7e9c8321e20db8904a75e7e63e03`.
ZIP `daedlo-0.1.4-alpha.4.zip` is **280,815 bytes**, SHA-256
`3676d52869a30fba57798afd64d64722b7c8ee1e622e56f52013adc4107a6e75`.
Later publisher/status commits do not change these package bytes. GitHub holds
exactly the ZIP, `release.json` and `SHA256SUMS`. The repository remains private.

The core uses Apache-2.0 with preserved legacy MIT/third-party notices. Older
release terms and downloads remain unchanged. Production generation 8 expires
`2026-10-31T07:40:19.539Z`; daily renewal stays at 04:23 UTC with the same pinned
publisher identity and retained high-water checkpoint. Expiry blocks discovery
and download, while accepted local use/rollback retain their normal safeguards.

The independent notebook is a conformance fixture, not customer acceptance.
Its separate in-memory app process preserved data across driver/manager changes;
this does not prove database recovery or application-process restart durability.
The next acceptance milestone remains one external builder's agreed useful flow
and negative case. No customer invitation, dependency switch or repository
visibility change is implied by this release.

## Historical alpha.3 delivery — 23 October 2026

Release: **0.1.4-alpha.3**. Status: **published assisted alpha with signed managed updates**.
[Install](https://daedlo.com/install.html) · [Managed updates](https://daedlo.com/updates.html) ·
[Versioned release](https://github.com/givtaj/daedlo/releases/tag/v0.1.4-alpha.3).
This is the retained alpha.3 decision record. Actual outcomes belong in
[verification](verification.md); the alpha.2 record below remains historical.

### Alpha.3 product decision

Keep the assisted **macOS arm64 + Codex** onboarding scope. Ninja-Update adds a
one-time managed registration, then **Check for updates → Install update → Ready →
Restart Daedlo** and **Revert update**. The agent reuses the accepted model, states,
flows, adapter, configuration, locks, instructions and custom skills. A candidate
builds and passes the registered disposable checks in a separate installation.
It does not rewrite the authored integration or application data.

The first registration and manager bootstrap remain assisted; alpha.2 cannot
upgrade its tools into a managed updater by itself. Active/paused runs, unsaved or
unknown drafts, stale source, failed compatibility and incomplete cleanup block
replacement. Revert selects the prior installation and its captured source;
it does not overwrite current authoring files or undo business writes. Keep the
accepted browser cache: the executable identity is checked, while linked browser
frameworks are not sealed. See [Operation Ninja-Update](operations/ninja-update.md).

### Alpha.3 release gates

| Gate | Actual evidence | Decision |
| --- | --- | --- |
| Source and distribution | Clean package source `558366b6`; public MIT/Apache notices; 37 installed portable-tools files | PASS |
| Source checks | 212 release tests and required quality checks; push CI [39936785918](https://github.com/givtaj/daedlo/actions/runs/39936785918) passed on Node 22/24 | PASS |
| Exact installed runtime | Eight browser/API groups, 10 CLI cases, 25 finalization cases and nine browser-control cases | PASS against the frozen alpha.3 kit |
| Representative application before publication | Eight checkpoints with exact installed tools: alpha.2 baseline, controlled candidate rejection, alpha.3 upgrade, rollback, source/data preservation, final reports, relaunch and owned cleanup | PASS; pinned synthetic Architecture Studio fixture |
| Frozen website | 49/49 tests; seven pages, three retained archives; 30-file manifest; 255 scanned public/nested archive items | PASS; no selected private-path, key/token or evaluation-draft signatures found |
| Public delivery | GitHub prerelease with exactly three assets; 27 served assets byte-identical on each of both website origins; nine private paths return 404 on each origin; CSP, nosniff and cache policies checked | PASS |
| Fresh published installer | All three HTTPS/GitHub assets match frozen bytes; exact START_HERE block passed with a fresh npm cache; ancestor workspace/repository manifests unchanged; all 37 installed tools files and public trust pin match | PASS |
| Published customer update | Actual production HTTPS feed/assets and freshly downloaded tools; eight checkpoints: authenticated alpha.2 baseline, controlled rejection after real checks, normal alpha.3 discovery/upgrade, rollback, unchanged source/data/tools, four final reports, relaunch and cleanup | PASS; visible Updated/Reverted control and viewer inspection passed |
| External-customer and ordinary Roots adoption | No external-customer fixture or everyday Roots promotion performed | NOT RUN / outside this release's acceptance claim |

GitHub publication completed at `2026-10-23T10:20:58Z`. The initial Cloudflare version
`7a4d7da7-6f12-45c9-9f73-52ad898c3c52` served 100% of the existing Daedlo Worker;
deployment `ad90348b-91d6-4711-b1d2-bb979cf15e4d` was created at
`2026-10-23T10:20:50.900528Z`. Hosting recovery and live receipts belong in
[website hosting](website-hosting.md). The static site does not host an application
database. The rc.1 demo and alpha.2 downloads retain their original bytes.

### Alpha.3 package and feed identity

The ZIP is `daedlo-0.1.4-alpha.3.zip` (**206,234 bytes**), SHA-256
`f569bc0c84bf1b7ac5efe59c610916ac8ab0d5bb3322ed520114d8880262b190`, built once from
`558366b6b4de9a158a9ad49bb7b45d3080d5497e`. Later publication/status documentation
does not change this package identity. The frozen website manifest SHA-256 is
`073ddd3adf5f98338a6eae3e6fe54b5c173eb5dc93b14f35933abe890802d99f`.

The initial production [preview catalog](https://daedlo.com/updates/preview.json) had
generation **1**, publisher `daedlo`, and key `daedlo-release-2026-10`. Its raw-file
SHA-256 is `09fcadcbbf1a7bcdb6300d8489faf4949477997550e0a4993ab553c40e22e80e`.
The [reviewed public trust metadata](update-trust/production.json) and bundled PEM
provide the pin; a key and checksum from the same unverified page are insufficient.
Both immutable alpha.2 and alpha.3 releases remain in the signed catalog.

The initial catalog specified expiry at **2026-10-30T10:16:16Z** and has been
superseded by successful generation-2 and generation-3 renewals. Daily GitHub
Actions renewal is active at 04:23 UTC, with a strictly increasing generation and
at most seven days' validity. [Verification](verification.md) records the current
catalog identity, checkpoint restoration and consumer/regional checks. Expiry
blocks new discovery/downloads while the installed session and existing local rollback remain available, subject to their
normal integrity and safe-boundary checks. The signing key is retained locally and in a GitHub repository secret;
an independently recoverable off-device backup has **not been verified**. Do not bypass expiry or silently
replace the publisher pin to recover.

The published customer run completed at `2026-10-23T10:26:35.780Z` with a pinned
Architecture Studio synthetic fixture. It preserved 119 application-source files,
18 accepted integration files and 23 registered files. Both driver shutdown and
relaunch preserved the attached application; final owned application/browser/server
cleanup then completed. The baseline was explicitly selected from the authenticated
alpha.2 entry for the test; subsequent discovery used the normal production
provider. No injected fetch transport or production application data was used.

### Alpha.3 follow-up milestone

The scoped alpha.3 delivery is complete. Next, onboard one external builder's
agreed useful flow and negative case. Measure setup time,
agent interventions and repeat-run success. Each customer needs an agreed
disposable fixture and flows before claiming preservation or upgrade acceptance.
Independent human onboarding, external customer adoption, Linux/Windows customer
onboarding and Claude Code acceptance remain unproven. No invitation or customer
message is implied by these release operations.

## Historical alpha.2 delivery — 21 October 2026

Release: **0.1.4-alpha.2**. Status: **published assisted alpha**.
[Install](https://daedlo.com/install) · [Versioned release](https://github.com/givtaj/daedlo/releases/tag/v0.1.4-alpha.2).
This retained record describes alpha.2 at its publication. Actual test outcomes belong
in [verification](verification.md); historical records keep their original scope.

### Product decision

Bring one existing feature. Your coding agent connects it to a repeatable browser
flow; you watch the browser and inspect evidence of what happened.

The first alpha is assisted onboarding on **macOS arm64 with Codex**, Node 22 or
24, Rust 1.96.0 and matching Playwright Chromium. The agent explicitly reads the
complete packaged skill; automatic discovery is not required or claimed. Each
application supplies its Rust model, JavaScript adapter and appropriate evidence.
One agreed useful flow and its relevant negative case are the onboarding unit.

The public MIT/Apache licensing path continues. The separate restrictive
evaluation draft is excluded. Authored flows run locally without a model API key.
Paid subscriptions, hosted browser execution, Linux/Windows onboarding, Claude
Code onboarding, universal framework support and everyday Roots adoption are
separate expansion work. Linux CI remains required technical verification.

### Where the product stands

| Track | Observed state | Alpha consequence |
| --- | --- | --- |
| Public `0.1.2-rc.1` | Existing versioned public preview; 11 October exact-package and Architecture Studio evidence recorded | Keep its immutable bytes and historical claims; do not relabel it as this alpha |
| Everyday working checkout | Extensive pre-existing work, including `0.1.2-eval.1` review-only terms and website/integration files | Preserve it; do not commit or publish its mixed working tree |
| Shared runtime fixes | Clean isolated branch `codex/daedlo-roots-fixes`, checkpoint `a563871`; packaged implementation `42ef2a3` | Base alpha on these fixes for explicit empty fields, canonical recipe context, visible actions, CLI ownership and final Pause/Stop handling |
| Roots adoption | Independent migration/recovery work remains incomplete; some earlier raw application receipts are unavailable | No normal dependency switch or current Roots acceptance claim |
| Remote CI at audit | Main `7e3e48d` failed on missing portable `presentation.md`; alpha base includes its packaging repair | Run CI against the selected alpha commit; historical green runs do not satisfy this gate |

The dedicated branch is `codex/daedlo-alpha-release`. Version 0.1.4 avoids sorting
below the existing roots.8 candidate. Alpha.1 passed technical and real-application
checks but was withheld after its installer modified an ancestor npm workspace.
Alpha.2 uses an explicit install prefix and disables workspace targeting; a real
nested-workspace regression and the shipped installer prove the ancestor manifests
remain unchanged.
The integration owner controls version fields, lockfiles, entrypoints and release
assembly. Existing application pins and live services remain untouched.

### Release gates

| Gate | Required evidence | Current decision |
| --- | --- | --- |
| Reviewed source | Clean committed source; complete portable guides/notices; one recorded package identity | PASS: clean package source `044e76d`; exact public notices/digests reviewed |
| Source checks | Runtime, Rust, release, archive and source Chromium suites | PASS: local source checks and Node 22/24 CI |
| Exact installed bytes | Eight browser/API groups plus CLI ownership and finalization/control regressions against the installed runtime | PASS: frozen alpha.2 kit and exact installed checks |
| Complete distribution | Clean runtime/crate bundle, portable tools, full skill, public ZIP and trustworthy digests; actual START_HERE block succeeds | PASS: frozen alpha.2 kit and exact installed checks |
| Real application handoff | Pinned Architecture Studio synthetic fixture: invalid input causes zero writes; save/read-back/reload; export evidence; owned shutdown and relaunch/repeat | PASS: seven fresh Architecture Studio acceptance checkpoints; final integrity and cleanup |
| Remote CI | Selected alpha commit on the existing Node 22/24 Linux matrix, including complete public-kit assembly | PASS: source `044e76d`, runs 39634235043 and 39634245064 |
| Public delivery | Reviewed versioned release/download, visible install journey, live digest read-back and rollback identity | PASS: live alpha site; all 21 served assets match on both origins; seven boundary paths return 404 |

Publication requires all required gates to pass. A setup failure, absent receipt
or historical result is not a passing gate. Keep failed runs and later corrections
as separate evidence. Do not invite customers or send messages as part of these
technical checks.

### Alpha onboarding acceptance

1. Obtain the versioned kit and independently verify its digest. Run the actual
   supplied installation instructions in a fresh directory.
2. Agree one existing application flow; reuse its recorded model and decisions.
   Keep the integration, browser session, ports and synthetic data separate.
3. Demonstrate invalid input with no write, a successful write with independent
   persistence read-back, and reload with exact persisted fields visible.
4. Exercise relevant controls and distinguish execution, outcome and effect.
5. Save durable evidence and launch instructions. Close only owned resources,
   verify attached services survive, relaunch, and repeat the accepted flow.
6. Record actual setup assistance, unsupported cases and a direct support contact
   in the existing customer conversation. Email delivery is not yet verified.

Measure time to the first verified flow, interventions needed, repeat-run success
and whether another agent can use the handoff. No customer adoption, revenue or
self-service onboarding result is claimed before those observations exist.

### Release identity and next product milestone

The tested ZIP is `daedlo-0.1.4-alpha.2.zip` (160,545 bytes), SHA-256
`b9555b6b237ac437f62b984f6994e3ef12ba4e8f95b730f52c9aa9313a375ee1`.
It was built once from clean `044e76df10e90c68e9e3c7ff35e7c63a62354c60`;
later documentation/website commits do not change this package identity.
Cloudflare version `8eebf633-35e6-498a-ae19-67f867c1b878` serves 100% of the
existing Daedlo Worker traffic. The prior static version remains the compatible
rollback; see [hosting](website-hosting.md). No application database is hosted by
this site. The historical rc.1 download and recorded demo remain unchanged.

The next product milestone is an assisted onboarding with an external builder:
agree one useful existing flow and negative case, measure elapsed setup time and
agent interventions, verify the repeat run, and collect the builder's evidence
assessment. This release has technical and representative application acceptance;
external customer adoption has not yet been demonstrated. Contacting or inviting
people is separate work and has not been performed. Use the findings to choose
the next platform or onboarding improvement before expanding the support claim.
