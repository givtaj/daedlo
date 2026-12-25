# Daedlo v0.1 contract (implementation target)

Daedlo is the product and current-source technical name: `@daedlo/runtime`,
`daedlo`, `daedlo-engine` and `skills/daedlo`. Published alpha.3 and earlier kits
keep their original names. Protocol and report identifiers remain stable, including
`browser-driver-report/1`; the naming change does not redefine those contracts.

The user approved implementation of the proposed local driver and isolated Roots-first workflow. Roots' live checkout and normal entry point must not be modified. Its first consumer acceptance runs in an isolated snapshot, with explicit candidate dependencies and recorded identities. Migration of the everyday Roots entry point is a separate promotion.

## Ownership

- One Node package: `@daedlo/runtime`, Node >=22, ESM; protocol 1.
- One Rust library: `daedlo-engine`, released at the same version; compiled customer engine binaries implement `ApplicationModel`.
- Runtime owns one execution, revisions, interruption, transport and the viewer. Customer owns facts, nested state enums, commands, guards, outcome interpretation, browser handlers and fixture semantics.
- App integrations are trusted code. Guarded action helpers are the supported effect path, not an isolation boundary against malicious adapters.
- The first Roots consumer remains tied to commit `d4008e39aeaa137bb54ff48ca2d11748083a971a`. The explicitly requested Journal edit port may stage a reviewed working-tree feature overlay on pinned base `96275b53145e00e282d7c6a6f80faf3a5ad6df10` through the source checkout's `integrations/roots/prepare-feature.mjs` (not included in portable tools). Only selected source files whose bytes match the supplied review receipts are copied into the isolated snapshot. Record its source digest and distinguish this overlay from committed Roots source; unrelated dirty files remain untouched. Later ports still require a requested review of explicit source identities. No automatic sync or services.

## JSON Lines protocol 1

Requests: `{protocol:1,id,op,...}`. Every parsed response echoes `protocol:1,id,ok`. Errors include `{error_code,error}`. Stdout is protocol only. The transport must fail pending work on malformed/uncorrelated replies, exit or timeout, and never silently retry an effect.

- `hello`: returns `descriptor` and optional negotiated `capabilities`.
- `observe`: accepts `observation`; returns `state`, `fingerprint`, `commands`, `recipes`, `display`.
- `command`: accepts `observation`, `fingerprint`, `command` (string), `params` (object). Returns authorized `{action:{id,params}}` or rejection.
- `recipe`: accepts `observation`, `fingerprint`, `recipe` (string). Returns `plan:[{command,params}]` or rejection.
- `verify`: accepts `before`, `observation` (after), `command`, `params`, `evidence` (object). Returns `outcome:{kind,label}` with kind `success|validation|recoverable_error|unknown`, or rejection. `ok:true` never implies successful application persistence.

Observation envelope: `{connected:boolean,session:string,facts:object}`. Missing required facts, unknown state, incompatible model and absent handlers cannot imply success. Fingerprint includes the full typed observation and session. Application state is derived from observations, never assigned because a click ran. Facts and action parameters must be decoded at the Rust boundary. Model versions identify exact schema contracts; the Node adapter declares `model:{id,version}` and must match the descriptor before effects.

Descriptor: `{id,version,label,states:[{id,label,parent:null|string,support:"supported"|"planned"}],commands:[{id,label,params:{field:Parameter},changesSession?:boolean,recipeOnly?:boolean}],recipes:[{id,label,expects?:"success"|"validation"|"recoverable_error",steps:[{command,params}]}]}`. IDs are explicit stable wire names, never Rust Debug output. Parameter: `{type:"text"|"password"|"number"|"boolean"|"select",label,required?:boolean,default?:value,options?:[{value,label}],minimum?:number,maximum?:number,maxLength?:number}`. All undeclared parameters rejected. A recipe's `expects` is how its last step must end for the run to pass, `success` if absent; every earlier step must end with `success`. Observe state is `{id}` referencing a supported descriptor leaf; `commands`/`recipes` contain `{id,enabled,reason?}`; display is `[{label,value}]` with safe public values only.

The public `ApplicationModel` trait exposes associated `Facts`, `State`, `Command` and `Outcome` types. Models implement descriptor, state derivation/ID, typed command decoding, authorization, verification and outcome reporting. Optional display, command-availability, recipe-authorization and expected-outcome hooks support the catalog. The selected engine crate's `src/lib.rs` defines the implemented API. A source checkout additionally includes `examples/notebook-engine`; that example is not required or included in portable tools. Verification receives bounded before/after observations and read-only evidence. A declared state tree is descriptive metadata, not a promise of reachability.

## Actionable descriptor validation

Invalid model descriptors still reject protocol-1 `hello` and subsequent operations
with `error_code:invalid_model` before any application handler. The error identifies
a bounded declaration path and static violated rule, for example
`Invalid model at descriptor.commands[0].params[1].maxLength: maxLength (Rust max_length) is only permitted for text parameters.`
Declaration indexes are zero-based. Because parameters are a map, `params[n]`
means the n-th parameter in sorted name order; the error explicitly explains this.
Paths and rules never include arbitrary descriptor IDs, labels, parameter values
or raw observations. The same strict rules still reject inconsistent declarations;
more useful diagnostics do not make an invalid model acceptable.

