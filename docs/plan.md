# Implementation plan

## Runtime Foundations · December 2026

The proposed Universal release follows one saved run from execution to reopened
history. Local candidates cover terminal publication after cleanup and run-bound
Stop during observation loss. The remaining milestones cover the existing sample
save in a target-scoped journal, isolated canary and exact-package acceptance.
The [verification record](verification.md) identifies which source checks have run.

As of December 9 the recorder and run-bound Stop are on `main`, and the
standalone recorder is packed from the shared runtime in `packages/runtime/src`.
Published Universal identities are unchanged: workspace alpha.7 with recorder
alpha.6, and standalone recorder alpha.7. Recorder `0.1.0-alpha.8` on `main` is
an unreleased candidate. Its exact-package check records one notebook run into
the published alpha.7 workspace. Managed launch from the workspace,
authenticated History, the target-scoped sample save and the isolated canary
remain open. Publishing alpha.8 is a separate maintainer decision.

### Later acceptance gate for a Fargate runner

Before claiming Fargate support, record the intended Linux task definition's
`runtimePlatform.cpuArchitecture` and the matching runner image digest and
platform (`X86_64` / `linux/amd64` or `ARM64` / `linux/arm64`). Selection of
the actual target architecture is pending. Local and hosted Compose checks have
their own platform evidence.

In a separately authorized environment, run the exact candidate in a disposable
Fargate task against a Swagger fixture hosted in a separate task. Exercise an
agreed, allowlisted write and its refusal case. Independently read the fixture
back to verify one stored record and zero additional writes from the refusal.
Preserve the run IDs, completed reports, readbacks and package/image identities
outside the runner's ephemeral storage. Verify the reports can be reopened
after the runner exits, record a clean exit and check that the target task
remains usable. This gate awaits execution.

## Explicit native recovery and model migration — 2026-11-10

