import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { constants } from "node:fs";
import {
  access,
  link,
  lstat,
  mkdir,
  mkdtemp,
  rm,
  stat,
  unlink,
} from "node:fs/promises";
import { delimiter, join, resolve } from "node:path";
import { text } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createDriverSession } from "../../packages/runtime/src/index.mjs";
import { createStarterAdapter } from "../starter/adapter.mjs";
import { buildStarterModel } from "../starter/build-model.mjs";
import { createStarterFixture } from "../starter/fixture.mjs";
import { createReportArchive } from "../starter/report-archive.mjs";

// The sample compiles its model with Cargo. Look it up the way the build's
// spawn will, before anything starts, so a machine without Rust gets install
// steps instead of a compiler stack trace. An unset PATH is left to the spawn.
async function cargoOnPath() {
  const path = process.env.PATH;
  if (path === undefined) return true;
  const windows = process.platform === "win32";
  const names = windows ? ["cargo.exe", "cargo.com"] : ["cargo"];
  const directories = path.split(delimiter).map((entry) => {
    const unquoted = windows ? entry.replace(/^"(.*)"$/, "$1") : entry;
    return resolve(unquoted);
  });
  if (windows) directories.unshift(process.cwd());
  for (const directory of directories)
    for (const name of names) {
      const candidate = join(directory, name);
      try {
        await access(candidate, constants.X_OK);
        if ((await stat(candidate)).isFile()) return true;
      } catch {
        // Not here; keep looking.
      }
    }
  return false;
}

async function requireCargo() {
  if (await cargoOnPath()) return;
  const install =
    process.platform === "win32"
      ? "  Download and run rustup-init.exe from https://rustup.rs"
      : "  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh";
  throw Error(
    [
      "Rust is not installed: the sample builds its note model with cargo, and no cargo command was found on PATH.",
      "Install Rust with rustup:",
      install,
      "Then open a new terminal and run npm run sample:save again. The first build also downloads the pinned Rust version.",
    ].join("\n"),
  );
}

async function buildEngine(directory, resources, signal) {
  const build = await mkdtemp(join(directory, ".build-"));
  const owned = await lstat(build);
  resources.own(build, {
    label: "temporary starter model build",
    close: async (path) => {
      const current = await lstat(path).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (!current) return;
      if (current.dev !== owned.dev || current.ino !== owned.ino)
        throw Error("The starter build directory was replaced.");
      await rm(path, { recursive: true });
    },
  });
  console.log("Building the disposable note model…");
  // Cargo's output is captured, so a first build that downloads the pinned
  // Rust toolchain would otherwise leave the terminal silent for half a minute.
  const started = performance.now();
  const progress = setInterval(() => {
    const seconds = Math.round((performance.now() - started) / 1000);
    console.log(
      seconds < 15
        ? `Still building (${seconds} s). A first build also downloads the pinned Rust version and the model’s dependencies; later runs take seconds.`
        : `Still building (${seconds} s)…`,
    );
  }, 10000);
  progress.unref();
  try {
    return await compileEngine(build, resources, signal);
  } finally {
    clearInterval(progress);
  }
}

async function compileEngine(build, resources, signal) {
  signal.throwIfAborted();
  if (process.platform === "win32") return buildStarterModel({ output: build });
  // Give this POSIX sample its own process group. Cargo can exit on TERM
  // before rustc or its wrapper, which may still be writing to the target.
  const tool = fileURLToPath(
    new URL("../starter/build-model.mjs", import.meta.url),
  );
  const builder = spawn(process.execPath, [tool, "--output", build], {
    detached: true,
    stdio: ["ignore", "pipe", "inherit"],
  });
  function signalGroup(value) {
    if (!builder.pid) return false;
    try {
      return process.kill(-builder.pid, value);
    } catch (error) {
      if (error.code === "ESRCH") return false;
      // Darwin may report EPERM to a presence probe while the group is
      // exiting. Keep its temporary files until the OS reports ESRCH.
      if (value === 0 && error.code === "EPERM") return true;
      throw Object.assign(error, { cleanupPending: true });
    }
  }
  const stop = () => signalGroup("SIGTERM");
  let cancelled = false;
  let forced = false;
  resources.own(builder, {
    label: "starter compiler process group",
    close: async () => {
      if (!cancelled) return;
      const start = performance.now();
      while (signalGroup(0)) {
        const elapsed = performance.now() - start;
        if (elapsed > 5000) {
          throw Object.assign(
            Error("Starter compiler group has not finished."),
            { cleanupPending: true },
          );
        }
        if (!forced && elapsed > 2000) {
          signalGroup("SIGKILL");
          forced = true;
        }
        await delay(25);
      }
      cancelled = false;
    },
  });
  signal.addEventListener("abort", stop, { once: true });
  try {
    const [[code], output] = await Promise.all([
      once(builder, "close"),
      text(builder.stdout),
    ]);
    signal.throwIfAborted();
    if (code !== 0)
      throw Error(
        "The starter model build failed; see the compiler output above.",
      );
    return JSON.parse(output);
  } finally {
    cancelled = signal.aborted;
    signal.removeEventListener("abort", stop);
  }
}