## Canonical recipe context extension

The published alpha.2 and alpha.3 runtime/engine pair retains protocol 1 and advertises
`hello.capabilities.recipeContext:1`. Its `command` and `verify` operations accept
optional `recipeContext:{recipe:string,step:number,session:string}`; `step` is the
zero-based canonical recipe index and `session` is the original run session. The
engine strictly decodes the context and validates the recipe, index, command,
normalized parameters and session before invoking model authorization. Verify also
requires the after-observation to retain that recipe session, including for a
command declaring `changesSession`. Context is separate from facts and never
changes observation fingerprints.

Descriptors may mark internal commands `recipeOnly:true` (default false). Such
commands are omitted from the public availability catalog and viewer, and cannot
be authorized or verified without canonical context. Other command guards still
apply. The Rust trait adds `authorize_scoped(..., Option<&RecipeContext>)` and
`verify_scoped(..., Option<&RecipeContext>)`, defaulting to the existing methods.
Applications override them only for model-owned rules that depend on a canonical
recipe step. Internal commands bypass public `command_available`; their scoped
authorization must enforce application-state restrictions. Rust code constructing
`CommandDescriptor` literals must supply the new `recipe_only` field; existing
JSON descriptors default it to false.

Only the runtime's recipe path creates context. Public `execute`, `command` and
viewer command input cannot inject it; direct internal commands are rejected
before a handler runs. Each guarded effect and final verification carry the same
step context. Handlers can read the frozen `executionContext.recipeContext` to
perform independent application verification while settling; the getter cannot be
assigned and is undefined for direct commands or legacy engines. It is not added
to observations or reports. Runtime session binding still prevents a later step or an in-flight
action from continuing under another session. The stateless Rust engine validates
a supplied context but does not independently establish run history or prove
prior-step completion. As with browser handlers, the runtime and protocol caller
are trusted integration code, not a security sandbox.

The runtime sends this optional field only when the engine advertises capability
version 1. Existing protocol-1 engines and models without internal commands keep
their prior wire shape. A descriptor with `recipeOnly` requires the capability and
fails initialization if it is missing. Old runtimes cannot execute new internal
recipes, so consumers requiring this extension must pin a matched runtime and
engine release. The immutable public rc.1 artifacts do not implement it.

## Public Node API

Managed installation/activation is a separate contract implemented in the
portable tools manager. Alpha.4 advertises manager version 2: it can recover both
legacy manager-1 installations and renamed manager-2 kits. Immutable alpha.3
tools support manager 1 only and report `migration_required` before downloading
an alpha.4 candidate. Launcher, Node adapter, Rust model and protocol interfaces
remain version 1; unknown manager versions fail closed. See [Operation Ninja-Update](ninja-update.md) for its
registration, launcher, isolated hook, browser identity and recovery boundaries.
It does not change the JSON Lines protocol or move application rules into Node.

`createDriverSession({page,context,enginePath,adapter,identity?,resources?})` attaches without navigation. `adapter` supplies `model`, `handlers` (map of command IDs to functions), `observe()`, optional `evidence(command,before,after)`, optional `settle()`, optional `close()`, and optional `effectStatus()` returning a safe application effect report. Each handler receives `(params,executionContext)`.

Optional `beginRun({runId,command,recipe})` resets private per-run request accounting; it must not execute an application action. Optional `endRun({runId,command,recipe})` is awaited after every active run, including an initial authorization rejection, failure or stop, before its completed report is captured. This hook cleans only owned transient fixture resources, such as injected routes, and must never replay application actions. Immediate refusals before a run starts (busy, paused, closed or missing revision) do not invoke these hooks or create a completed-run record.

If `endRun` throws, the runtime preserves the observed `execution`, `outcome` and `effect`, sets `ok:false` and `cleanupFailed:true`, and adds `cleanupError:{error_code:"cleanup_incomplete",error:"Owned transient cleanup is incomplete."}`. A safe `cleanup_failed` event is recorded; the adapter's raw error is not exposed. The adapter must retain failed cleanup handles and retry them explicitly on the next run or close. A completed application action can therefore have incomplete cleanup; its effect is not rewritten as rejected.

`effectStatus()` returns `{status,operations?}`, where every status is `saved|uncertain|rejected|not_attempted`. Optional `operations` identifies distinct writes or intended writes as `[{id,label,status}]`, so a saved setup entry can appear alongside an unattempted or uncertain requested edit. The adapter owns the meaning of the overall status and the evidence supporting each operation. The shared runtime does not infer persistence from HTTP status or choose which recipe operation is the user's target.

A command descriptor may declare `writes:true|false` (any other value fails the handshake). Effects dispatched only by commands declared `writes:false` report `{status:"not_attempted"}` without calling `effectStatus()`: navigation and draft editing are not business writes. When a command declared `writes:true` dispatched an effect and `effectStatus()` reports `not_attempted`, the runtime reports `{status:"uncertain"}` instead and records an `effect_status_corrected` event, because an attempted write cannot be shown as no write. Commands without a declaration keep calling `effectStatus()` after every attempted run, including plain navigation clicks, so their adapter must classify writes itself. The Rust `CommandDescriptor` carries this as `writes: Option<bool>`.

