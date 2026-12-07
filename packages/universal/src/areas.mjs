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
};

const areas = [
  {
    id: "interface",
    name: "Interface",
    description:
      "The viewer and API expose the actions you can take and the status you can see.",
    connections:
      "Sends commands to Session, receives run status, and reads recorded history from Workspace.",
    taskNote:
      "A healthy 3.4-second status read disabled Save. The viewer fix is ready for local integration review.",
  },
  {
    id: "model",
    name: "Model",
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
    description:
      "Builds installable artifacts and verifies the version delivered to a user.",
    connections:
      "Packages and verifies Interface, Model, Adapter, Session, and Workspace through their user-facing entry points.",
    taskNote:
      "The Stop evidence covers the local source candidate. Package acceptance is a separate step.",
  },
];

const stopReview = {
  id: "universal-stop-review",
  title: "Keep Save usable on slow status reads",
  product: "Universal recorder",
  primaryArea: "interface",
  relatedAreas: ["session"],
  status: "Verified locally",
  summary:
    "Review the existing viewer fix for integration against the previously reviewed Universal recorder.",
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
  "Review the local Daedlo Universal Stop fix for integration.",
  "Primary area: Interface. Trace the active run ID into Session at dispatch. Keep Basic at its reviewed revision.",
  "In the Daedlo source checkout containing " +
    stopReview.head +
    ", prepare an isolated clean checkout at that exact revision. Confirm git rev-parse HEAD before running the checks. Compare the reviewed base " +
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
  "From the checkout root, with the locked Playwright and its Chromium available:\n" +
    "node --test --test-concurrency=1 " +
    files["stop-status"] +
    " " +
    files["slow-recovery"] +
    "\n" +
    'CLI_TEST_BINARY="$PWD/packages/universal-runtime/src/cli.mjs" node --test ' +
    files["cli-stop"],
  "Previous local evidence: docs/verification.md, section “Universal recorder slow status and exact journal reopening”.",
  "Use a disposable local fixture. Return a review verdict, exact tested revision, and the result for each check. Distinguish fresh observations from the previous evidence.",
].join("\n\n");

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
  return {
    areas: areas.map((area) => ({ ...area, source: sources.get(area.id) })),
    task: {
      ...stopReview,
      sources: reviewFiles.map((key) => sources.get(key)),
      brief,
    },
  };
}

export async function readAreaSource(key) {
  const local = await localSource(key);
  if (!local) return null;
  return { path: files[key], content: await readFile(local, "utf8") };
}
