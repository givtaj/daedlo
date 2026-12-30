# Daedlo runtime — `@daedlo/runtime`

The package import is `@daedlo/runtime`; `daedlo` is the primary command.
The `browser-driver` command remains a compatibility alias.

**Assisted alpha for macOS arm64 onboarding.**
Read LICENSE and THIRD_PARTY_NOTICES.md: Apache-2.0 for the public core, with
required legacy MIT and third-party notices retained. Earlier releases keep
their original terms; customer models, adapters, flows and data remain separate.


Local visible browser control through a versioned native Rust application model.
One ESM package includes the session runtime, generic viewer, resource scope and CLI.

The alpha.6 viewer groups recipes with identical authored starting steps into
expandable shared paths and offers an ordered step preview for every recipe.
Existing model descriptors work unchanged. Previewing does not execute anything;
each run still performs the full canonical recipe with fresh guards. Shared paths
compare command IDs and parameters, never labels or inferred page prerequisites,
and show command labels without printing recipe parameters.
Node 22+ and Playwright Chromium are required. The application supplies its own
compiled engine executable and trusted browser adapter.

```js
import {createDriverSession, createViewer} from '@daedlo/runtime';

const session = await createDriverSession({page, context, enginePath, adapter});
const viewer = await createViewer({page, context, session});
console.log(viewer.url);
const state = await session.observe();
const result = await session.execute('save', {}, state.revision);
// Inspect result.execution, result.outcome and result.effect separately.
await viewer.close();
await session.close(); // Preserves the supplied browser/page.
```

Optional `presentations` config adds narrated, paced playback of an existing
command or canonical recipe. Supply `{id,title,recipe,stages}` with one
`{title,explanation?,holdMs?,manual?}` stage per recipe step; a single command uses
`command` and optional `params` instead of `recipe`. Holds follow successful model
verification, default to 10 seconds, and do not depend on execution speed.
`startPresentation(id, revision)` uses the same guarded session; `pause`, `resume`
and `stop` remain available. `advancePresentation(snapshot.presentation.stageId)`
advances only the current unpaused hold. Fresh state/session checks continue during
holds, including while paused; unexpected changes halt without replay. Snapshot
and result presentation status/captions are separate from outcome/effect evidence.
Configuration is validated at attachment; no presentation starts automatically.
The complete public shapes and bounds are in `src/index.d.ts`.

The adapter supplies `{model:{id,version}, observe, handlers}` with optional
`beginRun`, `endRun`, `settle`, `evidence`, `effectStatus` and `close` hooks. `beginRun` resets
per-run request tracking only; it must not change the application. `effectStatus`
must describe the current run, not a previous successful request. Each handler
uses guarded `click`, `fill`, `select`, `press` or `effect` helpers. Adapters remain
trusted code, not sandboxed plugins. A model mismatch or missing handler prevents
session creation; invalid/stale commands refuse before application effects.

`effectStatus()` may return `{status, operations:[{id,label,status}]}` to distinguish
setup writes from the operation a recipe is checking. There are at most 16
operations; IDs are unique, 1–64 ASCII characters (letters/digits followed by
letters/digits or `._:-`), and labels are nonempty, at most 120 characters, without
control characters. Use adapter-authored public local IDs and static labels, never
request tokens, payload hashes or user content. Extra fields are stripped;
malformed metadata becomes `uncertain`. A run with no attempted guarded effect
always reports `not_attempted` without operation metadata.

Results include the descriptor command/recipe ID (`command`), a `recipe` flag and
ISO `startedAt`/`finishedAt` timestamps. Unknown requested identifiers are recorded
as `command:null`. `session.report()` returns the current bounded session view and
`completedRunIds`. `session.report({runId})` returns a detached completed report
from the latest 16 runs, or `null` when unavailable. Its captured result, identity,
resources and run-only events do not change with later commands or caller edits.
At most 200 events are retained; `eventRange` gives the first/last sequence and
`retainedFirst`/`truncated` so partial history is explicit. These in-memory reports
contain summaries, not raw facts, command parameters or persistence proof. The
runtime puts page content into them only as page evidence, described below.
The session view's `completedRunsEvicted` counts reports dropped from memory, and
`session.onRunCompleted(listener)` receives a copy of every completed report as it
finishes.

`ok:true` only says a step ran. `passed` is true only for a completed step with
outcome `success`; check it (or `outcome.kind`) to know whether a step worked.
With `pageEvidence` on, a step that did not pass keeps `lastResult.page.text`
(the first 500 characters of visible text, never form field text) and its
completed report keeps a JPEG screenshot. The runtime masks the form fields that it
finds, but it can miss one, and nothing else is masked, so treat those reports as
private. The CLI turns `pageEvidence` on for `createAdapter` projects;
`pageEvidence:false` in the project turns it off.
A command descriptor may declare `writes:true|false`: effects only from
`writes:false` commands report `not_attempted` without calling `effectStatus()`,
and an attempted `writes:true` command cannot report `not_attempted`.
`x.fill(locator, value, {instant:true})` enters long text in one guarded step.