There are at most 16 operations. IDs must be unique and match `[A-Za-z0-9][A-Za-z0-9._:-]{0,63}`; labels must contain non-whitespace text, use at most 120 UTF-16 code units, and contain no C0/C1 control characters. Both are adapter-authored public metadata: use local IDs and static labels, never request tokens, payload hashes or user input. Unknown fields on the report and operations are stripped. Malformed metadata, an unavailable hook or a throwing hook produces `uncertain` after an attempted effect. A run with no attempted guarded effect always reports `{status:"not_attempted"}` without operations, regardless of previous saves or adapter metadata. Validation of this shape does not prove that trusted adapter labels or evidence are truthful.

Execution context supplies `boundary()`, `click(locator)`, `fill(locator,value,{instant?})`, `select(locator,value)`, `press(locator,key)` and `effect(fn)`; the runtime rechecks the expected revision/session at each guarded action boundary immediately before effect. A handler may use multiple primitives; expected facts refresh only after its own completed primitive. Guard checks do not lock the external browser/server. Pause/stop are cooperative; dispatching a save is not undoable.

Execution context also supplies `recordFailure(check)` for an optional, integration-authored first failed check. It returns `true` only for the first record of the active run and `false` afterwards or once the run has finished; it does not stop the handler, so the integration throws its own error after recording. The runtime adds `runId`, zero-based `step`, descriptor `command`, and `phase` (`before_effect|after_effect`, whether this step had dispatched a guarded effect) and publishes the record as `lastResult.firstFailure` in the result and immutable completed report. The record does not depend on retained events, so event truncation cannot remove it. `check` is a stable ID matching the operation-ID pattern. Optional fields are `label` (reviewed public text, at most 120 characters), `expected` and `observed` (null, boolean, finite number or reviewed text), `locator:{matches}`, `request:{method,route?,status?}` with a standard method, a reviewed route label and a 100-599 status, and `writes` (0-16). `write` is the integration's business-write dispatch disposition `not_dispatched|dispatched|unknown`; a missing or invalid value becomes `unknown`. Reviewed text rejects control characters, markup, URLs, query strings and paths. Invalid or unknown details are dropped and disclosed by `detailsOmitted:true`; an invalid `check` becomes `null` with every detail dropped. Raw DOM, selectors, request URLs, headers, bodies, credentials and exceptions do not belong in this record. The dispatch disposition is not persistence evidence, which remains in `effect`; execution status remains in `execution`. Runs without a record keep the existing generic error.

Optional session `runJournal:{startRun,beforeEffect}` supplies awaited storage
barriers without moving application logic into storage. Daedlo Universal uses it
to keep run history. `startRun` receives `{runId,command,recipe,startedAt,identity}`
before adapter setup; unknown requested commands become null. `beforeEffect`
receives `{runId,command,effectIndex}`, with one-based indexing across the run,
before each guarded primitive dispatch (including individual visible-typing
effects). Neither callback receives raw parameters, observations or session
tokens, and its metadata is detached from the canonical report. A throwing
callback becomes the static `storage_unavailable` failure. After either barrier,
control, state and session checks still govern execution; an intent is not
dispatch evidence. `RUNTIME_CAPABILITIES.runJournal === 1` and the runtime's
static `src/capabilities.json` advertise this contract. Sessions without
`runJournal` behave as before.

Text `fill` uses visible key input at the selected speed, checking freshness and
session before clearing the field and before each subsequent character. A paused
or stopped fill leaves its current partial value; it never restarts typing.
Date/time and other native controls retain Playwright's direct fill semantics.
`fill(locator,value,{instant:true})` enters the whole value with that direct fill
in one guarded step, for long or test-only text such as a 4,001-character limit
check, and records an `instant_fill` event with the number of `characters`.
Pointer actions install an `aria-hidden` cursor decoration and click pulse on the
controlled page. The decoration survives that page's reload
while the session is open; close removes its own overlay and reload listener.
These visuals do not authorize actions or establish application outcomes.

Session API: `observe()` / `snapshot()`; `execute(id,params,revision)`; `runRecipe(id,revision)`; compatibility `command({id,params,revision,recipe})`; `pause()`, `resume()`, `stop()`, `setSpeed("slow"|"normal"|"fast")`, `report()`, `report({runId})`, `close()`. Snapshot includes `connected,descriptor,state,revision,commands,recipes,display,execution,busy,paused,speed,runId,activeRun,progress,lastResult,identity`. Result separates `execution` (`completed|rejected|failed|stopped`) from `outcome` and `effect`. It also contains the descriptor command or recipe ID in `command`, a boolean `recipe`, and ISO `startedAt`/`finishedAt` timestamps. Unknown requested IDs are recorded as `command:null`; arbitrary identifiers, parameters and facts are not copied into these result fields. Only an active run receives a `runId`. `ok:true` or `execution:"completed"` alone does not establish a successful application outcome or persistence: `ok` means the step ran. Every result also carries `passed`, which is `true` only for `execution:"completed"` with the expected outcome and complete cleanup. That outcome is `success`, unless the recipe's `expects` names another; its results then also carry `expected`. A script that asks "did this step work" checks `passed` (or `outcome.kind`), never `ok`. `passed` says nothing about persistence, which stays in `effect`.

