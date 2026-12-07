import { lstat, readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Source keys are part of the application. Neither URL input nor the selected
// target supplies a filesystem path.
const files = {
  interface: "packages/universal-runtime/src/viewer/monitor.mjs",
  model: "crates/daedlo-engine/src/lib.rs",
  adapter: "examples/notebook/adapter.mjs",
  session: "packages/universal-runtime/src/session.mjs",
  workspace: "packages/universal/src/catalog.mjs",
  delivery: "scripts/release/universal.mjs",
  "viewer-server": "packages/universal-runtime/src/viewer/server.mjs",
  "stop-status": "tests/universal-stop-run-browser.test.mjs",
  "slow-recovery": "tests/universal-viewer-slow-recovery.test.mjs",
  "cli-stop": "packages/runtime/tests/cli-stop-browser.mjs",
  "notebook-model": "examples/notebook-engine/src/lib.rs",
  "model-protocol": "examples/notebook-engine/tests/protocol.rs",
  "roots-adapter": "integrations/roots/edit/adapter.mjs",
  "roots-adapter-tests": "integrations/roots/edit/tests/adapter.test.mjs",
  finalization: "tests/universal-recorder-finalization.test.mjs",
  journal: "packages/universal/vendor/tools/lib/run-journal.mjs",
  "catalog-tests": "tests/universal-catalog.test.mjs",
  "container-server": "tests/universal-container-server.test.mjs",
  "installed-recorder-stop":
    "packages/universal/src/receipts/installed-recorder-stop.txt",
};

const areas = [
  {
    id: "interface",
    name: "Interface",
    receiptKey: "installed-recorder-stop",
    shipped:
      "The live viewer and CLI expose controls and run status. Universal alpha.7 includes a workspace UI for recorded history.",
    localVerified:
      "Installed recorder 08df5ea passed on macOS ARM64. Save stayed usable after a 3.4-second status read and wrote one row. Stop expired after three seconds and sent no stale request.",
    description:
      "The viewer and API expose the actions you can take and the status you can see.",
    connections:
      "Sends commands to Session, receives run status, and reads recorded history from Workspace.",
    taskNote:
      "The installed candidate passed the Save and Stop checks. Its integration base still needs review.",
  },
  {
    id: "model",
    name: "Model",
    shipped:
      "The public Rust alpha.9 SDK lets each application define typed facts, states, commands, guards, and outcomes.",
    localVerified:
      "The installed SDK ran the notebook Save model on macOS ARM64. Each new target supplies and verifies its own model.",
    description:
      "The Rust engine evaluates the application team’s rules for states, commands, and outcomes.",
    connections:
      "Session supplies observed facts. Model returns the current state and allowed actions.",
    taskNote:
      "The model allowed Save. The viewer discarded the slow reply carrying that decision.",
  },
  {
    id: "adapter",
    name: "Adapter",
    shipped:
      "The notebook integration drives Save through Chromium and reads the saved note back through the app’s API. The Basic sample also demonstrates a rejected save that preserves the draft.",
    localVerified:
      "The isolated Roots canary exercised the Journal adapter. Switching the everyday driver still depends on running both drivers against the same corrected application.",
    description:
      "A target-specific adapter observes the app, performs guarded actions, and gathers evidence. The linked notebook adapter is a fixture.",
    connections:
      "Session requests observations or actions. Adapter reads or acts on the target application.",
    taskNote:
      "In the slow-status fixture the observation succeeded. The viewer needed to accept that result.",
  },
  {
    id: "session",
    name: "Session",
    shipped:
      "The released recorder drives one active run, handles pause, resume, and cooperative Stop, and reports the outcome and observed effects.",
    localVerified:
      "Basic passed local Stop review. Universal 08df5ea kept Save usable on a 3.4-second status read, expired Stop after three seconds, and returned HTTP 409 for a replaced run.",
    description:
      "The runtime owns the active run, dispatch, interruption, cleanup, and the final result.",
    connections:
      "Receives commands from Interface, consults Model, uses Adapter, and hands run evidence to the configured recorder.",
    taskNote:
      "Session checks the active run ID at dispatch. A delayed Stop for a replacement run must be rejected.",
  },
  {
    id: "workspace",
    name: "Workspace",
    shipped:
      "Universal alpha.7 stores target registrations, journals, reports, and reviewed evidence. The published guide restores the same 16-event history from backup.",
    localVerified:
      "The pending recorder fix at 537bd67 reopened a null-code rejection exactly. Journal-backed Stop checks preserved one finished report both before and after a save.",
    description:
      "Universal keeps target registrations, durable run journals, and history that you can reopen.",
    connections:
      "Receives run evidence through the recorder and supplies recorded history to Interface.",
    taskNote:
      "The journal-backed Stop check reopened one finished report after one independently observed save.",
  },
  {
    id: "delivery",
    name: "Delivery",
    receiptKey: "installed-recorder-stop",
    shipped:
      "The published Universal combination is workspace alpha.7, recorder alpha.6, and Rust SDK alpha.9. The install guide exercises the three together.",
    localVerified:
      "The recorder tarball from 08df5ea passed its installed Save and Stop checks on macOS ARM64. Docker candidate 35e48b7 separately passed six idle cycles, one save and report reopening on the existing Linux ARM64 daemon. A second native host is pending.",
    description:
      "Builds installable artifacts and verifies the version delivered to a user.",
    connections:
      "Packages and verifies Interface, Model, Adapter, Session, and Workspace through their user-facing entry points.",
    taskNote:
      "The installed recorder receipt identifies the tested archive by SHA-256. The public recorder uses the same alpha.6 version label.",
  },
];

const stopReview = {
  id: "universal-stop-review",
  title: "Review the Stop candidate against the integration base",
  product: "Universal recorder",
  primaryArea: "interface",
  relatedAreas: ["session"],
  status: "Local package verified",
  target: "Universal recorder 08df5ea · viewer fix 206ba28",
  summary:
    "Compare the intended integration base with the tested recorder and identify any changes that affect Save or Stop.",
  base: "69492552af1bc7878a5ec800b6667792ccb89f0d",
  fix: "206ba28f38bd762a235ac29969c0ae09a6bf2708",
  head: "08df5ea82aff3b80b00f9c4b3da86a0bef307828",
  checks: [
    "With healthy 3.4-second status reads, Save dispatches exactly once. A slow paused status still permits Resume.",
    "Stop expires three seconds after the poll starts. Only fresh status for the current active run enables it again.",
    "A delayed Stop for a replaced run returns HTTP 409 and the replacement run continues.",
  ],
};
const reviewFiles = [
  "interface",
  "viewer-server",
  "session",
  "stop-status",
  "slow-recovery",
  "cli-stop",
];
const brief = [
  "Review the local Universal Stop candidate against the intended integration base.",
  "Primary area: Interface. Trace the active run ID into Session at dispatch.",
  "In the Daedlo source checkout containing " +
    stopReview.head +
    ", record the candidate and the intended integration base. Compare the reviewed base " +
    stopReview.base +
    " with viewer fix " +
    stopReview.fix +
    ".",
  "Inspect the viewer diff: git diff " +
    stopReview.base +
    ".." +
    stopReview.fix +
    " -- packages/universal-runtime/src/viewer",
  "Acceptance checks:\n" +
    stopReview.checks.map((check) => "- " + check).join("\n"),
  "Start in:\n" +
    reviewFiles
      .slice(0, 3)
      .map((key) => files[key])
      .join("\n"),
  "If integration changes the viewer, session, or executable, pack the combined revision and install it in an isolated consumer with the locked dependencies. Repeat the affected checks. With CONSUMER set to the absolute installation directory, run the CLI check from the source checkout:\n" +
    'CLI_TEST_BINARY="$CONSUMER/node_modules/.bin/daedlo-universal-runtime" node --test ' +
    files["cli-stop"],
  "Read the installed-package result in " +
    files["installed-recorder-stop"] +
    ". Earlier source findings are in docs/verification.md.",
  "Return a local integration verdict with the base and candidate revisions, any relevant differences and the evidence supporting each check.",
].join("\n\n");

// Each area owns one handoff. Interface keeps the Stop integration review first.
const nextTasks = [
  { ...stopReview, sourceKeys: reviewFiles, brief },
  {
    id: "model-save-contract",
    primaryArea: "model",
    relatedAreas: ["adapter"],
    product: "Rust model SDK",
    title: "Check the notebook Save contract",
    status: "Proposed review",
    target: "Local source baseline 698e1d7 · notebook model",
    summary:
      "Trace one Save from observed facts through the guard and final verification. Produce a small checklist an agent can reuse when connecting the next application.",
    checks: [
      "Identify the facts that permit Save and a missing or unknown observation that refuses it.",
      "Show what the model requires from the post-save readback and the application session before it can report success.",
      "Return the model rules and their named tests, plus any untested case. Scope the result to this notebook model.",
    ],
    sourceKeys: ["model", "notebook-model", "model-protocol"],
    instructions:
      "Review examples/notebook-engine/tests/protocol.rs and run cargo test --locked -p notebook-engine --test protocol from an isolated checkout of 698e1d7 with its pinned toolchain.",
  },
  {
    id: "adapter-roots-paired-check",
    primaryArea: "adapter",
    relatedAreas: ["model"],
    product: "Roots integration",
    title: "Prepare the paired Journal correction check",
    status: "Needs corrected app revision",
    target: "Same corrected Roots revision for both drivers",
    summary:
      "Use the existing Roots canary handoff to prepare the Notes correction check before any change to the everyday driver.",
    checks: [
      "Confirm the corrected app revision and the two driver identities with the canary owner. Record any missing prerequisite.",
      "On the approved isolated fixture, require one Notes edit, one stored row, and the expected corrected notes and version on independent readback for each driver.",
      "Return the paired result or a blocked checklist to the canary owner. Keep everyday Roots on its current driver.",
    ],
    sourceKeys: ["roots-adapter", "roots-adapter-tests", "adapter"],
    instructions:
      "Use the existing R7 Roots promotion handoff, Journal case CR-02 (maintainer receipt: recovered-evidence-20261128/roots-universal-alpha7/promotion-handoff.md). If the corrected revision or authorized fixture is unavailable, prepare the evidence checklist only.",
  },
  {
    id: "session-report-capture",
    primaryArea: "session",
    relatedAreas: ["workspace"],
    product: "Universal recorder",
    title: "Triage a failed final report capture",
    status: "Local follow-up",
    target: "Recorder 08df5ea · synthetic resource snapshot failure",
    summary:
      "In a prior local fixture, a failed resource snapshot left the run busy and its report missing. Determine how the session should settle after an effect has already happened.",
    checks: [
      "Inject a final resource snapshot failure in a disposable session. Record busy state, current run ID, previous result, and whether the new report exists.",
      "Count the original effect and check that inspecting the report or retrying cleanup does not replay it.",
      "Return the observed close and retry behavior, the smallest regression check, and a proposed settlement rule.",
    ],
    sourceKeys: ["session", "finalization"],
    instructions:
      "Use a clean checkout at 08df5ea. Compare the controlled finalization cases with the retained maintainer receipt artifacts/runtime-foundations-review-20261203.QCpr58/universal-candidate-capture-failure.json. Keep this investigation separate from Stop integration review.",
  },
  {
    id: "workspace-incomplete-run",
    primaryArea: "workspace",
    relatedAreas: ["session"],
    product: "Universal workspace",
    title: "Verify reopening an interrupted run",
    status: "Proposed verification",
    target: "Local source baseline 698e1d7 · disposable workspace",
    summary:
      "Check what history shows when a journal ends before the recorder writes a final report.",
    checks: [
      "Use a disposable workspace and interrupt a run after recording effect intent but before its final report. Record its run ID and original journal bytes.",
      "Reopen and index it. Confirm the same run remains incomplete with an uncertain effect and no invented successful report.",
      "Verify the journal bytes and application write count are unchanged by reading history. Return the run ID and observations.",
    ],
    sourceKeys: ["workspace", "journal", "catalog-tests"],
    instructions:
      "Start with the partial-tail and incomplete-history cases in tests/universal-catalog.test.mjs. Use a disposable fixture with independent write counting for any additional readback.",
  },
  {
    id: "delivery-arm64-preflight",
    primaryArea: "delivery",
    relatedAreas: ["workspace"],
    product: "Universal Docker",
    title: "Check clean-host ARM64 readiness",
    status: "Needs authorized receiver",
    target: "D1 candidate 35e48b7 · independent native Linux ARM64 host",
    summary:
      "Prepare the receiving-host check for the exact standalone image. The existing receipt covers the source Mac’s Docker daemon.",
    checks: [
      "Confirm the intended native Linux ARM64 receiver and archive window with the existing delivery owner.",
      "Compare the pinned image ID and measured archive and Docker headroom with the D1 preflight runbook.",
      "Return ready or blocked with the missing prerequisite. The later acceptance requires one write, independent readback, report reopening after restart, and clean exit.",
    ],
    sourceKeys: ["delivery", "container-server"],
    instructions:
      "Use the maintainer runbook artifacts/d1-clean-host-preflight-20261204/RUNBOOK.md. Candidate 35e48b7c5050dfc092e660468dcd7d93cd6cbb17 has image ID sha256:7f8d44008fbcaa8c0d60322579d442188ff4ad71cba8998f366dbc60b5dcd9be. Keep the handoff to preflight. Export, transfer, provisioning, builds, and deployment require their own authorization.",
  },
];

const packageRoot = resolve(fileURLToPath(new URL("../", import.meta.url)));
const checkoutRoot = resolve(packageRoot, "../..");
const inSourceCheckout =
  packageRoot === join(checkoutRoot, "packages", "universal");

async function localSource(key) {
  if (!Object.hasOwn(files, key)) return null;
  const path = files[key];
  const packagePrefix = "packages/universal/";
  let local;
  if (path.startsWith(packagePrefix))
    local = join(packageRoot, path.slice(packagePrefix.length));
  else if (inSourceCheckout) local = join(checkoutRoot, path);
  else return null;
  try {
    if ((await realpath(local)) !== local || !(await lstat(local)).isFile())
      return null;
    return local;
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "ELOOP"].includes(error.code))
      return null;
    throw error;
  }
}