The local candidate adds reviewed abandonment of an idle, independently safe
owned session and explicit review/activation of changed model descriptors in the
same installation store. Ordinary Stop and Refresh guards remain in place.
Source checks and synthetic browser verification are recorded in
[verification](verification.md#managed-abandonment-and-reviewed-model-migration--2026-11-10).
Exact candidate-tools acceptance passed, including both new browser flows and
owned cleanup. The implementation is complete locally with review and frozen
artifact identities. Hosted CI, release publication and customer application
acceptance remain separate; the prepared support reply does not claim delivery.

## Local Compose service candidate — 2026-11-10

The owner requested Daedlo as a service such as `app-daedlo` alongside
an application's PostgreSQL, API, Swagger and staff portal. Prepare a local source
image with the existing runtime, Chromium and a customer-owned Linux model/adapter.
Preserve the native path and keep Compose responsible for sibling services.

- Add explicit container binding and published-loopback-origin validation.
- Provide a generic runtime image, matching model SDK and customer Compose guide.
- Verify the independent two-service fixture through real Chromium, save/readback,
  shutdown evidence, sibling preservation and restart without replay.
- Add native Linux ARM64 and AMD64 CI for runtime/SDK images and real Compose
  browser acceptance, retaining only sanitized status and image-identity artifacts.
- Local current-source acceptance and disk-safety checks pass. [PR #42](https://github.com/givtaj/daedlo/pull/42)
  is open and both hosted architecture jobs passed the full Compose flow.
  [Verification](verification.md) binds the observed run and source revision;
  final PR checks remain required before integration. Registry publication and
  actual customer integration remain separate unrun work.

## Website public launch rounds — 2026-11-10

- [x] R0: inspect live site/release and establish an isolated website owner.
- [x] R1: add public source/contribution paths and generic onboarding, preserving the main Codex entrypoint.
- [x] R2: add released-capability highlights and a clearly separate development roadmap.
- [x] R3: feature inspected Roots recording evidence with candidate provenance; archive the original demo HTML unchanged.
- [x] R4: reconcile the final alpha.10 publisher, review the combined diff and verify exact staged assets and browser presentation.
- [x] R5: pass protected integration, publish through the existing workflow and verify the production site and retained download/feed identities.

All rounds are complete, with [local verification](verification.md#website-public-launch-update--2026-11-10)
and [production evidence](verification.md#website-public-launch-production--2026-11-10).
Runtime, storage and Compose work
retain their existing owners; the site must not describe their candidates as
shipped until their release records establish delivery.

## Alpha.10 published — 2026-11-10

The reviewed restart/status and Swagger fixes are merged through PR #36; PR #37
pins the accepted kit and signed publisher. The GitHub prerelease, public install
page and signed update feed now offer alpha.10 with every historical download
retained. Independent public installation and the complete production HTTPS
upgrade/restart/rollback drill are verified. Merged CI is linked separately in the
verification record. The release
keeps alpha.9's manager contract and third-party dependencies unchanged.


## Alpha.10 integration and release — 2026-11-10

The owner authorized review, protected-PR merge and publication. Prepare the
restart/status fixes as alpha.10, verify the exact installed runtime/tools/model
and unchanged alpha.9 updater through restart and rollback, then publish the
frozen kit through the existing signed feed and retained-history workflow.
Record actual results in verification; customer-specific acceptance stays separate.

## Development restart and connection clarity — 2026-11-10

The owner requested restart-friendly alerts and sidebar status circles for
developers who rebuild APIs/sites during a session. The local candidate separates
viewer/browser/application observation/image status, retains completed results,
reports explicit viewer closure, and recovers through fresh reads without replay.
Swagger selection reveals collapsed/virtualized operations through its guarded
layout navigation, supplies safe actionable errors, and explains read-only success
without suggesting a failed persistence check.

Implementation and local Node/Rust/browser verification are complete on
`codex/dev-restart-alerts-20261110`, based on `d614e6f`, in
`artifacts/worktrees/dev-restart-alerts-20261110`. See the dated verification
entry for actual failing assertions, passing checks and limits. Independent review
covered lifecycle/result attribution and guarded Swagger navigation. The primary
checkout and other worktrees remain preserved. This is an unpublished source
candidate; exact installed-package verification, hosted CI, integration/release,
and customer-side acceptance remain separate gates.

## Public repository launch — 2026-11-10

- [x] Refresh source/history, images, GitHub text and all available release/CI downloads.
- [x] Verify exact-main CI, Apache-2.0 notices and contributor links.
- [x] Open the existing repository with explicit owner authorization, retaining history and release identities.
- [x] Apply and read back effective main rules, external-contributor approval and public security controls.
- [x] Verify anonymous access and preserve the primary checkout, accepted alpha.7 and live Roots setup.

The source repository is public. [Measured launch verification](verification.md#public-repository-launch--2026-11-10)
records the bounded audit, actual settings and historical limitations. Source
access does not promote customer dependencies or republish an installed kit.

## Alpha.9 production release — 2026-11-09

- [x] Merge the tested generic Swagger source and corrected path validation.
- [x] Freeze and verify the exact runtime/core/tools kit, isolated Roots, and recovery.
- [x] Pass source and publisher review/CI plus the exact staged website and installer.
- [x] Publish the exact private-repository GitHub prerelease and verify its tag/bytes.
- [x] Merge the reviewed publisher policy without rebuilding the accepted kit.
- [x] Obtain explicit release-owner approval and promote with the existing key/Worker.
- [x] Verify actual public HTTPS files, visible website, copied installer and cleanup.
- [x] Pass all nine production HTTPS upgrade/migration/restart/rollback checkpoints.

Alpha.9 is live at [daedlo.com](https://daedlo.com/install.html), signed generation 28. All historical downloads and trust are retained. The exact measured results,
immutable inventory and supported limits are in [verification](verification.md).
The Swagger integration remains standalone and uses its documented OpenAPI
subset; richer compatibility and managed Swagger onboarding remain future work.

## Historical alpha.9 Swagger release preparation — 2026-11-09

Prepare a new coherent candidate from current main, incorporating generic Swagger,
portable exact-runtime/model delivery, explicit password fields and the reviewed
dependency updates. Preserve the held alpha.8 artifacts and published alpha.7.

- Freeze clean source after test-first release fixes and affected regressions.
- Verify the exact installed runtime/tools/core crate, standalone Swagger CLI,
  three OpenAPI versions, request safety, masking and independent effect evidence.
- Rebuild the isolated Roots model and exercise the agreed real UI/API flows.
- Verify pinned alpha.7 to alpha.9 tools bootstrap, upgrade and rollback.
- Obtain hosted CI for the reviewed source and prepare new immutable publication
  identities without activating the held alpha.8 publisher policy.

Measured status belongs in verification; no publication is claimed by this plan.

## Reusable Swagger API driver — 2026-11-09

The owner requested Swagger driving across projects, using Roots as one training
fixture. Implement a standards-based catalog, Swagger UI 5 adapter and reusable
Rust model with project-owned permissions/authentication/persistence assertions.
Support bounded OpenAPI 3.0/3.1 and current 3.2 capabilities explicitly; do not
claim every OpenAPI feature or every Swagger UI version. See the
[compatibility, model and source workflow](../integrations/swagger/README.md).
Actual checks and remaining gates belong in verification. This is a source
candidate; no release, everyday Roots dependency change or publication is implied.

## Alpha.8 preparation — 2026-11-06

The owner authorized merging the new grid and preparing the next release while
keeping verified alpha.7 intact until the exact replacement passes the same Roots
acceptance checks. Publication, repository visibility and everyday Roots pins are
outside this preparation.

- [x] Reconcile grid/state-map fixes with current main and preserve finalization.
- [ ] Freeze coherent alpha.8 source and pass exact installed kit/reference checks.
- [ ] Rebuild the isolated Roots model against the exact alpha.8 crate; rerun save,
  stale no-write, keyboard flow, reload, responsive grid and connection recovery.
- [ ] Verify the reviewed source and merge CI, record immutable artifact identities
  and retain the accepted alpha.7 installation and live application services.

## PR #23 private preparation integration — 2026-11-06

Reconcile [PR #23](https://github.com/givtaj/daedlo/pull/23) with merged main
`b3d4e575`, preserving the retained-history decision and all dated verification
records. The owner authorized finishing and merging this preparation while
keeping the repository **private**. No visibility or settings change, release,
website deployment or customer dependency promotion is part of this integration.

- [x] Preserve alpha.7 delivery and PR #22's runtime changes and CI-trigger regression.
- [x] Refresh launch guidance to require passing checks on the exact selected source;
  the October 30 account blocker is historical, superseded by passing #22 main CI.
- [x] Verify source quality and 54 focused audit, metadata and licensing regressions;
  read back current private settings without mutations.
- [x] Fix the installed naming-guide link after CI and local reproduction; all eight
  release-tools archive/consumer checks pass with unchanged assertions.
- [ ] Complete exact-head PR CI, merge and resulting main CI, tracked on #23.
- [ ] For any future public launch, obtain separate visibility authorization,
  refresh the exposure inventory and verify the public-only controls after switching.

See [measured results and limits](verification.md#pr-23-private-preparation-integration--2026-11-06).
The October 30 image/history/external-asset audit is retained as dated evidence,
not a November 6 refresh. Independent dependency and viewer-grid work remains in
its owners' separate checkouts. Customer acceptance remains open in
[#25](https://github.com/givtaj/daedlo/issues/25).

## PR #22 integration checkpoint — 2026-11-06

The owner authorized reconciliation and merge of [PR #22](https://github.com/givtaj/daedlo/pull/22)
with current main. Isolated merge source `0386f517c34c8fbdfa98f3df7e9d9332b1cc8019`
contains authoritative PR head `d4defb6` and main `04de789c`; both dated plan and
verification histories are retained. The existing stalled-finalization, bounded
close and resource-ownership changes remain scoped to #22. Alpha.7's native
observation/recovery implementation and exact-installed checks are retained.

Local source, Rust, real-browser and exact-installed package checks PASS; see
[the measured checkpoint](verification.md#pr-22-reconciliation-and-exact-installed-verification--2026-11-06).
Hosted checks, independent review and the merge identity are tracked on #22.
The independently owned viewer-grid change follows #22 and must reconcile its
active/finalized-run presentation against that merged source.

Public alpha.7 already contains #19–#21. The October 30 pilot checklist below is
a historical preparation record: its alpha.6 delivery state and Actions account
blocker are not current evidence for main. The new local engineering package
retains source version `0.1.4-alpha.7` but has different bytes from the immutable
published release; it is not a customer distribution or update-feed entry.
Customer acceptance remains open in [#25](https://github.com/givtaj/daedlo/issues/25).
Normal Roots promotion, release publication and public repository visibility
remain separate work.

## Alpha.7 delivery — 2026-11-05

The owner explicitly authorized merging and publishing alpha.7 after the native
status/recovery source fix. Preserve every previous release, source record and
publisher trust/checkpoint. Customer incident recovery remains separate.

- [x] Prepare coherent alpha.7 versions and tools-bootstrap guidance.
- [x] Require exact installed observation coverage and retain shipped reference gates.
- [x] Extend the isolated alpha.6 → alpha.7 → alpha.6 drill with new tools.
- [x] Freeze clean source; pass exact installed, upgrade/rollback and current-source CI.
- [x] Pin reviewed immutable assets in the existing publisher workflow.
- [x] Merge, publish and verify actual public download/install/tools bootstrap/update/rollback.

Actual results belong in [verification](verification.md#alpha7-production-delivery--2026-11-05).
Customer acceptance remains open in [#25](https://github.com/givtaj/daedlo/issues/25):
native observation/recovery, frontend stop isolation, managed upgrade/rollback,
detached-document faults and effect-status/report integration. A named-session
picker remains triage only. No customer acceptance is inferred from publication.

## Native observation recovery — 2026-11-05

- [x] Reproduce misleading stopped/dirty status with regression-first assertions
  and an independent real-browser fixture.
- [x] Separate observation failure/unreachable child state from ownership, preserve
  sanitized reasons and restore readiness through fresh reads without replay.
- [x] Preserve unknown-safety guards, cleanup failures and supervisor-owned pause
  recovery; pass affected Node/Rust, packaging and browser checks and independent review.
- [x] Document current-session recovery, hard-owner-loss limits and the public
  synthetic reproduction contract.

The local source checkpoint below is historical. Alpha.7 now delivers the reviewed
fix; [actual source results](verification.md#native-observation-status-and-guarded-recovery--2026-11-05)
and [production verification](verification.md#alpha7-production-delivery--2026-11-05)
remain distinct. Publication does not repair an already loaded customer adapter,
establish the cause of an application error or complete customer acceptance.
## November 1–7 pilot checklist — prepared 2026-10-30

**Next result:** one customer QA participant completes one useful existing website
flow, checks its business result independently, then repeats it on a later day.
A participant was nominated; availability, macOS arm64/Codex access, the website,
flow, negative case and disposable environment were not yet confirmed.
Codex owns preparation, integration and evidence; the maintainer owns coordination
and merge/release decisions; the customer owns application permission, behavior
and data.
No outreach, merge, publication or everyday Roots promotion occurs under this plan.

Inspect the customer's existing QA setup, integrations, models and records; reuse
them where available. Prior feedback does not establish installation or acceptance.
The customer must designate its private acceptance record, preserving team conventions.

The October 30 scope prioritizes this Daedlo pilot. Teaching runtime, hosted
services, platform/framework expansion and unrelated integrations are outside
this checklist. Roots feature work and ordinary driver promotion remain separate.
Use an existing stable, pinned Roots fixture only for isolated internal verification.

### Current state and prioritized fix backlog

The [installed replay follow-up](verification.md#pr-22-review-and-installed-safety-replay--2026-10-30) closes F2 locally and records the independent #22 review. Hosted CI, final pilot packaging and customer acceptance remain open.

The [October 30 reconciliation](verification.md#november-pilot-current-state-reconciliation--2026-10-30)
is the evidence checkpoint. Main is `16d050c8`; #19–#21 are merged. #22 is
implemented at `19f9cae`, open, with historical local passes and blocked hosted CI.
The public alpha.6 kit predates these fixes. Do not implement them again.
Statuses below describe the named gate: FAIL means an exercised check violated
its assertion, BLOCKED means a missing prerequisite, NOT RUN means no
current execution. Historical source PASS does not pass a new package or user gate.

| Priority / item | Owner | Evidence/source | Dependency | Status | Verification and finish condition |
| --- | --- | --- | --- | --- | --- |
| P0 / F1: bring accepted safety fixes into the pilot kit | Codex integration owner; the maintainer decides merge/release | [#19](https://github.com/givtaj/daedlo/pull/19), [#20](https://github.com/givtaj/daedlo/pull/20), [#21](https://github.com/givtaj/daedlo/pull/21), [#22](https://github.com/givtaj/daedlo/pull/22), [alpha.6](alpha-release.md) | F2, B2–B3; explicit integration decision | BLOCKED — alpha.6 lacks required fixes | Freeze a new candidate containing Stop/Close dispatch protection and Pause reauthorization (#19), current/retained run attribution (#20), retryable viewer capture cleanup/startup handle (#21), and pending/stalled evidence/cleanup, cooperative Stop, bounded close and retained dependencies (#22). Finish only after exact-package gate P passes; alpha.6 stays immutable. |
| P0 / F2: replay new safety checks against installed bytes | Codex; same integration owner for harness/CI edits | `tests/installed-controls-acceptance.mjs`, `tests/release-acceptance.mjs`, `packages/runtime/tests/viewer-finalization-browser.mjs` | Choose reviewed #22-based candidate; see proposed fix below | PASS — local replay at `d8bc681`; final pilot gate remains open | Add narrow installed-consumer coverage for A1/A2/A3/#22 using existing import-only substitution/public entry patterns. Record original/copied check hashes and measured installed runtime provenance. First show a meaningful failing harness assertion that catches omitted suites or source-byte fallback; then preserve all behavior assertions and pass exact installed checks. |
| P0 / F3: review #22 and obtain actual hosted CI | Codex reviewer/integration owner; the maintainer for account/merge decisions | [PR #22](https://github.com/givtaj/daedlo/pull/22), [blocked run](https://github.com/givtaj/daedlo/actions/runs/40933635218), `.github/workflows/ci.yml` | Actions availability; any review/harness changes at final head | BLOCKED — local source review PASS; hosted account gate persists | Independent current-head review plus successful Node 22, Node 24 and metadata/secrets jobs, with test steps/logs. Recheck head/base before explicit merge decision, then require resulting main CI. Keep all existing checks and #22 trigger policy. |
| P1 / F4: installation, recovery and delivery rehearsal | Codex | [native setup](native-setup.md), [managed acceptance](managed-integration.md#customer-run-acceptance), [evidence guide](evidence-reporting.md) | Frozen candidate containing F1's code, F2/F3 and disposable integration | NOT RUN — new candidate | Pass B3 against installed tools/runtime/crate/model/browser, with visible UI inspection, reports, cleanup, restart and applicable update/rollback. Fresh integration on a warm machine is not fresh-machine evidence. |
| P1 / F5: fix observed customer pilot friction | Customer QA participant and Codex; the customer owns app/model policy | B4–B5 observations, customer QA setup/records where available and prior feedback | Confirm B1; observe actual sessions | BLOCKED — no observed pilot | Capture reproduction, expected/observed behavior and owner; rank by preventing useful completion, false evidence, setup effort and repeat use. Only demonstrated blockers receive minimal regression-first fixes and rerun. No invented application faults or broad feature cycle. |

F2 is a preparation gap found by reading the harness: its copied checks currently
cover older CLI/finalization/control tests, and installed viewer checks cover
frontend/recipe paths. The new finalization suite directly imports source; setting
an environment variable alone cannot prove installed-byte coverage. Reuse the
existing public import substitution and `CLI_TEST_RUNTIME` support, including
imported helpers, rather than maintaining a second behavioral test implementation.
This review found no additional demonstrated runtime defect. A new behavior fix
must retain its genuine failing assertion before implementation.

### Five work blocks (historical proposed dates)

| Block | Owner | Evidence/source | Dependency | Status | Verification method and finish condition |
| --- | --- | --- | --- | --- | --- |
| B1 / Nov 1: freeze participant and one workflow | Maintainer + customer QA participant; Codex prepares | Recorded participant prerequisite; customer model/flow records where available; [onboarding](agent-onboarding.md) | Customer permission and participant availability | BLOCKED | Confirm participant alias, macOS arm64 + Codex, website/environment, flow/command IDs, expected useful result and independent readback, safe negative case with no write, disposable data and cleanup owner. Reserve 45–60 minutes plus a short later-day repeat. Reuse prior agreements; do not infer permission for employer production writes. |
| B2 / Nov 1–2: reconcile, review and choose integration | Codex; the maintainer decides merge | October 30 checkpoint, F1–F3, exact workflow | Actions allowance and independent review | BLOCKED | Inspect actual hosted CI availability after the account restriction is resolved; use one bounded rerun/current-head run without a retry loop or account changes. Record head/run/attempt and all three job results. Review existing #22, prepare F2, then obtain an explicit merge decision and verify resulting main. |
| B3 / Nov 2–3: freeze and rehearse unpublished kit | Codex integration owner | Existing release harness, native lifecycle and installed receipts | B2, F2; B1 for application-specific rehearsal | NOT RUN | Gate P below: clean source, exact artifacts, isolated install and browser/owner checks; write executable paths/commands into the customer's designated handoff. Internally rehearse the selected positive and safe negative flows with reload/readback after B1 and before B4. Keep candidate, test feed/trust and stores separate from production and retained accepted installations. |
| B4 / Nov 3–5: observe first session | Customer QA participant operates; Codex observes/assists; the maintainer coordinates | Shipped candidate instructions and the customer's designated acceptance record | B1 + P, permission for selected flow/data | BLOCKED | Follow protocol below; record actual timings, every human/agent intervention, reload readback, safe negative result, evidence comprehension and owned cleanup. No participant PASS from an internal fixture. |
| B5 / later day, Nov 5–7: repeat and decide | Same participant; Codex records; the maintainer decides | B4 record and preserved package/handoff | B4; separate-day availability | BLOCKED | Reconnect without replay, repeat using documented operation/duplicate rules, read durable evidence, and let a different chat resume the handoff. Record usefulness/reuse assessment and the pilot go/no-go against observed results. Missing participants keep acceptance blocked; they do not establish a product outcome. |

### Gate P: technically verified pilot package, separate from publication

**Current status: NOT RUN. Owner: Codex. Dependencies: B2/F2 and chosen candidate.**
All applicable checks below, including internal rehearsal of B1's selected customer
positive/negative flows with independent reload/readback, must pass on the final
frozen bytes before B4; link results in
`docs/verification.md`, retaining earlier dated receipts. No gate is satisfied by
planned counts or alpha.6/source-only passes. The maintainer's explicit release/publication
decision follows technical readiness; this plan keeps the candidate unpublished.

1. **Source and hosted checks:** use the complete existing CI on the final head:
   `npm run check`, runtime/release/owner/guard tests, locked Rust build/tests,
   `cargo fmt --all -- --check`, Clippy with warnings denied, notebook/starter/
   managed/evidence checks and all affected real-browser suites. Retain Node 22/24
   and metadata/secrets jobs. For focused local runtime checks use
   `node --test --test-concurrency=1 packages/runtime/tests/*.test.mjs`.
   A1, attribution, A3 and #22 browser checks must remain in CI and installed replay.
2. **Exact artifacts and install:** follow the existing `.github/workflows/ci.yml`
   bundle/tools/public-kit steps with `allowDirty:false`, `runReleaseAcceptance`
   with independently recorded manifest/tools digests and fresh output, plus
   `tests/alpha4-installed-starter.mjs` with that same bundle/tools pair. Include F2.
   Version selection is pending; do not reuse alpha.6's public identity for changed
   bytes. Verify notices, portable skill/references and all retained inventories.
3. **Identity receipt:** record clean source commit/tree/source inventory; version,
   ZIP/manifest/runtime/crate/tools digests and tools `SOURCE.json`; installed
   public runtime entry/version and measured `runtimeBuild`; model/adapter/source
   and lock identities, compiled engine SHA-256; application revision and fixture;
   macOS version/arm64, Codex version, Node/npm/Rust, Playwright and actual Chromium
   version/executable identity. Keep customer identities and reports private.
4. **Guided lifecycle rehearsal:** use [native commands](native-setup.md) with the
   exact installed tools path and reviewed registration: verify bundle, scoped npm
   install with `--prefix` and `--workspaces=false`, doctor → setup → start → status
   → returned startup/viewer URL → stop. Check ancestors' manifests/locks unchanged.
   Record dependency/cache/permission/authentication needs. Use a headed controlled
   browser from the outset for manual sign-in. Reopen/start/status must reuse the
   owner without replay. Run safe restart; use compatible retained predecessor and
   isolated test-catalog trust for candidate update/rollback, never alter production
   feed or weaken signature/expiry checks. Missing prerequisites remain BLOCKED;
   mark a drill NOT RUN with a reason if genuinely inapplicable to the chosen path.
5. **Internal fault matrix:** separately cover Pause/Stop/Close before dispatch,
   Pause/Resume reauthorization, current/previous result labels, both pending phases,
   held and late-settling hooks, cleanup reject/retry, nested retained dependencies
   and attached-resource survival. While a hook ignores cancellation, run remains
   active/busy, no completed report appears, and overlapping writes are refused.
   Stop is cooperative; close expiry returns incomplete/pending cleanup. Release
   the same hook for fixture teardown, retry close explicitly and prove one effect/
   hook invocation, no replay and eventual owned cleanup. Elapsed waiting proves
   neither cancellation, persistence nor cleanup. Verify archive failure blocks
   later runs/replacement and `retry-evidence` adds no application write. Faults
   belong in disposable authorized fixtures; customer-specific faults await agreement.

For B3's customer handoff, resolve all placeholders to actual installed paths, reviewed
flow IDs and ownership before a session; the shipped native/managed guides remain
the command reference. Record reset/readiness and operation-specific proof rules
in the customer's designated acceptance record. Do not create a parallel customer ledger.

### Gate U: observed customer acceptance

**Current status: BLOCKED. Owner: Customer QA participant + Codex. Dependencies: B1/P.**
Reuse [customer-run acceptance](managed-integration.md#customer-run-acceptance) in
the customer's private record. Suggested first-session budget is 45–60 minutes; record
actual elapsed time, including overruns and assistance, with no invented target pass.

| Session step | Suggested budget | Required observation / finish condition |
| --- | --- | --- |
| Start and install | 0–15 min | Start clock when the participant receives the candidate/instructions. Participant uses shipped instructions and intended Codex assistance. Record first install, dependencies, permissions, errors, manual/agent edits and time until the correct live viewer is ready. |
| Useful flow | 15–35 min | Participant selects/runs the agreed authored flow and independently checks its business result after reload. Record time to first independently verified useful flow, run ID and separate execution/outcome/persistence evidence. An agent assertion alone does not pass this step. |
| Safe negative case | 35–45 min | Trigger only the agreed rejection; independently verify no write using the app's operation-specific readback/accounting. Missing proof remains uncertain. Record assertion, result, assistance and confusion. |
| Evidence and close | 45–60 min | Participant locates a useful report, distinguishes current/previous runs and pending/uncertain outcomes, then stops safely. Inspect archive durability, truncation and owned cleanup/attached survival. Record what the evidence helped them trust. |
| Later-day repeat | 15–30 min on another day | Reopen/reconnect without running a flow, inspect prior durable evidence, then repeat with agreed data. Check no reconnect/recovery replay and duplicate prevention for the same operation where supported; a new intended run may create a new intended result. A different chat follows the handoff. Ask whether the participant would use it again and for what QA task. |

All participant observation rows start NOT RUN until observed; missing participant,
permission, environment or data makes the dependent gate BLOCKED. Store timing,
setup issues, interventions, first/negative/repeat results, evidence and cleanup,
plus usefulness/reuse feedback in that designated private record; only sanitized
summaries belong in this repository. Never commit employer URLs, credentials,
private source, raw traces, capability URLs or private identifiers/digests.

**Pilot decision:** GO only with P and both observed sessions supporting useful,
repeatable use and trustworthy evidence. Otherwise record NO-GO for expansion with
the exact failed/blocked/not-run gate and a short ranked fix list. A participant
report and upstream independent verification remain distinguishable. Observed
friction supports bounded fixes. Neither synthetic passes nor lack of an available
tester establishes customer acceptance.

**Next executable step:** when Actions is available, refresh #22/main and run all
three required jobs on the chosen final head, including the installed replay fix.
F2 is implemented and locally verified; do not merge or publish without the next
explicit instruction. In parallel the maintainer confirms the customer's exact website/flow/negative
case, disposable test permission, macOS arm64/Codex and both session dates. Then
prepare the selected application handoff and internal rehearsal. Do not change account settings.

## Open-source preparation — 2026-10-30

Prepare the existing repository for public access while preserving its history,
published identities, the ordinary dirty checkout and customer installations.
The owner rejected the earlier history-rewrite proposal. It is not a launch gate.

- [x] Replace stale rewrite/release prerequisites in the [public-launch checklist](public-launch.md).
- [x] Allow the existing repository audit to inspect this same repository after
  a public switch, retaining private-only safe settings writes and explicit
  effective-rule and external-contributor checks.
- [x] Complete the selected-source exposure and regression checks; record actual
  results in [verification](verification.md#open-source-preparation--2026-10-30).
- [ ] Resolve the GitHub account restriction and obtain
  passing required hosted CI for the launch source.
- [ ] Obtain the final public-access decision, then apply/read back public-only
  controls and verify anonymous contributor access during that approved switch.

Alpha.6 is already published. No package release, website deployment, history
rewrite or everyday Roots promotion is required by this preparation.

## CI efficiency and stalled finalization — 2026-10-29

Work is isolated from the preserved dirty primary checkout, starting at merged
main `16d050c8`. This is source development; the alpha.6 release is unchanged.

- [x] Restrict full CI to pull requests, main pushes and manual dispatch while
  preserving every job, platform and acceptance check.
- [x] Expose pending/stalled effect evidence and run cleanup, with cooperative
  Stop context and a bounded close wait that retains the original work.
- [x] Preserve dependencies through CLI and nested/managed resource cleanup when
  an unresolved close returns its pending marker; retry explicitly without replay.

Actual regressions, browser observations and remaining validation are recorded in
[verification](verification.md). A hook that never cooperates remains pending;
elapsed waiting never becomes successful cleanup. Hosted CI, release publication,
customer adoption and ordinary Roots promotion remain separate gates.

## Diagnostics rollout closure — 2026-10-28

[PR #18](https://github.com/givtaj/daedlo/pull/18) is merged after complete Node
22/24 branch and PR CI. The ordinary signed renewal from the tested merge commit
passed all production gates, advancing generation 18 to 19 with unchanged release
entries. Independent HTTPS signature/inventory readback passed. See the
[deployment record](verification.md#renewal-diagnostics-merged-and-production-verified--2026-10-28).

The customer acceptance checklist is merged in source for future tools releases.
Alpha.6 remains unchanged; customer-run acceptance and any support message remain
separate. This supersedes the local-only rollout status in the next section.

## Release diagnostics and customer acceptance guidance — 2026-10-28

- [x] Reproduce the renewal network-diagnostic gap, then report a reviewed request
  path, prepare/verify/live stage, headers/body phase and bounded failure category.
  Keep strict checks, the existing timeout, checkpoint preservation and no retries.
- [x] Pass the affected renewal/publication safeguards and source quality checks;
  retain the original production failure's unknown cause and successful recovery.
- [x] Add a customer-run acceptance checklist and sanitized support-result template
  to the shipped [managed integration guide](managed-integration.md#customer-run-acceptance).

External customers run application acceptance in their own disposable environments.
Their private source, catalogs and data stay with them. Upstream provides tested
references and reviews sanitized reproductions; these local checks do not complete
customer registration, business-flow, frontend-isolation or upgrade acceptance.
This change does not publish a kit or deploy the renewal workflow. Actual checks
are recorded in [verification](verification.md).

## Alpha.6 publication — 2026-10-28

The owner authorized merging PR #16, publishing the shared-path viewer, verifying
production Ninja updates and replying in the existing customer conversation afterward.

- [x] Merge the reviewed feature after checking its current head and required CI.
- [x] Freeze the versioned source and pass exact installed runtime/tools/references.
- [x] Verify published alpha.5 tools update, restart and roll back the candidate.
- [x] Review immutable publisher pins, complete CI and publish through the existing workflow.
- [x] Verify actual production HTTPS discovery, installation, restart and rollback.
- [x] Verify ordinary signed renewal retains alpha.6 and every historical release.
- [x] Send the scoped post-publication customer reply and record the verified sent message privately.

## Shared recipe paths — 2026-10-26

Approved UI direction: show a common authored entry path once, branch into its
recipes and allow complete step inspection. Preserve existing clients.

- [x] Compare canonical command IDs and parameters without adding descriptor fields.
- [x] Show shared prefixes, expandable groups and full per-recipe step previews.
- [x] Preserve direct commands, recipe IDs, availability, guards and full execution.
- [x] Reproduce regressions first; pass source, real-browser and installed checks.
- [x] Inspect desktop/narrow layouts and record owned cleanup.
- [x] Verify unchanged published alpha.5 Ninja tools can update, restart and roll back
  an isolated candidate while preserving the existing model, configuration and data.

Implemented, reviewed and merged in [PR #16](https://github.com/givtaj/daedlo/pull/16).
Alpha.6 is published and production-verified. Exact measured results and historical
candidate identities are in `docs/verification.md`.

## Managed custom-runner and evidence delivery — 2026-10-26

[Epic #11](https://github.com/givtaj/daedlo/issues/11) targets alpha.5. Reuse the
accepted synthetic starter model; preserve injected native runtime/session
identity, model-owned flows, strict guards and conservative effect evidence.

- [x] [Managed reference #12](https://github.com/givtaj/daedlo/issues/12): separate
  preflight hooks, supported configuration/private metadata boundaries, real
  browser flow, independent frontend lifecycle and cleanup.
- [x] [Evidence guidance #13](https://github.com/givtaj/daedlo/issues/13): persistence
  proof before effect finalization, immutable per-run capture and explicit bounds,
  immediate native archives and recovery without replay.
- [x] [Delivery #14](https://github.com/givtaj/daedlo/issues/14): exact package and
  upgrade/restart/rollback acceptance, CI, immutable release, signed publication,
  live verification, then the authorized support reply.

Product conformance does not establish customer managed adoption or complete
application fault coverage. Preserve customer records and accepted installations.
Product delivery and the authorized post-publication support reply are complete.
Actual results and remaining customer acceptance belong in docs/verification.md.


Current release: [Daedlo alpha delivery — 5 November 2026](alpha-release.md),
published assisted **0.1.4-alpha.7**. Native observation/recovery joins the managed
runner and reporting guidance. Exact installed runtime/tools/references, source
and publisher CI, the actual public installer and HTTPS tools bootstrap/upgrade/
restart/rollback passed. Published alpha.6 tools and installations remain intact;
the supervisor fix uses separately verified alpha.7 tools. The signed feed
preserves every previous release and the existing publisher trust.

The [verification record](verification.md) owns exact identities and scoped
results. Customer native registration, business-flow and full fault coverage,
customer upgrade/rollback and ordinary dependency promotion remain separate.
The original native setup worktree and everyday Roots dependencies are unchanged.
Daily renewal remains scheduled at 04:23 UTC; execution can be delayed. Earlier
milestones below retain their historical scope and do not establish additional
current customer acceptance.

## Goal and approved constraints

Build the dedicated Daedlo product described in this conversation, with
configurable customer states/branches and Roots as its first customer. Keep Roots
development operational throughout. The user approved implementation and asked for
this plan, documentation and the supplied architecture diagram.

The first candidate uses the committed Roots baseline
`d4008e39aeaa137bb54ff48ca2d11748083a971a`. Concurrent uncommitted changes remain
untouched. Later Roots changes are reviewed and selectively ported when requested.

## Ordered milestones

### 1. Contracts and baseline

- [x] Inspect Roots guide, implementation and known verification gaps.
- [x] Define ownership and the stable/candidate development paths.
- [x] Write product, architecture, protocol and acceptance documents.
- [x] Include the user's architecture image and editable Mermaid source.
- [x] Record source/package/build identities in reproducible acceptance output.

Gate: no app semantics in shared core; current Roots files and resources preserved.

### 2. Rust model and protocol

- [x] Public typed ApplicationModel contract and explicit stable descriptors.
- [x] Protocol v1 handshake, request IDs, strict decoding and bounded messages.
- [x] Observe/authorize/recipe/verify with session and freshness checks.
- [x] Negative contracts for incompatible versions, unknown states/commands,
      invalid parameters and missing evidence.

Gate: meaningful failing regression first, then Rust tests pass; no click or missing
fact is treated as successful persistence.

### 3. Node session and lifecycle

- [x] Public DriverSession API with one active run and canonical recipes.
- [x] Rechecks at guarded effects, including after pause and pointer movement.
- [x] Honest completion, rejection, stop and uncertain-effect reporting.
- [x] Process transport failure handling; no automatic command replay.
- [x] Resource ownership, partial-startup unwind and retryable cleanup.

Gate: concurrency, freshness and interruption checks pass with effect assertions.

### 4. Generic live viewer

- [x] CDP/MJPEG stream and separate command/status HTTP API.
- [x] Descriptor-driven states, commands and parameter controls.
- [x] Clear execution/outcome/progress, speed and pause/resume/stop.
- [x] Loopback request boundaries, reconnect without replay and owned cleanup.
- [x] Real Chromium visual inspection.

Gate: new customer commands render without shared UI edits; the displayed image
matches the controlled session.

### 5. Independent conformance fixture

- [x] Tiny notebook app with a different state model and parameter types.
- [x] Real-browser success/validation/recovery and stale/session cases.
- [x] Lost-response retry with a real server write and read-back count of one.
- [x] Packaged install/public API and version incompatibility checks.

This fixture unblocks core development; it does not replace Roots acceptance.

### 6. Roots customer candidate

- [x] Create an isolated pinned Roots consumer snapshot.
- [x] Consume explicit external Node/Rust candidate artifacts through public APIs.
- [x] Run agreed real-browser/API/disposable-data cases and record exact identities.
- [x] Verify rejected candidates cause no application effects and never target
      normal Roots resources; record the active-normal-stack testing limit.
- [x] Clean only candidate-owned resources; report remaining cleanup failures.

Gate: no duplicated shared runtime or private Daedlo imports; document
known baseline defects and any unsupported cases honestly.

### 7. Review and handoff

- [x] Review integration boundaries and negative cases independently.
- [x] Run required source/package checks and affected acceptance.
- [x] Update verification with PASS/FAIL/NOT RUN and evidence paths.
- [x] Document how to launch the demo, consume a candidate and request an upstream review.

Everyday Roots promotion is a later explicit integration change: update the tested
dependency combination and compatibility files together, verify the normal entry
command, and preserve rollback. No publication or database migration is implied.

### Later promotion gates — outside this delivery

- [ ] Exercise candidate failure alongside an actively running everyday Roots stack.
- [ ] Run the agreed promotion suite against the exact final dependency combination.
- [ ] Migrate normal Roots dependency pins and compatibility entrypoints together.

The initial Roots consumer covers 15 commands and one recipe. Its browser checks
used rc2; its final rc3 has one type-declaration correction and identical executable
files. The later Journal edit port below is a separate selected consumer. Migrating
all legacy recipes and later Strains work remains separate.

## Completion standard

The build is ready only when the claimed flows pass against the recorded artifacts
and the visible result has been inspected. A source test is not browser acceptance;
an example-app pass is not a Roots pass; historical Roots evidence is not evidence
for the new product. See [verification](verification.md) for actual progress.

## Follow-up: use the actual Roots experience

The user requested real Roots usage and logs as the example/archive. The captured
source identities and evidence are recorded in the [Roots archive](../examples/roots/archive/README.md).

- [x] Read current Roots model, commands, canonical report, failure logs and source chat.
- [x] Build the committed Strains-era Roots application and original driver in an
      isolated snapshot; freeze its binaries and preserve ongoing Roots work.
- [x] Open and operate the real monitor: sign in, draft retention, lost-response
      retry, and Strains search. Preserve actual results and automation/setup limits.
- [x] Make Roots the default demo; retain notebook only as a conformance fixture.
- [x] Archive actual original-driver runs, completed consolidation results, the
      standalone candidate acceptance and the fresh manual walkthrough with provenance.
- [x] Check archive filters, disclosures and screenshots in the visible browser;
      run focused serving/status tests and required source checks.

This follow-up changes examples and records. The live reference uses the original
Roots driver; the narrower extracted adapter is not silently relabeled as fully
migrated. The viewer and fixture were retained at that checkpoint; this historical
record does not assert that either remains running.

## Requested Journal edit review and port — 2026-10-04

Goal: carry the useful lessons from the reviewed Roots edit wave into the shared
driver and prove the selected consumer against immutable candidate packages.

- [x] Review the linked chat, actual source receipts and later retained-session
      failure separately from the completed edit checks.
- [x] Add conservative response classification and per-operation effect evidence.
- [x] Preserve completed run reports and clean owned transient faults after a run.
- [x] Capture the reviewed feature overlay on its pinned committed base and build
      separate application binaries.
- [x] Port the four customer Rust edit plans through the public runtime and shared
      model contract; reject missing fixture prerequisites before effects.
- [x] Run focused Node/Rust regressions and independent Chromium acceptance.
- [x] Verify the exact staged candidate against real Roots browser/API/PostgreSQL.
- [x] Inspect the generic viewer's operation labels and record final cleanup.

Everyday Roots dependency promotion, all-recipe migration and registry publication
remain outside this change. Actual outcomes and identities belong in
[verification](verification.md).

## Release preparation — 2026-10-04

Goal: prepare repeatable driver updates while Roots keeps its accepted tooling.

- [x] Version the runtime, shared crate and isolated-consumer pins together.
- [x] Build source-identified immutable bundles with checked sizes and checksums.
- [x] Verify an installed package pair through the independent browser suite.
- [x] Add CI gates for source, contracts, packaging and installed browser acceptance.
- [x] Exercise explicit trusted update, corruption rejection and rollback.
- [x] Record measured results and document the release/install walkthrough.

Registry publication and everyday Roots migration remain separate actions. The
release store selects archives for an opt-in consumer; it never changes Roots'
normal dependencies, launchers, services or data.

## Agent-led onboarding — 2026-10-05

Goal: let an agent install and integrate the existing Rust/Node driver, then help
product, development and QA contributors author one agreed feature's enum,
transition diagram, flows and evidence. Keep the application in its current
language and retain existing customer tooling.

- [x] Review the original Roots UX-tree request and later feature-wave workflow.
- [x] Add a portable skill, installation/model references and a flow-spec template.
- [x] Document Codex and Claude Code project installation using the same folder.
- [x] Check actual manifests/toolchains and distinguish core from Docker fixtures.
- [x] Validate the skill, local links and complete-folder copying for both hosts.
- [x] Review a realistic onboarding request independently; correct cache and
      browser/application ownership guidance.
- [x] Onboard one existing flow in a second real application: isolated SeeRuntime,
      exact rc.2 and rc.3 package pairs, the same Rust model/adapter and visible viewers.
- [ ] Verify skill discovery and end-to-end installation in both agent hosts.

This milestone adds agent instructions, not a new runtime backend, generic model
format, container image or registry release. See [agent onboarding](agent-onboarding.md)
and [verification](verification.md) for the implemented path and actual checks.

## First GitHub developer preview — 2026-10-05

Release target: `v0.1.1-rc.2`, using the repository's existing visibility. Ship the
exact runtime/crate bundle plus a separate complete agent-skill archive and final
verification receipt. The existing CI matrix and checks remain unchanged.

Release checks: scoped local regressions, clean committed-source packaging,
installed-package browser acceptance, existing CI on that commit, skill content
verification, then explicit tag/release publication and downloaded-asset checks.
The [release page](https://github.com/givtaj/daedlo/releases/tag/v0.1.1-rc.2)
and its `VERIFICATION.md` asset own the final publication receipt; the source tree
is frozen before those identities can be generated.

Registry publishing, repository visibility changes, new framework onboarding,
Windows validation and everyday Roots adoption remain outside this preview.

## First paid pilot — 2026-10-05

Commercial decision: one plan at **USD 20 per seat per month**, with WorkOS and
Google sign-in for individuals and businesses. A prospective five-seat team would
pay **USD 100 per month**; this is not yet contracted revenue.

The [subscription plan](subscription-plan.md) records the separate later portal
phase: Cloudflare hosting, WorkOS/Google login and Stripe payments. On 2026-10-06
the owner deferred this phase to focus on the local release, safe updates and a
SeeRuntime customer trial. The incomplete companion prototype is preserved in
ignored artifacts and removed from active workspace dependencies.

## Safe customer updates and SeeRuntime trial — 2026-10-06

Goal: publish immutable versioned packages frequently while each application keeps
its accepted package/model/adapter combination until a candidate passes its checks.

- [x] Document the separate portal phase and preserve its prototype outside release paths.
- [x] Add explicit release discovery and verified downloads without modifying customers.
- [x] Package portable customer update tools and show the before/after installation layout.
- [x] Verify candidate rejection, archive-store pin preservation and rollback.
- [x] Install the exact package in an isolated pinned SeeRuntime copy and verify one
      existing application flow through its customer Rust model and public adapter.
- [x] Record real browser results, visible viewer inspection, source preservation and
      owned resources. Keep the existing CI workflow unchanged.

An available update is not an approved update. No background sync, automatic
dependency rewrite, application migration or production deployment is included.

## Portable release hardening — 2026-10-06

Target: `v0.1.1-rc.4`, a clean immutable private preview that can be downloaded and
mounted in a customer's separate QA integration without a driver source checkout.
The owner clarified that preparing this installation path is the scope; onboarding
an actual customer application is deferred until its team chooses that integration.

Source work covers shutdown finalization, retryable owned cleanup, complete
portable instructions and regression checks. Freeze and commit the reviewed tree,
then build both packages from that identity, verify installed bytes and the actual
CLI in Chromium, run the unchanged CI and publish the verified assets. The final
release receipt records those post-commit identities and outcomes. Do not reuse
the earlier local rc.3 identity, alter real customer pins or add billing/portal work.

Post-build verification withheld rc.4: Playwright's automatic signal handler
exited before CLI finalization. The corrected target is `v0.1.1-rc.5`, with CLI
signal ownership, two additional regressions and two passing real-browser CLI
checks. Re-run the existing CI and exact final-package gates on its clean commit;
keep the previous candidate and failure receipts intact.

## Requested shared presentation mode — 2026-10-09

- [x] Decorate existing Rust commands/recipes with customer-authored stage metadata.
- [x] Add configurable holds and explicit start/pause/resume/advance/stop controls.
- [x] Recheck fresh observations through holds; halt on stale state, disconnection,
      application non-success or cleanup failure without recovery effects.
- [x] Reproduce and fix final-hold interruption and paused-clock races.
- [x] Preserve attached resources and ordinary command/recipe behavior.
- [x] Verify source tests, generic Chromium UI, ordinary browser acceptance and a
      fresh isolated Stoplight runtime candidate.
- [x] Document public configuration, ownership and limits in
      [presentation mode](presentation.md); record actual results in
      [verification](verification.md).

This feature is local source work; publication and customer dependency promotion
are separate actions. The Stoplight captions and fixture remain customer-owned.

## Resume installed Roots migration — 2026-10-19

The user requested resuming the migration and bringing the preserved shared fixes
into Daedlo while keeping the current Roots driver operational until all
acceptance checks pass. Work occurs in isolated checkouts; the ordinary dirty
Daedlo and Roots checkouts retain their existing source and entrypoints.

- [x] Verify and recover the preserved `c8135fe` source bundle and roots.6 archive.
- [x] Integrate its public-preview ancestry and shared corrections on the local
      `codex/daedlo-roots-fixes` branch without changing the ordinary checkout.
- [x] Reproduce the canonical-recipe and paused-finalization regressions on their
      pre-fix source identities.
- [x] Verify the roots.7 source and exact installed packages, including controls
      during asynchronous final effect evidence; retain its later review failure.
- [x] Reproduce and fix the final boundary publication race in source tests.
- [x] Build the immutable roots.8 package and verify its exact installed consumer;
      the surviving package and installed-check evidence match on October 21.
- [x] Record the October 19 paired 189-case application suites, 74 commands/guards
      and 18 recipes as historical observed passes.
- [ ] Recover and verify the temporary Roots integration source and its missing
      acceptance evidence, or produce fresh isolated acceptance for recovered source.
- [ ] Finish the final local source/evidence preservation and strict decision.
- [ ] Resolve ordinary launcher fixture ownership and finish L03–L08 on roots.8.
- [x] Reconcile the reviewed Roots feature snapshot and its model in the October 19
      isolated consumer, retaining its inventory and original driver reference then.
      Their current recovery and verification remain pending above.
- [ ] Close normal-session and applicable CI gates before coordinated default
      promotion; keep the original driver as the ordinary entrypoint until then.

On October 21 the temporary Roots consumer and its private raw receipts are absent
at their recorded locations; their disappearance has no established cause. Recovery
is in progress. The shared driver source/package evidence remains intact, but no
final integration archive, restored Roots snapshot or strict closure is claimed.
Missing evidence does not relabel the historical passing tests as failures.

Actual measured outcomes and current evidence availability belong in
[verification](verification.md). Roots owns its canonical checklist. Historical
local passes do not clear pending preservation, publication, CI or normal-session
gates. The user explicitly deferred
VoiceOver spoken-output acceptance on October 19; it remains DEFERRED / NOT RUN
and is not a current migration blocker.

## Requested teaching-mode plan — 2026-10-23

The [teaching-mode plan](teaching-mode.md) defines Show me, Guide me and Let me try,
starting with a reduced teaching variant of the actual Roots Journal
`draft-retained` workflow. Original September 2026 evidence confirms draft
retention, not learner training or a saved experience.

- [x] Inspect original recorded Roots UI, pinned recipe, assertions and receipts.
- [x] Specify lesson objective, source evidence, learner steps, architecture,
      milestones and acceptance criteria.
- [ ] Implement capability-negotiated lesson observations and the learner panel.
- [ ] Verify the reduced Roots lesson against isolated, pinned artifacts.
- [ ] Run an exploratory novice pilot and record its actual results.

The website introduction labels teaching mode as planned and separate from the
preview download. Website check/deployment results belong in
[verification](verification.md); they do not complete the runtime milestones.