async function runSample({ session, fixture, page, directory, signal }) {
  const archive = createReportArchive({ directory });
  const runRecipe = async () => {
    const { revision } = await session.snapshot();
    signal.throwIfAborted();
    const result = await archive.run(session, () =>
      session.runRecipe("save_example", revision),
    );
    if (!result.runId || archive.status().pending)
      throw Error("Could not archive the completed sample run in " + directory);
    assert.ok(!result.cleanupFailed, "Sample recipe cleanup was incomplete");
    return result;
  };
  const nameReport = async (result, name) => {
    const captured = join(directory, result.runId + ".json");
    const destination = join(directory, name + ".json");
    await link(captured, destination);
    await unlink(captured);
    return destination;
  };
  const notes = async () => {
    const response = await fetch(new URL("/api/notes", fixture.url), {
      signal,
    });
    assert.equal(response.status, 200, "The fixture readback must succeed");
    const { items } = await response.json();
    assert.ok(Array.isArray(items), "The fixture must return its note list");
    return items;
  };

  assert.deepEqual(await notes(), []);
  const saved = await runRecipe();
  assert.equal(saved.ok, true, "The sample save must finish successfully");
  assert.equal(saved.execution, "completed");
  assert.equal(saved.outcome?.kind, "success");
  assert.equal(saved.effect.status, "saved");
  const stored = await notes();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].text, "Starter note");
  assert.equal(stored[0].category, "plain");
  assert.equal(fixture.writes, 1);
  const savedPath = await nameReport(saved, "saved");
  console.log("Saved: completed / success / saved (1 matching note)");
  console.log("Saved report: " + savedPath);

  const draft = "Pending draft";
  const { revision } = await session.snapshot();
  signal.throwIfAborted();
  const edit = await session.execute(
    "edit",
    { text: draft, category: "plain" },
    revision,
  );
  assert.ok(!edit.cleanupFailed, "Sample draft cleanup was incomplete");
  assert.equal(edit.ok, true, "The sample draft must finish successfully");
  assert.equal(edit.execution, "completed");
  assert.equal(edit.outcome?.kind, "success");
  const rejected = await runRecipe();
  assert.equal(rejected.ok, false);
  assert.equal(rejected.execution, "rejected");
  assert.equal(rejected.error_code, "recipe_disabled");
  assert.equal(rejected.effect.status, "not_attempted");
  assert.equal(
    await page.getByLabel("Note", { exact: true }).inputValue(),
    draft,
  );
  assert.deepEqual(await notes(), stored);
  assert.equal(fixture.writes, 1);
  const rejectedPath = await nameReport(rejected, "rejected");
  console.log(
    "Rejected: rejected / recipe_disabled / not_attempted (1 note, pending draft preserved)",
  );
  console.log("Rejected report: " + rejectedPath);
}

export async function createProject({ resources }) {
  await requireCargo();
  const parent = fileURLToPath(
    new URL("../../artifacts/sample-save/", import.meta.url),
  );
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(parent, "run-"));
  console.log("Evidence directory: " + directory);
  const fixture = resources.own(await createStarterFixture(), {
    label: "disposable note fixture",
    close: (owned) => owned.close(),
  });
  return {
    url: fixture.url,
    frontend: {
      name: "Disposable note sample",
      targetOrigin: fixture.url,
      model: { id: "starter", version: "1" },
      evidenceLocation: directory,
      ownership: { browser: "owned", context: "owned", application: "owned" },
    },
    async createSession({ page, context, signal, ownSession }) {
      const { enginePath } = await buildEngine(directory, resources, signal);
      signal.throwIfAborted();
      const adapter = createStarterAdapter(page);
      let session;
      try {
        session = ownSession(
          await createDriverSession({
            page,
            context,
            enginePath,
            adapter,
            identity: { application: "starter-fixture/1" },
          }),
        );
      } catch (error) {
        resources.own(adapter, {
          label: "starter observers",
          close: (owned) => owned.close(),
        });
        throw error;
      }
      const stop = () => session.stop();
      signal.addEventListener("abort", stop, { once: true });
      try {
        signal.throwIfAborted();
        await runSample({ session, fixture, page, directory, signal });
        return session;
      } finally {
        signal.removeEventListener("abort", stop);
      }
    },
  };
}