export async function listAreas() {
  const sources = new Map(
    await Promise.all(
      Object.keys(files).map(async (key) => {
        const available = Boolean(await localSource(key));
        return [
          key,
          {
            path: files[key],
            available,
            url: available ? "/api/areas/source/" + key : null,
          },
        ];
      }),
    ),
  );
  const tasks = nextTasks.map(
    ({ sourceKeys, instructions, brief: pinnedBrief, ...task }) => {
      const taskSources = sourceKeys.map((key) => sources.get(key));
      const taskBrief =
        pinnedBrief ??
        [
          task.title + " · " + task.product,
          "Primary area: " +
            task.primaryArea +
            ". Related areas: " +
            task.relatedAreas.join(", ") +
            ".",
          task.target,
          task.summary,
          instructions,
          "Acceptance checks:\n" +
            task.checks.map((check) => "- " + check).join("\n"),
          "Start in:\n" + taskSources.map((source) => source.path).join("\n"),
          "Report the inspected revision, the checks actually run, and any remaining prerequisite.",
        ].join("\n\n");
      return { ...task, sources: taskSources, brief: taskBrief };
    },
  );
  return {
    asOf: "2026-12-07",
    areas: areas.map(({ receiptKey, ...area }) => ({
      ...area,
      source: sources.get(area.id),
      ...(receiptKey && { verificationReceipt: sources.get(receiptKey) }),
      nextTaskId: tasks.find((task) => task.primaryArea === area.id).id,
    })),
    tasks,
    task: tasks[0],
  };
}

export async function readAreaSource(key) {
  const local = await localSource(key);
  if (!local) return null;
  return { path: files[key], content: await readFile(local, "utf8") };
}