Optional session `pageEvidence:true` (default `false`) keeps evidence of how a run ended when it did not pass: a completed run whose outcome is not the expected one, and a run that started and then failed or was refused. Stopped runs and immediate refusals without a `runId` read nothing. The runtime reads the page right after the outcome is known, before `effectStatus()`, and adds `lastResult.page:{text,truncated,screenshot}`. `text` is the page's visible text, whitespace collapsed, at most 500 characters. Text inside `input`, `textarea`, `select` and editable regions never contributes, so typed values and password fields stay out. The completed report then holds `screenshot:{type:"image/jpeg",data}`, a base64 viewport JPEG of at most 512 KiB with those form fields masked; results and snapshots carry only the `screenshot:true` flag. Each read is bounded to a few seconds and a failed read omits the evidence. Visible page text and screenshots are private application content, not public metadata: protect reports that contain them like other local evidence. The CLI turns this on for `createAdapter` projects; a `createSession` project passes it to `createDriverSession`.

`activeRun` is a detached `{command,recipe}` identity while a run is busy,
including startup and final cleanup, or `null` otherwise. `command` is a declared
command/recipe ID (or `null` for an unknown request); it contains no parameters.
This lets a viewer joining an existing run display the authored flow without
inferring identity from a local click or a previous result. Progress and the final
result remain separate; an active identity does not establish execution success.

Every `snapshot()` / `observe()` attempts a fresh read. Observation failure returns
`connected:false`, no state/revision or enabled commands, and a sanitized error;
it does not replay an action or rewrite completed results/effect evidence. A later
successful read restores current observation using the same adapter/session.
It does not establish that a previously submitted operation was reconciled.

### Viewer Stop during observation loss

The viewer's `GET /status` advertises `controls.stopRunId` when its browser is
reachable, the named frontend matches and its session can interrupt the current
busy run by ID. The value is `null` otherwise. A failed application observation
can still identify a live run. The viewer enables Stop for up to three seconds
from the start of that status request, checks freshness again on click, and
disables Stop on status failure or viewer closure. Save and Resume retain their
existing observation and availability checks in the viewer.

A viewer submits `POST /control` with `{"action":"stop","runId":"<observed ID>"}`.
The session compares the ID and signals that run synchronously. Success returns
`{"ok":true,"runId":"<observed ID>"}` immediately. The completed report later
records the terminal execution and any observed effect. Missing or malformed IDs
receive HTTP 400. A settled or replaced run receives HTTP 409 with
`run_not_active`. A custom session without the optional `stopRun(runId)`
capability receives HTTP 409 with `stop_unavailable`. Repeated requests for
the same active run signal it once. Session owners can still call `stop()`
during shutdown.

A slow status read is not abandoned. After three seconds without a newer
settled status, the viewer marks its retained state stale (`status_timeout`)
and disables commands. If the slow read later answers, it is applied and
controls return; a newer success or failure always wins over an older read,
even one already decoded. While a read is outstanding the viewer sends recovery
probes with `X-Daedlo-Status-Probe: 1`, keeping the original read and
doubling the wait for each later probe. The server answers a probe with HTTP
204, without starting another adapter observation, while two status reads are
already observing.

