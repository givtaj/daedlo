import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDriverSession } from "../../packages/runtime/src/index.mjs";
import {
  createAdapter,
  origin,
  readFacts,
  readJournalDay,
  waitUntilDrawn,
} from "./adapter.mjs";

const executable =
  process.platform === "win32"
    ? "daedlo-roots-demo-model.exe"
    : "daedlo-roots-demo-model";
export const enginePath = fileURLToPath(
  new URL("./engine/target/debug/" + executable, import.meta.url),
);

// Each check clicks Try the demo itself, so no two checks share an account.
export const checks = [
  {
    name: "saved",
    note: () => "Daedlo check " + new Date().toISOString(),
    expected: { execution: "completed", outcome: "success", effect: "saved" },
  },
  {
    name: "validation",
    note: () => "",
    expected: {
      execution: "completed",
      outcome: "validation",
      effect: "rejected",
    },
  },
  {
    name: "refused",
    note: () => "x".repeat(4001),
    expected: {
      execution: "rejected",
      error_code: "note_too_long",
      effect: "not_attempted",
    },
  },
];

// Leaves any previous demo, starts a new one, opens an experience draft,
// fills the note and saves. Returns the save result and the day's counts.
export async function runCheck({ session, adapter, page, context }, note) {
  const run = async (id, params = {}) => {
    const { revision } = await session.snapshot();
    return session.execute(id, params, revision);
  };
  const failed = (id, result) =>
    Error(
      `${id} did not succeed: ` +
        (result.error ?? result.outcome?.label ?? result.execution),
    );
  const step = async (id, params) => {
    const result = await run(id, params);
    if (result.outcome?.kind !== "success") throw failed(id, result);
  };
  const state = async () => (await session.snapshot()).state?.id ?? "";
  if ((await state()) === "demo.journal.draft") await step("cancel");
  if ((await state()).startsWith("demo.")) await step("sign_out");
  // When busy, Roots asks to wait 5 seconds. Each try already waits longer.
  let demoTries = 0;
  for (;;) {
    const result = await run("start_demo");
    demoTries++;
    if (result.outcome?.kind === "success") break;
    if (result.outcome?.kind !== "recoverable_error" || demoTries === 4)
      throw failed("start_demo", result);
  }
  await step("open_journal");
  await step("log_experience");
  if (note) await step("fill_note", { note });
  const before = await readFacts(page);
  const result = await run("save");
  if (result.execution !== "rejected" || !before.target_date)
    return { result, demoTries, readback: adapter.lastReadback() };
  // Daedlo refused before clicking: check that Roots shows nothing new.
  const reload = await readJournalDay(
    context,
    before.target_date,
    note,
    before.account,
  );
  return {
    result,
    demoTries,
    readback: {
      countBefore: before.selected_day?.count ?? null,
      pageCount: (await readFacts(page)).selected_day?.count ?? null,
      reloadCount: reload?.count ?? null,
      reloadMatches: reload?.matches ?? null,
      reads: 1,
    },
  };
}

function problems(expected, result, readback) {
  const actual = {
    execution: result.execution,
    outcome: result.outcome?.kind,
    effect: result.effect?.status,
    error_code: result.error_code,
  };
  const found = Object.entries(expected)
    .filter(([key, value]) => actual[key] !== value)
    .map(([key, value]) => `${key} was ${actual[key]}, expected ${value}`);
  const r = readback;
  if (
    expected.execution === "rejected" &&
    !(
      r?.pageCount === r?.countBefore &&
      r.reloadCount === r.countBefore &&
      r.reloadMatches === 0
    )
  )
    found.push("could not confirm that the day's count stayed the same");
  return found;
}

function describe(entry) {
  const r = entry.readback;
  const result = [
    entry.execution,
    entry.outcome ?? entry.error_code,
    entry.effect,
  ].join(" / ");
  const counts = r
    ? `; day count ${r.countBefore} before, ${r.reloadCount} after reload, ` +
      `${r.reloadMatches} matching` +
      (r.reads > 1 ? ` (${r.reads} reads)` : "")
    : "";
  const tries =
    entry.demoTries > 1 ? `; demo started on try ${entry.demoTries}` : "";
  const verdict = entry.problems.length
    ? "FAIL " + entry.problems.join("; ")
    : "PASS";
  return `${entry.name}: ${result} in ${entry.seconds} s${counts}${tries}. ${verdict}`;
}

const passedAll = (summary) =>
  summary.length === checks.length &&
  summary.every((entry) => !entry.problems.length);

export async function runChecks({
  session,
  adapter,
  page,
  context,
  directory,
  signal,
}) {
  const summary = [];
  for (const check of checks) {
    signal?.throwIfAborted();
    const started = performance.now();
    const entry = { name: check.name, problems: [] };
    summary.push(entry);
    try {
      const { result, demoTries, readback } = await runCheck(
        { session, adapter, page, context },
        check.note(),
      );
      Object.assign(entry, {
        execution: result.execution,
        outcome: result.outcome?.kind,
        effect: result.effect?.status,
        error_code: result.error_code,
        label: result.outcome?.label ?? result.error,
        demoTries,
        saveSeconds:
          (Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 1000,
        readback,
        problems: problems(check.expected, result, readback),
      });
      if (directory && result.runId)
        await writeFile(
          join(directory, check.name + ".json"),
          JSON.stringify(session.report({ runId: result.runId }), null, 2) +
            "\n",
          { mode: 0o600 },
        );
    } catch (error) {
      entry.problems.push(error.message);
      entry.stopped = true;
    }
    entry.seconds = Math.round(performance.now() - started) / 1000;
    if (directory)
      await page
        .screenshot({ path: join(directory, check.name + ".png") })
        .catch(() => {});
    console.log(describe(entry));
    // A step that did not succeed leaves the page in an unknown place.
    if (entry.stopped) break;
  }
  if (directory)
    await writeFile(
      join(directory, "summary.json"),
      JSON.stringify(summary, null, 2) + "\n",
      { mode: 0o600 },
    );
  const passed = passedAll(summary);
  console.log(
    passed ? "PASS: all three Roots demo checks" : "FAIL: see the lines above",
  );
  return summary;
}

export async function createProject() {
  try {
    await access(enginePath);
  } catch {
    throw Error(
      "Build the Roots demo model first:\n" +
        "  cargo build --locked --manifest-path integrations/roots-demo/engine/Cargo.toml",
    );
  }
  const parent = fileURLToPath(
    new URL("../../artifacts/roots-demo/", import.meta.url),
  );
  return {
    url: origin + "/",
    ready: ({ page, signal }) => waitUntilDrawn(page, { signal }),
    async createSession({ page, context, signal, ownSession }) {
      await mkdir(parent, { recursive: true, mode: 0o700 });
      const directory = await mkdtemp(join(parent, "run-"));
      console.log("Evidence directory: " + directory);
      const adapter = createAdapter(page, context);
      const session = ownSession(
        await createDriverSession({
          page,
          context,
          enginePath,
          adapter,
          identity: { application: "roots-demo" },
          // A step that does not pass keeps the page text and a screenshot.
          pageEvidence: true,
        }),
      );
      const stop = () => session.stop();
      signal.addEventListener("abort", stop, { once: true });
      try {
        const summary = await runChecks({
          session,
          adapter,
          page,
          context,
          directory,
          signal,
        });
        // With --exit-after-startup the CLI exits with this code.
        if (!passedAll(summary)) process.exitCode = 1;
      } finally {
        signal.removeEventListener("abort", stop);
      }
      return session;
    },
  };
}