`endRun({runId,command,recipe})` is awaited after every active run, including
rejection, stop and failure, before its report is captured. It cleans only owned
transient resources such as injected routes; it must not replay application
actions. Retain failed cleanup handles for a later retry. If cleanup throws, the
runtime preserves execution/outcome/effect evidence, sets `ok:false` and
`cleanupFailed:true`, and adds a safe `cleanupError` with code
`cleanup_incomplete`. The adapter's raw error is never included in public reports.

`daedlo --project ./project.mjs` launches a new owned browser. The trusted
project module exports `createProject({resources})`, returning either
`{url,enginePath,createAdapter({page,context}),identity?,presentations?,pageEvidence?}` or
`{url,createSession({page,context,resources,signal,ownSession})}`. These routes are
mutually exclusive. The default adapter route is unchanged. The custom route
returns a complete `DriverSession` facade; its `report().identity.model` must
identify the model. The viewer, shutdown and final `--report` all use that exact
facade, preserving application control policy without copying launcher lifecycle.
The CLI itself does not run sign-in or authored commands during startup.

Either route may add `ready({page,context,signal})`: the CLI awaits it after
opening `url` and before the first observation, so single-page apps can draw
first. It times out after `readyTimeoutMs` (default 15000) and the error says
what the page showed. `--report PATH` keeps up to 1,000 completed runs in `runs`;
`runsOmitted` counts any that are missing.
`--exit-after-startup` exits once startup finishes, without a viewer, for checks
scripted inside `createSession`; the project sets `process.exitCode` on failure.

### Use my open Chrome

```sh
daedlo --project ./project.mjs --use-my-open-chrome
```

In desktop Chrome 144 or later, open `chrome://inspect/#remote-debugging` and
enable remote debugging. Open your application in that Chrome profile. If it
asks you to sign in, complete the usual password, SSO or passkey prompt there.
Press Enter in the Daedlo terminal when ready, then choose **Allow** in Chrome.
Chrome grants browser-wide debugging access, so use a trusted project and adapter.

If Chrome shows **Server running at** but Daedlo cannot discover it, copy the
address from that settings page. For example, if it shows `127.0.0.1:9222`, run:

```sh
daedlo --project ./project.mjs --use-my-open-chrome --chrome-address 127.0.0.1:9222
```

Chrome still asks you to approve the connection. This option also works when
the operating system restricts access to Chrome's discovery file.

Daedlo uses the open tab at the project's origin. If several tabs match, enter
a tab number to bring it to the front, then type `use` to confirm. If none
match, open the app and press Enter to check again. The viewer starts on the
selected page, preserving its draft and sign-in. Choose **Disconnect** in the
viewer or press Ctrl+C in the terminal when finished. The tab and Chrome stay
open. Closing the tab or navigating it to another site ends the attachment.

When your coding agent starts Daedlo, name the tab in the command. First sign in,
open the app in Chrome and answer any question that is still open in a tab:

```sh
daedlo --project ./project.mjs --use-my-open-chrome --chrome-tab "Orders"
```

Daedlo then asks nothing in the terminal, and you only choose **Allow** in
Chrome. The name is a part of the tab's title; upper and lower case don't matter.
Exactly one open tab at the project's origin must have it. Daedlo brings that tab
to the front and prints its title. Otherwise it stops and leaves your tabs as
they are.

### Project resource ownership

Register owned fixture resources with `resources.own(handle,{label,close})`; use
`attach` for existing resources that must survive. A factory must register partial
resources before awaiting further work. For a session created before optional
application startup actions, call `ownSession(facade)` immediately: returning that
same object does not register or close it twice. This helper acquires cleanup
ownership only; it does not activate the session or expose it to the viewer.
Closable invalid returns are also acquired before validation so they can be cleaned.
A factory that throws before returning has no active session: its registered partial
resources are cleaned, but `--report` is not written for that unreturned session.

Ctrl+C immediately aborts the factory's `signal`, then waits for startup and active
runs to settle before closing owned resources. A factory that performs startup
actions must stop its facade on abort and check the signal before each next action:

```js
async function createSession({page, context, signal, ownSession}) {
  const facade = ownSession(await createApplicationSession({page, context}));
  const abort = () => facade.stop();
  signal.addEventListener("abort", abort, {once: true});
  try {
    signal.throwIfAborted();
    // Only if explicitly requested by the application launcher:
    await requestedStartupAction(facade);
    signal.throwIfAborted();
    return facade;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
```

The trusted factory is responsible for honoring cancellation and for any resources
it neither registers nor returns. Cleanup failures retain owned handles for the
next signal to retry; cleanup never reruns startup or application commands. Existing
attached services and independently owned sessions remain untouched.

The initial supported contract is protocol 1 with exact adapter/model version
matching. Viewer reconnect does not replay actions. Pause/stop is cooperative and
cannot undo submitted requests. Safe retries require application idempotency.
The server binds loopback and is not an authenticated multiuser service.