Native managed status separately reports
`observation:{status,error?:{code,message}}`, where status is
`available|failed|unreachable|not_running|starting`. Failure reasons use static,
allowlisted public categories; adapter text, paths and transport error strings
are not exposed. A failed/unreachable native handoff has `ok:false` and top-level
`status:"observation_failed"` / `status:"unreachable"`. `running` retains the
accepted owned installation while its child remains retained after observation
failure; hard child loss may leave only a recovery record. It is not proof of
readiness. Viewer readiness requires fresh
connection/model/target checks. Fresh native status also calls the launcher's
read-only `draftState()` hook: only a current measured `false` establishes clean
draft/session state. `true` is known dirty; absent, throwing or indeterminate
evidence is unknown and still blocks unsafe shutdown/replacement. Readiness
recovery does not remove independent pending-operation, archive or cleanup guards.
An observation failure after the supervisor acquired its own quiesce pause retains
that gate. A later explicit safe stop may drain only that owned pause after fresh
available, idle, clean and complete-evidence checks; user pauses still block and
application effects are not resumed. Child IPC disconnection triggers best-effort
owned cleanup, not a guarantee that unsaved drafts or in-memory pending evidence
survive owner/process/host loss. Durable archives and recovery records must be
retained until cleanup is established.
The [recovery procedure](native-setup.md#recover-observation-in-the-existing-owned-session)
preserves the original owner and attached resources; it adds no force-stop,
automatic command retry or live adapter replacement.

The updated native tools can share an in-progress child observation between the
Update page and native status readers. A later read obtains a fresh observation.
Stop, restart and reviewed abandonment still measure their own safety boundaries.
Display reads may include a local `timing` object with `phase`, `totalMs`,
`queuedMs`, `observationMs` and `installationMs`. A `status_timeout` leaves the
current state unconfirmed. The controller can report its phase when its own
deadline expires. A transport timeout before a complete reply has no controller
timings. See [native status polling](native-setup.md#recover-observation-in-the-existing-owned-session).

`createViewer({page,context,session,port:0})` returns `{url,close()}`. Viewer HTTP: GET `/`, assets, `/status` returns `{connected,frames,driver:snapshot}`, `/stream` MJPEG. POST `/command` accepts `{id,params,revision,recipe?}`; POST `/control` accepts `{action,value?}`. Bounded JSON, loopback Host and same Origin policy, CSP. It renders descriptor-driven hierarchy, command-specific fields, availability reasons, progress, results and live images. Execution, application outcome, overall effect and individual operation labels/statuses remain separate; incomplete transient cleanup is disclosed. When a recipe expects another outcome than `success`, its result reads **Refused, as expected**, **Error, as expected** or **Not as expected**, and names both outcomes. No Roots fields.

Viewer status additionally separates `connections:{browser,application}` from
aggregate command readiness. `application` conservatively requires a usable
browser connection and a fresh available driver observation with matching
target/model, not an independent API-health probe.
Absent observation is unavailable. `lifecycle:{id,status,endedAt?}` identifies
one viewer instance; status is `open|ended`. A same-origin, read-only GET
`/events` stream emits `viewer-ended` on explicit viewer closure. Its payload
contains the terminal lifecycle and, when the session can prove it has finalized,
the latest completed public `lastResult`. An ended `/status` response includes
the same captured payload as `terminal:{lifecycle,lastResult?}`, separate from
an older driver observation still in flight. Both delivery orders preserve the
proven terminal result. Closing does not perform another
application observation or close the attached session/browser. Delivery is best
effort: loss without the event remains unknown, never proof of normal shutdown.

The sidebar reports the viewer, browser, application observation and browser
image separately with icons, text and color. Status transport failure immediately
disables commands and marks retained observations stale. The initial reconnecting
state becomes connection lost if failures continue; status reads have a bounded
timeout. Completed results remain historical evidence through either condition.
Status recovery and **Check connection** only read status and reconnect the image
stream; neither reloads the target page, retries a command, resumes an interrupted
recipe nor establishes persistence for an uncertain write. A confirmed closed
viewer stops automatic observation; an explicit connection check can discover a
new viewer instance on the same port without accepting an old in-flight status
as recovery.

Container callers may additionally provide `host:"0.0.0.0"` and `publicOrigin`.
The default host remains `127.0.0.1`; a non-loopback bind requires an explicit
canonical `http://127.0.0.1:PORT` or `http://localhost:PORT` origin. Ports must be
nonzero and explicit (the normalized default HTTP port is not accepted). Paths,
credentials, query strings, fragments and alternate host spellings are rejected
before capture starts. The configured public origin supplies the returned URL
and exact accepted Host and supplied Origin, allowing a different published port
from the internal listener. Forwarded headers do not override these checks.
As before, direct HTTP clients may omit Origin; cross-site fetch metadata is
rejected. These checks are not authentication. Container ports must be published
only on the developer host's loopback interface. The CLI exposes `--host` and
`--public-origin`; see the [source Compose setup](https://github.com/givtaj/daedlo/blob/main/docs/compose.md).

The viewer also previews each recipe's ordered command labels and
groups recipes with identical starting steps into expandable shared paths. The
comparison uses existing command IDs and complete JSON parameter values (object
key order is irrelevant); labels alone never establish a shared path. Each group
shows the longest prefix shared by every member and starts expanded so its
existing run buttons remain reachable. Parameters are not printed in previews.
Recipes without a shared prefix keep their individual cards. No new model,
protocol or public API fields are required.

Shared paths are a display of authored sequences, not state-transition edges or
proof that a prerequisite is satisfied. Expanding a group or preview executes
nothing. Starting a recipe sends the unchanged `{id,revision,recipe:true}` request
and executes its complete canonical plan with the existing fresh-state guards;
shared steps are never cached, skipped, or run once for several recipes. Direct
commands, presentations, lifecycle controls and application outcome reporting
retain their existing contracts. The new grouping changes viewer DOM ancestry
and visual grouping, which are not public API contracts.

A viewer may receive `frontend:{name,targetOrigin,model,evidenceLocation,ownership}`.
This is bounded local display metadata: a static name, canonical HTTP(S) origin
(or null for an unspecified legacy target), model ID/version, evidence directory,
and browser/context/application ownership (`owned`, `attached` or `unknown`).
`/status` returns this identity with the currently observed origin (no URL path,
query or credentials) and target/model match results. A mismatch disables viewer
commands and presentations and rejects their HTTP dispatch; it does not authorize
stopping somebody else's resources or redefine application guards. Session/API
callers remain trusted. Closing a viewer still preserves its attached session,
page and context. CLI projects may supply the same optional `frontend` field.

The viewer omits untouched optional fields. An explicitly edited text field
that is then cleared submits an empty string; clearing an optional numeric or
selection field still omits it. Reloading the viewer discards parameter editing
intent and never replays a command.

Resource registry tracks explicit owned/attached handles; cleanup reverses acquisition, preserves attached resources, records failed cleanup and supports retry. Replacement processes must be registered before removing prior ownership records. No global process/container killing.

### Pending finalization and bounded close

`effectStatus` and `endRun` receive `{runId,command,recipe,signal}`. The runtime
always supplies the context and `AbortSignal`; their TypeScript additions remain
optional for legacy direct hook callers. Existing adapters that ignore these
arguments continue to work. Stop and close abort the signal as a cooperative
request. An aborted signal does not prove that evidence collection or cleanup
finished, and does not undo a dispatched write. An `endRun` hook must still clean
its owned resources or retain their handles and reject; it must not treat the
signal alone as successful cleanup.

Snapshots and current session reports add `finalization:null` or
`{runId,phase,status,stopRequested}`. Phases are `effect_evidence` and
`run_cleanup`. Status starts as `pending` and becomes `stalled` after
`createDriverSession({finalizationWaitMs})` (default 5000 ms, integer 1–60000).
This is a display threshold, not an operation deadline. The viewer shows
Finalizing and the pending phase, including a Stop request and a longer wait.
The fields are optional in public types so older custom session facades remain
compatible. Ordinary observation and application-action waits do not acquire new
timeouts or this finalization state.

The original run remains busy until each original hook settles. New commands are
refused, no completed-run report is published, and Stop does not fabricate an
outcome or persistence status. Late settlement continues that same run exactly
once; throwing effect evidence remains uncertain and throwing `endRun` retains
the existing cleanup-failure result. Stop during effect evidence retains collected
evidence with stopped execution. Stop during `endRun` does not rewrite the
already observed application result; cleanup must finish before publication.
Throughout cleanup, `snapshot().lastResult` and `report().lastResult` identify
the preceding completed run, or are null on the first run. The active run ID
and finalization phase identify the pending work. Once cleanup settles, the
runtime publishes the new result, its finish time, terminal event and detached
by-ID report together. A verified execution whose cleanup rejects keeps its
outcome and effect, emits `run_finished` with `cleanup_incomplete`, and records
`cleanup_failed`. A presentation's final status follows the same boundary.
Pause and Resume during cleanup affect session controls. A pause still in
effect after an ordinary command gates the next command until Resume.
Completed reports remain immutable. Bounded public `finalization_pending`,
`finalization_stalled` and `finalization_settled` events identify only the phase.

`session.close({timeoutMs})` bounds a caller's total wait (default 5000 ms,
integer 1–60000). Concurrent callers share one close attempt and its budget.
Expiry rejects with a sanitized `DriverError` having
`code:"cleanup_incomplete"` and `cleanupPending:true`. It seals new commands but
retains the active run or original pending cleanup promise. It does not invoke
adapter close while an active run is unresolved, start the same pending cleanup
twice, or abandon the engine and resource handles. Retain the session and retry
`close()` explicitly after the work can settle. A hook that ignores cancellation
and never settles continues to block complete cleanup; no forced completion is
claimed. Settled cleanup failures can still be retried, and successful cleanup
steps are not repeated.

An owning resource scope propagates `cleanupPending:true` through its aggregate
error and pauses reverse cleanup at that handle, including setup failures. Earlier acquisitions
remain owned because pending work may depend on them; attached resources remain
untouched. Ordinary settled cleanup failures still permit independent cleanup
and retain their failed handles. The CLI keeps its browser, fixture and viewer
alive after a pending close, writes the pending report when requested, and retains
explicit signal retry. The managed runner uses the same scope rule. Callers must
preserve this dependency boundary when nesting their own cleanup owners.

`session.report()` returns a detached current session view with `format:"browser-driver-report/1"`, `identity`, `runId`, `lastResult`, the latest 200 session `events`, `resources`, and `completedRunIds`. During an active run, `lastResult` remains the prior result until the new result is available. The session view changes as work proceeds; it is not a frozen record of one run.

Optional session `presentations` decorates an existing command or canonical recipe
with one public caption/hold per step; it cannot add a second application plan.
`startPresentation(id,revision)` shares the execution facade and run lifecycle.
`advancePresentation(stageId)` consumes only the current unpaused hold; existing
pause/resume/stop controls remain available. Holds default to 10 seconds, are
independent of execution speed, and compare the verified revision/session
throughout the hold and at exit. A stale observation, disconnection or unexpected
outcome halts presentation without recovery effects. Snapshots add `presentations`
and `presentation`; presentation results retain that progress in the completed
report. Captions do not establish success or persistence. POST `/presentation`
accepts `{id,revision}`; `/control` also accepts `{action:"advance",value:stageId}`.
See [presentation configuration and ownership](presentation.md) and public types
for bounds, phases, cooperative interruption and resource preservation.

`session.report({runId})` returns a detached completed report for one of the latest 16 finished active runs, or `null` if that run is absent, still active or evicted. The session view's `completedRunsEvicted` counts reports dropped from memory. `session.onRunCompleted(listener)` hands the listener a detached copy of each completed report as soon as it exists, so an owner can keep every run; it returns an unsubscribe function, and a throwing listener cannot change or delay the run. Finished includes completed, rejected, failed and stopped executions. Its captured identity, result, resource snapshot and run-only events remain unchanged by later commands, later cleanup or mutations to returned objects. Reports live in memory and are not a durable archive. They use the same format marker and omit `completedRunIds`; their `eventRange:{first,last,retainedFirst,truncated}` identifies the run's original first/last event sequences and the oldest retained event. At most 200 events are retained per report, with truncation disclosed instead of implying complete history.

Reports omit raw observations, command parameters and private operation evidence. Caller-supplied identities, model outcome labels and adapter metadata must themselves be safe public values. Snapshot/report identities include the measured runtime package source digest and engine executable SHA256, alongside caller-supplied application metadata. These identify bytes, not proof that a binary was compiled from a claimed application commit. The consumer acceptance record supplies build/source provenance and actual browser verification separately; the report schema does not establish either.

A pause gates future effects and recipe steps. After a dispatched recipe step finishes read-only settling and verification, the recipe stays active and paused until Resume or Stop, including a non-success outcome or its final step. Its result, completed report and `endRun` cleanup remain pending. Resume retains the verified outcome and halts on non-success without advancing another step; Stop or close finishes the run as stopped without replay. An already dispatched direct action completes its read-only settling and model verification without requiring Resume. Its result may be `execution:"completed"` while the session remains paused. Stop also allows this verification to finish and takes terminal precedence; if completion fails, `interruptionError` retains the original sanitized failure and the independent `effect` report remains available. A stopped result with a verification failure does not gain a successful outcome. No interruption replays an effect. Asynchronous `effectStatus()` collection remains part of the active run: Pause keeps a recipe pending, and Stop or close takes precedence before terminal publication. Collected effect evidence is reused without invoking the hook again; failed verification still finalizes without waiting for Resume.

## CLI browser selection

The CLI loads Playwright before importing the project or acquiring its fixture.
Unset or empty `PLAYWRIGHT_MODULE` uses `import("playwright")`. A truthy value
matching `/^(file:|[a-z]+:)/i` is imported as a URL; every other value is a path
resolved against the process working directory, including bare names and paths
with spaces. The selected module must export a callable `chromium.launch` for
an owned launch, or `chromium.connectOverCDP` for `--use-my-open-chrome`.
Import or validation failure stops startup without falling back to another module.
`--help` does not load the selected browser module or project.

A truthy `CHROMIUM` value is passed unchanged as `executablePath`; unset or empty
omits that option. Launch failure does not retry with the default executable.
The CLI retains `handleSIGINT:false`, `handleSIGTERM:false` and `handleSIGHUP:false`
so its existing shutdown settles active actions, reports results and cleans owned
resources. Ctrl+C, SIGTERM and a closed terminal window all start that shutdown.
These overrides select trusted local code/executables, not a sandbox.

A project may add `ready({page,context,signal})` and `readyTimeoutMs` (1 to
120000, default 15000). After opening the page and before creating the adapter
or session, the CLI awaits `ready`. Single-page apps often draw after the
browser's load event; without this wait the first observation sees an empty
page. If `ready` rejects or does not finish in time, startup fails with exit code
1 and a message giving the page's origin and path (no query or hash), the first
line of the error and up to 500 characters of visible page text. `signal`
aborts when startup stops or the wait is abandoned. Projects without `ready`
start as before.

`--report PATH` writes, at shutdown, the session view plus `runs`: every
completed run report the CLI kept, oldest first. The CLI subscribes with
`onRunCompleted` when it owns the session (for `createSession`, at
`ownSession`), so runs beyond the session's 16 retained reports stay in the
file. `runsOmitted` counts finished runs that are not in `runs`: beyond 1,000
kept runs, or evicted by a session without `onRunCompleted`.

`--run FLOW` runs that recipe without a viewer, prints one line and shuts down as
Ctrl+C would. Repeat `--run` to run more flows in that order. Nothing is reset
between them, and the first flow that does not pass is the last to run. The exit
code is 0 only when every flow passed. `--report` keeps each run.

```text
PASS refuse_empty_note: Application requires a note (outcome validation, expected validation, effect not_attempted)
```

`--exit-after-startup` shuts down as Ctrl+C would once startup finishes, without
starting a viewer, and still writes `--report`. Scripted checks that run inside
`createSession` then end with the process; a project sets `process.exitCode` to
report a failed check. Without the flag the CLI keeps running until a signal.

For `createAdapter` projects the CLI creates the session with `pageEvidence`
on, unless the project sets `pageEvidence:false`.

`--use-my-open-chrome` selects Playwright's local `chrome` channel with
`noDefaults: true`. Chrome 144+ handles approval. The CLI waits for the user
to finish sign-in and selects a tab from the default context matching the
project's configured `frontend.targetOrigin`, or the origin of `project.url`.
Only HTTP(S) pages without embedded credentials qualify. Selection does not
navigate or reload the page. With `--chrome-tab NAME` the CLI asks nothing in the
terminal: it takes the one qualifying tab whose title contains NAME in upper or
lower case, brings it to the front and prints the title. Startup ends without a
choice when no such tab or more than one is open, or when it cannot read a
qualifying tab's title within five seconds. The option needs Chrome 144 or later,
because an older Chrome lets a program connect without asking the user.
This mode binds its viewer to host loopback. A failed connection ends startup.
`CHROMIUM` and `--headed` apply only when launching an owned browser.

An operator can supply the loopback address displayed by Chrome using
`--use-my-open-chrome --chrome-address 127.0.0.1:PORT`. This opens Chrome's
native approval WebSocket at `/devtools/browser` without reading a profile
file. The CLI makes one connection to the selected destination.

The CLI owns the debugging connection, viewer, session and project-owned
fixtures. It registers the user's browser, context and tab as attached.
Leaving the approved origin or closing the tab initiates the same shutdown as
Ctrl+C. For an attached viewer, `createViewer({captureOrigin, onDisconnect})`
binds capture to the selected origin and enables **Disconnect**. The control
addresses the current viewer instance and requests ordinary owner cleanup.
The project and its hooks remain trusted code with browser access.

## Viewer capture cleanup and startup retry — A3

`viewer.close()` shuts down its HTTP listener and streams even if CDP capture
cleanup rejects. Unresolved live-target capture cleanup rejects with an
`AggregateError` whose `error_code` is `cleanup_incomplete`; messages and nested
errors contain static cleanup labels, never raw CDP messages or causes. Retain
the viewer and call `close()` again to retry unfinished cleanup. Concurrent calls
share an attempt. Successful cleanup steps are not repeated. Successful detach,
confirmed page closure or the CDP session's close event disposes capture ownership;
a failed frame acknowledgement alone does not prove disconnection.

Capture failures triggered by background events stop streaming and disable the
viewer. While HTTP is still open, `/status` includes a safe
`cleanupError:{error_code:"cleanup_incomplete",error:string}` until ownership is
resolved. Explicit `close()` retries the retained handles. Cleanup never closes
the attached application, browser, context, page or driver session, and does not
change application execution, outcome or persistence evidence.

If viewer startup fails and capture cleanup also remains incomplete,
`createViewer()` rejects with a sanitized `AggregateError` carrying the same code
and an additive `close():Promise<void>` retry handle on the error itself. There
is no returned viewer in this case: callers must retain this error for retry or
register its `close` with their resource scope. Once cleanup succeeds, repeated
calls are harmless. If startup cleanup succeeds immediately, the original startup
error is preserved. These semantics cover rejected cleanup operations; they do
not introduce a deadline or abandon a CDP operation that has not settled.

## Sensitive command parameters

`type:"password"` is a bounded string parameter with the same required and
`maxLength` checks as text. The viewer renders a masked password input with
browser autofill and spellchecking disabled, captures its value unchanged for
the authorized handler, then immediately clears it. Ordinary text fields keep
their existing behavior. Runtimes before alpha.9 reject this unknown parameter type before
rendering, so a new sensitive model cannot silently degrade into a text field.

This is a presentation contract. Descriptor defaults and recipe parameters are
public metadata: never place credentials there. The runtime does not globally
redact arbitrary customer facts, errors, browser pages or reports; adapters must
keep private inputs out of those channels. The generic Swagger preparation field
uses this type because its request JSON may contain credentials.

## Swagger adapter

`@daedlo/runtime/swagger` exports bounded OpenAPI catalog/request/response helpers
and `createSwaggerAdapter`. The portable integration supplies a separate native
`swagger-engine` implementing `daedlo.swagger@1` and an explicit local project
profile. It uses the shared execution facade and the password parameter contract. It first shipped in alpha.9.

Rust owns observed Catalog/Selected/Prepared/Response states, execution/write
policy, canonical read recipes and outcome classification. The adapter observes
Swagger UI 5, validates supported OpenAPI transport inputs, uses guarded browser
actions and correlates one exact request with its response. Prepared inputs bind
to private browser authentication; changed cookies or Swagger authorization
invalidate preparation without exposing credentials or private digests in facts.
Existing service workers are refused. The adapter is trusted integration code,
not a security sandbox for untrusted application code.

Request/response values remain private. A documented, schema-valid 2xx response
is transport-contract evidence. Application persistence remains uncertain for a
write unless a trusted project verifier supplies independent exact-operation
proof. Per-run private evidence cannot be reused by a later request. Unknown
schema assertions, unobserved responses, redirects and ambiguous matches cannot
become success. Attached APIs, databases and contexts survive session close.

Read the [compatibility table and installation flow](../integrations/swagger/README.md)
and public types at `packages/runtime/src/swagger/index.d.ts`. Reports identify
both the temporary protocol launcher (`engineSha256`) and actual Rust model
executable (`swaggerEngineSha256`); neither hash proves source-to-binary build
provenance by itself. The portable tools contain the locked model source and isolated build helper;
select an explicit installed `runtimeRoot`. Managed Ninja/native Swagger startup
is not included: use the documented standalone CLI. Exact installed-package
verification and real customer acceptance remain separate evidence.
