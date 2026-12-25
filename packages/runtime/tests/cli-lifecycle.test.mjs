import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { createDriverSession, createResourceScope } from "../src/index.mjs";
import { viewerAddress } from "../src/viewer/address.mjs";
import {
  validateProjectReady,
  waitForProjectReady,
} from "../src/project-ready.mjs";

// Exercise the actual launcher control flow without starting a browser or server.
// Only its module boundaries are replaced; the first regression uses the real
// session and resource scope, including its protocol process and final reports.
const source = (
  await readFile(new URL("../src/cli.mjs", import.meta.url), "utf8")
)
  .replace(/^#!.*\n/, "")
  .replace(/^import .*?;\n/gms, "")
  .replace(/main\(\)\.catch\([\s\S]*$/, "return main();")
  .replace("await import(pathToFileURL(opt.project).href)", "injectedProject")
  .replace("await import(playwrightSpecifier)", "injectedPlaywright");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const launch = new AsyncFunction(
  "resolve",
  "writeFile",
  "injectedPlaywright",
  "pathToFileURL",
  "createDriverSession",
  "createResourceScope",
  "createViewer",
  "viewerAddress",
  "process",
  "console",
  "injectedProject",
  "setInterval",
  "clearInterval",
  "validateProjectReady",
  "waitForProjectReady",
  source,
);
const enginePath = fileURLToPath(new URL("./fake-engine.mjs", import.meta.url));
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const tick = () => new Promise((r) => setImmediate(r));
async function bounded(promise) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error("CLI did not settle within 2s")),
          2000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function harness(overrides = {}) {
  const process = new EventEmitter();
  process.env = overrides.env ?? {};
  process.argv = [
    "node",
    "cli",
    "--project",
    "/mock/project.mjs",
    "--report",
    "/mock/report.json",
    ...(overrides.args ?? []),
  ];
  const calls = { browser: 0, session: 0, viewer: 0, attached: 0, reports: [] };
  const lines = [];
  const diagnostics = [];
  const diagnostic = deferred();
  const ready = deferred();
  const intervals = new Set();
  let scope;
  const page = { goto: async () => {}, isClosed: () => false };
  const browser = {
    newContext: async () => ({ newPage: async () => page }),
    close: async () => {
      calls.browser++;
      await overrides.closeBrowser?.();
    },
  };
  const session = {
    stop() {},
    close: async () => {
      calls.session++;
      await overrides.closeSession?.();
    },
    report: () => ({ settled: true }),
  };
  const run = launch(
    resolve,
    async (_, text) => {
      calls.reports.push(JSON.parse(text));
      await overrides.writeReport?.();
    },
    {
      chromium: {
        launch: async (options) => {
          await overrides.launchBrowser?.(options, { process, browser });
          return browser;
        },
      },
    },
    pathToFileURL,
    overrides.createSession ?? (async () => session),
    () => {
      scope = createResourceScope();
      scope.attach(
        {},
        { label: "existing app", close: () => calls.attached++ },
      );
      return scope;
    },
    async (args) => {
      await overrides.createViewer?.(args);
      ready.resolve(args.session);
      return {
        url: "mock:viewer",
        close: async () => {
          calls.viewer++;
        },
      };
    },
    viewerAddress,
    process,
    {
      log: (text) => lines.push(text),
      error(text) {
        diagnostics.push(text);
        diagnostic.resolve();
      },
    },
    {
      createProject: async ({ resources }) =>
        overrides.project
          ? overrides.project({ resources, page, browser })
          : {
              url: "about:blank",
              enginePath: overrides.enginePath ?? enginePath,
              presentations: overrides.presentations,
              createAdapter:
                overrides.createAdapter ??
                (async () =>
                  overrides.adapter ?? { model: { id: "test", version: "1" } }),
            },
    },
    (callback, delay) => {
      const timer = setInterval(callback, delay);
      intervals.add(timer);
      return timer;
    },
    (timer) => {
      clearInterval(timer);
      intervals.delete(timer);
    },
    validateProjectReady,
    waitForProjectReady,
  );
  // Observe the rejection immediately; individual tests still assert its value.
  run.catch(() => {});
  return {
    process,
    calls,
    lines,
    diagnostics,
    diagnostic,
    ready,
    intervals,
    run,
    scope: () => scope,
    async dispose() {
      for (const timer of intervals) clearInterval(timer);
      await scope?.close().catch(() => {});
    },
  };
}

test("CLI forwards explicit container bind and published viewer origin", async () => {
  let viewerOptions;
  const h = harness({
    args: [
      "--host",
      "0.0.0.0",
      "--port",
      "43100",
      "--public-origin",
      "http://127.0.0.1:43210",
    ],
    createViewer: (options) => {
      viewerOptions = options;
    },
  });
  try {
    await assert.doesNotReject(() =>
      bounded(Promise.race([h.ready.promise, h.run])),
    );
    assert.equal(viewerOptions.host, "0.0.0.0");
    assert.equal(viewerOptions.port, 43100);
    assert.equal(viewerOptions.publicOrigin, "http://127.0.0.1:43210");
    h.process.emit("SIGTERM");
    await bounded(h.run);
    assert.equal(h.calls.attached, 0);
    assert.equal(h.calls.browser, 1);
    assert.equal(h.calls.viewer, 1);
  } finally {
    await h.dispose();
  }
});

test("CLI rejects invalid container addressing before project startup or resource acquisition", async () => {
  for (const args of [
    ["--host", "0.0.0.0"],
    ["--public-origin", "http://remote.example:43100"],
    ["--public-origin", "http://127.0.0.1:43100/path"],
    ["--public-origin", "http://user:private@127.0.0.1:43100"],
  ]) {
    let projectStarts = 0;
    let browserLaunches = 0;
    const h = harness({
      args,
      project() {
        projectStarts++;
        throw Error("A trusted startup action was reached");
      },
      launchBrowser() {
        browserLaunches++;
      },
    });
    try {
      let rejected;
      await bounded(
        h.run.catch((error) => {
          rejected = error;
        }),
      );
      assert.equal(
        projectStarts,
        0,
        "invalid viewer addressing must not invoke a project factory that may perform startup effects",
      );
      assert.equal(browserLaunches, 0);
      assert.equal(
        h.scope(),
        undefined,
        "invalid addressing must not acquire a resource scope",
      );
      assert.match(
        rejected?.message ?? "",
        /viewer public origin|public origin is required/,
      );
    } finally {
      await h.dispose();
    }
  }
});

test("CLI exports the stopped active run only after endRun, preserving saved effects", async (t) => {
  const entered = deferred(),
    release = deferred(),
    finalized = deferred();
  const facts = { text: "original", saved: false };
  let action,
    writes = 0,
    endCalls = 0,
    endFinished = false;
  const h = harness({
    env: {
      PLAYWRIGHT_MODULE: "./selected module.mjs",
      CHROMIUM: "/selected browser",
    },
    launchBrowser: (options) => {
      assert.equal(options.executablePath, "/selected browser");
      assert.equal(options.handleSIGINT, false);
      assert.equal(options.handleSIGTERM, false);
      assert.equal(options.handleSIGHUP, false);
    },
    createSession: createDriverSession,
    adapter: {
      model: { id: "test", version: "1" },
      observe: async () => ({ connected: true, session: "alpha", facts }),
      effectStatus: () => ({ status: facts.saved ? "saved" : "not_attempted" }),
      handlers: {
        edit: async (p, x) =>
          x.effect(() => {
            facts.text = p.text;
          }),
        save: async (_, x) => {
          await x.effect(() => {
            writes++;
            facts.saved = true;
          });
          entered.resolve();
          await release.promise;
          await x.boundary();
        },
      },
      endRun: async ({ command }) => {
        if (command === "save") {
          endCalls++;
          await finalized.promise;
          endFinished = true;
        }
      },
    },
    createViewer: async ({ session }) => {
      await session.execute(
        "edit",
        { text: "prior" },
        (await session.snapshot()).revision,
      );
      action = session.execute("save", {}, (await session.snapshot()).revision);
      await entered.promise;
    },
    writeReport: () =>
      assert.equal(endFinished, true, "Report must wait for endRun"),
  });
  t.after(() => h.dispose());
  await bounded(h.ready.promise);
  await tick();
  h.process.emit("SIGINT");
  release.resolve();
  await tick();
  finalized.resolve();
  await bounded(h.run);
  const result = await action;
  const report = h.calls.reports[0];
  assert.equal(
    report.lastResult.runId,
    result.runId,
    "Final report must contain the active run, not the previous one",
  );
  assert.equal(report.lastResult.command, "save");
  assert.equal(report.lastResult.execution, "stopped");
  assert.equal(report.lastResult.effect.status, "saved");
  assert.ok(report.completedRunIds.includes(result.runId));
  assert.equal(writes, 1);
  assert.equal(endCalls, 1);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.attached, 0);
  assert.equal(h.process.listenerCount("SIGINT"), 0);
  assert.equal(h.intervals.size, 0);
});

test("CLI keeps failed owned cleanup recoverable by a later signal", async (t) => {
  let attempts = 0;
  const h = harness({
    closeBrowser: () => {
      if (++attempts === 1) throw Error("temporary failure");
    },
  });
  t.after(() => h.dispose());
  await h.ready.promise;
  await tick();
  h.process.emit("SIGINT");
  await bounded(h.diagnostic.promise);
  await tick();
  assert.equal(h.scope().snapshot()[1].status, "cleanup_failed");
  assert.equal(h.calls.reports[0].resources?.[1]?.status, "cleanup_failed");
  assert.equal(
    h.process.listenerCount("SIGINT"),
    1,
    "Failed cleanup must retain a retry signal handler",
  );
  assert.equal(h.process.listenerCount("SIGTERM"), 1);
  assert.equal(
    h.intervals.size,
    1,
    "A failed cleanup with no remaining handles must keep the CLI alive",
  );
  assert.equal(h.process.emit("SIGTERM"), true);
  await bounded(h.run);
  assert.equal(attempts, 2);
  assert.equal(h.calls.session, 1);
  assert.equal(h.calls.viewer, 1);
  assert.equal(h.calls.attached, 0);
  assert.equal(h.process.exitCode, undefined);
  assert.equal(h.intervals.size, 0);
});

test("CLI retries failed session cleanup once per signal without replaying the run", async (t) => {
  const facts = { text: "original", saved: false };
  let writes = 0,
    endCalls = 0,
    closeCalls = 0;
  const h = harness({
    createSession: createDriverSession,
    adapter: {
      model: { id: "test", version: "1" },
      observe: async () => ({ connected: true, session: "alpha", facts }),
      effectStatus: () => ({ status: facts.saved ? "saved" : "not_attempted" }),
      handlers: {
        edit: async () => {},
        save: async (_, x) =>
          x.effect(() => {
            writes++;
            facts.saved = true;
          }),
      },
      endRun: async () => {
        endCalls++;
      },
      close: async () => {
        if (++closeCalls === 1)
          throw Error("temporary adapter cleanup failure");
      },
    },
    createViewer: async ({ session }) => {
      await session.execute("save", {}, (await session.snapshot()).revision);
    },
  });
  t.after(() => h.dispose());
  await h.ready.promise;
  await tick();
  h.process.emit("SIGINT");
  await bounded(h.diagnostic.promise);
  await tick();
  assert.equal(
    closeCalls,
    1,
    "One signal must not retry failed adapter cleanup implicitly",
  );
  assert.equal(h.calls.reports[0].lastResult.execution, "completed");
  assert.equal(h.calls.reports[0].lastResult.effect.status, "saved");
  assert.equal(h.calls.reports[0].resources?.[2]?.status, "cleanup_failed");
  h.process.emit("SIGTERM");
  await bounded(h.run);
  assert.equal(closeCalls, 2);
  assert.equal(writes, 1);
  assert.equal(endCalls, 1);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.viewer, 1);
  assert.equal(h.calls.attached, 0);
  assert.equal(h.calls.reports[1].resources?.[2]?.status, "closed");
  assert.equal(h.intervals.size, 0);
});

test("CLI report write failure still closes owned resources and exits with failure", async (t) => {
  const h = harness({
    writeReport: () => {
      throw Error("report disk unavailable");
    },
  });
  t.after(() => h.dispose());
  await h.ready.promise;
  await tick();
  h.process.emit("SIGTERM");
  await bounded(h.run);
  await tick();
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.session, 1);
  assert.equal(h.calls.viewer, 1);
  assert.equal(h.calls.attached, 0);
  assert.equal(h.process.exitCode, 1);
  assert.ok(
    h.diagnostics.some((text) => text.includes("report disk unavailable")),
  );
  assert.equal(h.process.listenerCount("SIGINT"), 0);
  assert.equal(h.intervals.size, 0);
});

test("CLI stop during startup owns and closes a browser acquired after the signal", async (t) => {
  const launching = deferred(),
    release = deferred();
  const h = harness({
    launchBrowser: async () => {
      launching.resolve();
      await release.promise;
    },
  });
  t.after(() => h.dispose());
  await launching.promise;
  h.process.emit("SIGINT");
  h.process.emit("SIGTERM");
  release.resolve();
  await h.run.catch(() => {});
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.session, 0);
  assert.equal(h.calls.viewer, 0);
  assert.equal(h.calls.attached, 0);
  assert.equal(h.calls.reports.length, 0);
  assert.equal(h.process.listenerCount("SIGINT"), 0);
  assert.equal(h.intervals.size, 0);
});

test("CLI repeated signals do not overlap cleanup or repeat successful cleanup", async (t) => {
  const entered = deferred(),
    release = deferred();
  const h = harness({
    closeBrowser: async () => {
      entered.resolve();
      await release.promise;
    },
  });
  t.after(() => h.dispose());
  await h.ready.promise;
  await tick();
  h.process.emit("SIGINT");
  await entered.promise;
  h.process.emit("SIGINT");
  h.process.emit("SIGTERM");
  await tick();
  assert.equal(h.calls.browser, 1);
  release.resolve();
  await bounded(h.run);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.session, 1);
  assert.equal(h.calls.viewer, 1);
  assert.equal(h.calls.reports.length, 1);
  assert.equal(h.intervals.size, 0);
});

test("CLI stop while the adapter starts does not subsequently launch an engine", async (t) => {
  const entered = deferred(),
    release = deferred();
  let created = 0,
    adapterClosed = 0;
  const h = harness({
    createAdapter: async () => {
      entered.resolve();
      await release.promise;
      return {
        model: { id: "test", version: "1" },
        close: async () => {
          adapterClosed++;
        },
      };
    },
    createSession: async () => {
      created++;
      return { stop() {}, close: async () => {}, report: () => ({}) };
    },
  });
  t.after(() => h.dispose());
  await entered.promise;
  h.process.emit("SIGINT");
  release.resolve();
  await bounded(h.run);
  assert.equal(
    created,
    0,
    "An interrupted startup must not acquire the next resource",
  );
  assert.equal(h.calls.browser, 1);
  assert.equal(
    adapterClosed,
    1,
    "The newly returned adapter must still be cleaned up",
  );
  assert.equal(h.calls.viewer, 0);
  assert.equal(h.calls.attached, 0);
});

test("CLI startup failure keeps cleanup retry available and preserves the failing exit code", async (t) => {
  let attempts = 0;
  const h = harness({
    createViewer: () => {
      throw Error("viewer startup failed");
    },
    closeBrowser: () => {
      if (++attempts === 1) throw Error("temporary browser cleanup failure");
    },
  });
  t.after(() => h.dispose());
  await bounded(h.diagnostic.promise);
  await tick();
  assert.equal(h.process.exitCode, 1);
  assert.ok(
    h.diagnostics.some((text) => text.includes("viewer startup failed")),
  );
  assert.ok(h.diagnostics.some((text) => text.includes("retained for retry")));
  assert.equal(h.process.listenerCount("SIGINT"), 1);
  h.process.emit("SIGINT");
  await bounded(h.run);
  assert.equal(attempts, 2);
  assert.equal(h.calls.session, 1);
  assert.equal(h.calls.attached, 0);
  assert.equal(h.process.exitCode, 1);
  assert.equal(h.intervals.size, 0);
});

test("CLI seals an existing session immediately while viewer startup is pending", async (t) => {
  const entered = deferred(),
    release = deferred();
  const h = harness({
    createViewer: async () => {
      entered.resolve();
      await release.promise;
    },
  });
  t.after(async () => {
    release.resolve();
    await h.dispose();
  });
  await entered.promise;
  h.process.emit("SIGINT");
  await tick();
  assert.equal(
    h.calls.session,
    1,
    "Pending viewer startup must not leave session commands accepting effects",
  );
  release.resolve();
  await bounded(h.run);
  assert.equal(h.calls.session, 1);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.viewer, 1);
  assert.equal(h.calls.attached, 0);
  assert.equal(h.intervals.size, 0);
});

for (const failure of ["missing engine", "descriptor mismatch"])
  test(`CLI retains adapter cleanup when session creation fails: ${failure}`, async (t) => {
    let adapterCloses = 0;
    const h = harness({
      enginePath:
        failure === "missing engine" ? "/missing-cli-test/engine" : enginePath,
      createSession: createDriverSession,
      adapter: {
        model: {
          id: failure === "descriptor mismatch" ? "mismatch" : "test",
          version: "1",
        },
        observe: async () => ({ connected: true, session: "alpha", facts: {} }),
        handlers: { edit: async () => {}, save: async () => {} },
        close: async () => {
          if (++adapterCloses === 1)
            throw Error("temporary startup adapter cleanup failure");
        },
      },
    });
    t.after(() => h.dispose());
    await bounded(h.diagnostic.promise);
    await tick();
    assert.equal(
      adapterCloses,
      1,
      "Failed session creation must retain and close its adapter",
    );
    assert.equal(h.scope().snapshot().at(-1).status, "cleanup_failed");
    assert.equal(h.calls.browser, 1);
    assert.equal(h.calls.viewer, 0);
    assert.equal(h.calls.reports.length, 0);
    assert.equal(h.process.listenerCount("SIGTERM"), 1);
    h.process.emit("SIGTERM");
    await bounded(h.run);
    assert.equal(adapterCloses, 2);
    assert.equal(h.calls.browser, 1);
    assert.equal(h.calls.attached, 0);
    assert.equal(h.process.exitCode, 1);
    assert.equal(h.intervals.size, 0);
  });

// A closed terminal window sends SIGHUP: it must stop Daedlo as Ctrl+C does.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  test(`CLI retains ${signal} ownership while finalization is pending`, async (t) => {
    const entered = deferred(),
      release = deferred();
    let browserClosedByLibrarySignal = false;
    const h = harness({
      launchBrowser: (options, { process, browser }) => {
        // Playwright defaults these options to true and installs competing
        // handlers that close its browser immediately. SIGINT also exits the
        // host process after browser closure; model the premature browser close
        // here without terminating the test runner.
        if (options[`handle${signal}`] !== false)
          process.on(signal, () => {
            browserClosedByLibrarySignal = true;
            void browser.close();
          });
      },
      closeSession: async () => {
        entered.resolve();
        await release.promise;
      },
    });
    t.after(async () => {
      release.resolve();
      await h.dispose();
    });
    await h.ready.promise;
    await tick();
    h.process.emit(signal);
    await bounded(entered.promise);
    assert.equal(
      browserClosedByLibrarySignal,
      false,
      "Playwright must not bypass CLI finalization on its documented shutdown signals",
    );
    assert.equal(
      h.calls.browser,
      0,
      "Browser must stay available until session finalization settles",
    );
    assert.equal(h.calls.reports.length, 0);
    release.resolve();
    await bounded(h.run);
    assert.equal(h.calls.browser, 1);
    assert.equal(h.calls.session, 1);
    assert.equal(h.calls.reports.length, 1);
    assert.equal(h.calls.attached, 0);
    assert.equal(h.intervals.size, 0);
  });

test("CLI passes customer presentation metadata into its session without auto-start", async (t) => {
  const presentations = [
    {
      id: "show",
      title: "Show",
      command: "save",
      stages: [{ title: "Saved", holdMs: 15000 }],
    },
  ];
  let received;
  const h = harness({
    presentations,
    createSession: async (options) => {
      received = options.presentations;
      return { stop() {}, close: async () => {}, report: () => ({}) };
    },
  });
  t.after(() => h.dispose());
  await h.ready.promise;
  await tick();
  h.process.emit("SIGTERM");
  await bounded(h.run);
  assert.deepEqual(received, presentations);
});

function customSession(overrides = {}) {
  const snapshot = async () => ({ descriptor: { id: "test", version: "1" } });
  return {
    snapshot,
    observe: snapshot,
    execute: async () => ({}),
    runRecipe: async () => ({}),
    command: async () => ({}),
    startPresentation: async () => ({}),
    advancePresentation: () => ({ ok: true }),
    pause: () => ({ ok: true }),
    resume: () => ({ ok: true }),
    stop() {},
    setSpeed: () => ({ ok: true }),
    close: async () => {},
    report: () => ({
      identity: { model: { id: "custom", version: "1" } },
      facade: true,
    }),
    ...overrides,
  };
}

test("CLI custom factory supplies the exact facade to viewer, shutdown and final report", async (t) => {
  let closes = 0,
    stops = 0,
    commands = 0,
    defaults = 0,
    supplied;
  const facade = customSession({
    close: async () => closes++,
    stop: () => stops++,
    command: async () => {
      commands++;
      return { ok: true };
    },
  });
  const h = harness({
    project: () => ({
      url: "about:blank",
      createSession: async (options) => {
        supplied = options;
        return facade;
      },
    }),
    createSession: async () => {
      defaults++;
      throw Error("default path must not run");
    },
    createViewer: async ({ session }) => {
      assert.equal(session, facade);
      await session.command({ id: "fixture" });
    },
  });
  t.after(() => h.dispose());
  await bounded(h.ready.promise);
  assert.ok(supplied.page && supplied.context && supplied.resources);
  assert.equal(defaults, 0);
  h.process.emit("SIGTERM");
  await bounded(h.run);
  assert.equal(closes, 1);
  assert.ok(stops >= 1);
  assert.equal(commands, 1);
  assert.equal(h.calls.reports[0].facade, true);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.attached, 0);
});

test("CLI owns a custom session returned after startup interruption before validating or viewing it", async (t) => {
  const entered = deferred(),
    release = deferred();
  let closes = 0;
  const h = harness({
    project: () => ({
      url: "about:blank",
      createSession: async () => {
        entered.resolve();
        await release.promise;
        return customSession({ close: async () => closes++ });
      },
    }),
  });
  t.after(async () => {
    release.resolve();
    await h.dispose();
  });
  await bounded(entered.promise);
  h.process.emit("SIGINT");
  release.resolve();
  await bounded(h.run);
  assert.equal(closes, 1);
  assert.equal(h.calls.viewer, 0);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.attached, 0);
});

test("CLI cleans resources registered by a failing custom factory", async (t) => {
  let partial = 0;
  const h = harness({
    project: () => ({
      url: "about:blank",
      createSession: async ({ resources }) => {
        resources.own(
          {},
          { label: "partially started custom fixture", close: () => partial++ },
        );
        throw Error("custom initialization failed");
      },
    }),
  });
  t.after(() => h.dispose());
  await bounded(h.run);
  assert.equal(h.process.exitCode, 1);
  assert.equal(partial, 1);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.viewer, 0);
  assert.equal(h.calls.attached, 0);
  assert.ok(
    h.diagnostics.some((s) => s.includes("custom initialization failed")),
  );
});

for (const invalid of [
  "missing command",
  "missing stop",
  "missing report",
  "missing close",
  "null",
  "ambiguous",
])
  test(`CLI rejects invalid custom project/session: ${invalid}`, async (t) => {
    let closes = 0,
      factories = 0;
    const h = harness({
      project: () => ({
        url: "about:blank",
        ...(invalid === "ambiguous"
          ? { enginePath, createAdapter: async () => ({}) }
          : {}),
        createSession: async () => {
          factories++;
          if (invalid === "null") return null;
          const session = customSession({ close: async () => closes++ });
          delete session[invalid.slice("missing ".length)];
          return session;
        },
      }),
    });
    t.after(() => h.dispose());
    await bounded(h.run);
    assert.equal(h.process.exitCode, 1);
    assert.equal(h.calls.viewer, 0);
    assert.equal(h.calls.attached, 0);
    assert.equal(factories, invalid === "ambiguous" ? 0 : 1);
    assert.equal(
      closes,
      invalid.startsWith("missing ") && invalid !== "missing close" ? 1 : 0,
      "A returned closable invalid session remains owned",
    );
  });

test("CLI retries custom facade cleanup without repeating commands or closing attached resources", async (t) => {
  let closes = 0,
    commands = 0;
  const facade = customSession({
    close: async () => {
      if (++closes === 1) throw Error("retry custom close");
    },
    command: async () => {
      commands++;
    },
  });
  const h = harness({
    project: () => ({ url: "about:blank", createSession: async () => facade }),
    createViewer: async ({ session }) => session.command({ id: "once" }),
  });
  t.after(() => h.dispose());
  await bounded(h.ready.promise);
  h.process.emit("SIGINT");
  await bounded(h.diagnostic.promise);
  await tick();
  assert.equal(closes, 1);
  assert.equal(commands, 1);
  assert.equal(h.calls.reports[0].facade, true);
  assert.ok(
    h.calls.reports[0].resources.some(
      (r) => r.label === "driver session" && r.status === "cleanup_failed",
    ),
  );
  h.process.emit("SIGTERM");
  await bounded(h.run);
  assert.equal(closes, 2);
  assert.equal(commands, 1);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.attached, 0);
  assert.ok(
    h.calls.reports[1].resources.some(
      (r) => r.label === "driver session" && r.status === "closed",
    ),
  );
});

test("CLI custom facade settles an active write before final report and browser closure", async (t) => {
  const entered = deferred(),
    release = deferred();
  let writes = 0,
    endCalls = 0,
    running;
  const facts = { text: "retained", saved: false };
  const h = harness({
    project: () => ({
      url: "about:blank",
      createSession: async ({ page, context }) => {
        const inner = await createDriverSession({
          page,
          context,
          enginePath,
          adapter: {
            model: { id: "test", version: "1" },
            observe: async () => ({ connected: true, session: "alpha", facts }),
            effectStatus: () => ({
              status: facts.saved ? "saved" : "not_attempted",
            }),
            handlers: {
              edit: async () => {},
              save: async (_, x) => {
                await x.effect(() => {
                  facts.saved = true;
                  writes++;
                });
                entered.resolve();
                await release.promise;
              },
            },
            endRun: async () => {
              endCalls++;
            },
          },
        });
        return {
          ...inner,
          report: () => ({ ...inner.report(), customFacade: true }),
        };
      },
    }),
    createViewer: async ({ session }) => {
      running = session.execute(
        "save",
        {},
        (await session.snapshot()).revision,
      );
    },
  });
  t.after(async () => {
    release.resolve();
    await h.dispose();
  });
  await bounded(entered.promise);
  h.process.emit("SIGTERM");
  await tick();
  assert.equal(h.calls.browser, 0);
  assert.equal(h.calls.reports.length, 0);
  release.resolve();
  await bounded(h.run);
  await running;
  assert.equal(writes, 1);
  assert.equal(endCalls, 1);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.attached, 0);
  assert.equal(h.calls.reports[0].customFacade, true);
  assert.equal(h.calls.reports[0].lastResult.execution, "stopped");
  assert.equal(h.calls.reports[0].lastResult.effect.status, "saved");
});

test("CLI immediately cancels paused factory startup before its next command and owns the partial facade once", async (t) => {
  const entered = deferred(),
    release = deferred();
  const facts = { text: "retained", saved: false };
  let facade,
    factorySignal,
    firstResult,
    firstCommands = 0,
    nextCommands = 0,
    effects = 0,
    closes = 0;
  const h = harness({
    env: {
      PLAYWRIGHT_MODULE: "./selected module.mjs",
      CHROMIUM: "/selected browser",
    },
    launchBrowser: (options) => {
      assert.equal(options.executablePath, "/selected browser");
      assert.equal(options.handleSIGINT, false);
      assert.equal(options.handleSIGTERM, false);
      assert.equal(options.handleSIGHUP, false);
    },
    project: () => ({
      url: "about:blank",
      createSession: async ({
        page,
        context,
        signal,
        ownSession,
        resources,
      }) => {
        factorySignal = signal;
        const inner = await createDriverSession({
          page,
          context,
          enginePath,
          adapter: {
            model: { id: "test", version: "1" },
            observe: async () => ({ connected: true, session: "alpha", facts }),
            handlers: {
              edit: async (_, x) => {
                entered.resolve();
                await release.promise;
                await x.effect(() => effects++);
              },
              save: async () => nextCommands++,
            },
          },
        });
        facade = {
          ...inner,
          close: async () => {
            closes++;
            await inner.close();
          },
        };
        // Keep the pre-feature run observable: only the new cancellation/ownership
        // behavior is asserted, while fallback cleanup prevents a leaked engine.
        if (ownSession) ownSession(facade);
        else
          resources.own(facade, {
            label: "fallback partial",
            close: (value) => value.close(),
          });
        const abort = () => facade.stop();
        signal?.addEventListener("abort", abort, { once: true });
        try {
          signal?.throwIfAborted();
          firstCommands++;
          firstResult = await facade.execute(
            "edit",
            { text: "first" },
            (await facade.snapshot()).revision,
          );
          signal?.throwIfAborted();
          nextCommands++;
          await facade.execute("save", {}, (await facade.snapshot()).revision);
          return facade;
        } finally {
          signal?.removeEventListener("abort", abort);
        }
      },
    }),
  });
  t.after(async () => {
    facade?.stop();
    release.resolve();
    await h.dispose();
  });
  await bounded(entered.promise);
  facade.pause();
  release.resolve();
  await tick();
  h.process.emit("SIGINT");
  assert.equal(
    factorySignal?.aborted,
    true,
    "Shutdown must synchronously abort pending startup",
  );
  await bounded(h.run);
  assert.equal(firstCommands, 1);
  assert.equal(firstResult.error_code, "stopped");
  assert.equal(nextCommands, 0);
  assert.equal(effects, 0);
  assert.equal(closes, 1);
  assert.equal(h.calls.viewer, 0);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.attached, 0);
});

test("CLI transfers early custom session ownership without a second close", async (t) => {
  let closes = 0;
  const facade = customSession({ close: async () => closes++ });
  const h = harness({
    project: () => ({
      url: "about:blank",
      createSession: async ({ ownSession, resources }) => {
        if (ownSession) ownSession(facade);
        else
          resources.own(facade, {
            label: "fallback partial",
            close: (value) => value.close(),
          });
        return facade;
      },
    }),
  });
  t.after(() => h.dispose());
  await bounded(h.ready.promise);
  h.process.emit("SIGTERM");
  await bounded(h.run);
  assert.equal(closes, 1, "An early owned and returned facade must close once");
  assert.equal(
    h
      .scope()
      .snapshot()
      .filter((r) => r.label === "driver session").length,
    1,
  );
});

// A single-page app draws after the browser's load event. The project's ready
// check runs after navigation and before any session or observation (#100).
test("CLI waits for the project's ready check before creating its session", async (t) => {
  const drawn = deferred();
  let readyOptions,
    sessionsBeforeReady = 0,
    sessions = 0;
  const h = harness({
    project: ({ page }) => ({
      url: "about:blank",
      ready: async (options) => {
        readyOptions = options;
        sessionsBeforeReady = sessions;
        await drawn.promise;
      },
      createSession: async () => {
        sessions++;
        return customSession();
      },
    }),
  });
  t.after(() => h.dispose());
  await tick();
  await tick();
  assert.equal(sessions, 0, "No session before the app has drawn");
  assert.equal(h.calls.viewer, 0);
  drawn.resolve();
  await bounded(h.ready.promise);
  assert.equal(sessionsBeforeReady, 0);
  assert.equal(sessions, 1);
  assert.ok(readyOptions.page && readyOptions.context);
  assert.equal(readyOptions.signal.aborted, false);
  h.process.emit("SIGTERM");
  await bounded(h.run);
});

test("CLI ready timeout ends startup and says what the page showed", async (t) => {
  let sessions = 0,
    readySignal;
  const h = harness({
    project: ({ page }) => {
      Object.assign(page, {
        url: () => "https://app.example/start?token=private#x",
        evaluate: async () => ({ text: "Loading your journal…" }),
      });
      return {
        url: "https://app.example/start",
        readyTimeoutMs: 100,
        ready: ({ signal }) => {
          readySignal = signal;
          return new Promise(() => {});
        },
        createSession: async () => {
          sessions++;
          return customSession();
        },
      };
    },
  });
  t.after(() => h.dispose());
  await bounded(h.run);
  assert.equal(sessions, 0);
  assert.equal(h.process.exitCode, 1);
  assert.equal(readySignal.aborted, true, "The abandoned check is aborted");
  const message = h.diagnostics.join("\n");
  assert.match(message, /ready check did not finish within 0\.1 s/);
  assert.match(message, /The page showed: "Loading your journal…"/);
  assert.match(message, /at https:\/\/app\.example\/start:/);
  assert.doesNotMatch(message, /token|private/, "No query string or hash");
  assert.equal(h.calls.browser, 1, "The owned browser still closes");
});

test("CLI ready failure ends startup with its first line", async (t) => {
  const h = harness({
    project: ({ page }) => {
      page.evaluate = async () => ({ text: "" });
      return {
        url: "about:blank",
        ready: async () => {
          throw Error("Timeout waiting for heading\nCall log: private detail");
        },
        createSession: async () => customSession(),
      };
    },
  });
  t.after(() => h.dispose());
  await bounded(h.run);
  const message = h.diagnostics.join("\n");
  assert.match(message, /ready check failed: Timeout waiting for heading\./);
  assert.match(message, /The page showed no text\./);
  assert.doesNotMatch(message, /Call log/);
  assert.equal(h.process.exitCode, 1);
});

test("CLI stop during the ready check closes the browser without a session", async (t) => {
  const entered = deferred();
  let sessions = 0,
    readySignal;
  const h = harness({
    project: () => ({
      url: "about:blank",
      ready: ({ signal }) => {
        readySignal = signal;
        entered.resolve();
        return new Promise(() => {});
      },
      createSession: async () => {
        sessions++;
        return customSession();
      },
    }),
  });
  t.after(() => h.dispose());
  await bounded(entered.promise);
  h.process.emit("SIGINT");
  await bounded(h.run);
  assert.equal(sessions, 0);
  assert.equal(readySignal.aborted, true);
  assert.equal(h.calls.browser, 1);
  assert.equal(h.calls.viewer, 0);
  assert.notEqual(h.process.exitCode, 1, "Ctrl+C is not a startup failure");
});

test("CLI rejects invalid ready settings before opening a browser", async (t) => {
  for (const [settings, pattern] of [
    [{ ready: "h1" }, /ready must be a function/],
    [{ readyTimeoutMs: 1000 }, /readyTimeoutMs needs a ready function/],
    [{ ready: async () => {}, readyTimeoutMs: 0 }, /from 1 to 120000/],
    [{ ready: async () => {}, readyTimeoutMs: 120001 }, /from 1 to 120000/],
    [{ pageEvidence: "yes" }, /pageEvidence must be true or false/],
  ]) {
    let launches = 0;
    const h = harness({
      launchBrowser() {
        launches++;
      },
      project: () => ({
        url: "about:blank",
        enginePath,
        createAdapter: async () => ({ model: { id: "test", version: "1" } }),
        ...settings,
      }),
    });
    try {
      await bounded(h.run);
      assert.equal(launches, 0, JSON.stringify(settings));
      assert.match(h.diagnostics.join("\n"), pattern);
      assert.equal(h.process.exitCode, 1);
    } finally {
      await h.dispose();
    }
  }
});

test("CLI turns on page evidence for adapter projects unless they opt out", async (t) => {
  for (const [setting, expected] of [
    [undefined, true],
    [false, false],
  ]) {
    let received;
    const h = harness({
      project: () => ({
        url: "about:blank",
        enginePath,
        createAdapter: async () => ({ model: { id: "test", version: "1" } }),
        ...(setting === undefined ? {} : { pageEvidence: setting }),
      }),
      createSession: async (options) => {
        received = options.pageEvidence;
        return { stop() {}, close: async () => {}, report: () => ({}) };
      },
    });
    try {
      await bounded(h.ready.promise);
      assert.equal(received, expected);
      h.process.emit("SIGTERM");
      await bounded(h.run);
    } finally {
      await h.dispose();
    }
  }
});

// Scripted checks run inside createSession. With --exit-after-startup the CLI
// shuts down once they return, keeps the project's exit code and opens no
// viewer (#106). --report keeps every run, not only the latest 16 (#103).
test("CLI exits after startup and its report keeps every completed run", async (t) => {
  let driver;
  const h = harness({
    args: ["--exit-after-startup"],
    project: ({ page }) => ({
      url: "about:blank",
      createSession: async ({ ownSession }) => {
        driver = ownSession(
          await createDriverSession({
            page: { isClosed: () => false },
            enginePath,
            adapter: {
              model: { id: "test", version: "1" },
              observe: async () => ({
                connected: true,
                session: "alpha",
                facts: { text: "draft", saved: false },
              }),
              handlers: {
                edit: async (_, x) => x.effect(() => {}),
                save: async (_, x) => x.effect(() => {}),
              },
            },
          }),
        );
        for (let i = 0; i < 18; i++)
          await driver.execute(
            "edit",
            { text: `check ${i}` },
            (await driver.snapshot()).revision,
          );
        h.process.exitCode = 3;
        return driver;
      },
    }),
  });
  t.after(() => h.dispose());
  await bounded(h.run);
  assert.equal(h.calls.viewer, 0, "No viewer for scripted checks");
  assert.equal(h.calls.browser, 1);
  assert.equal(h.process.exitCode, 3, "The project's exit code stays");
  assert.equal(h.calls.reports.length, 1);
  const report = h.calls.reports[0];
  assert.equal(report.completedRunIds.length, 16);
  assert.equal(report.completedRunsEvicted, 2);
  assert.equal(report.runs.length, 18, "The file keeps all 18 runs");
  assert.equal(report.runsOmitted, 0);
  assert.deepEqual(
    report.runs.map((run) => run.lastResult.passed),
    Array(18).fill(true),
  );
  assert.equal(new Set(report.runs.map((run) => run.runId)).size, 18);
});

// --run runs a model's flows without a viewer, prints one verdict for each and
// ends with an exit code, so that no project needs a script of its own for it.
async function runFlow(
  t,
  { config = {}, args = ["--run", "sample"], ...more },
) {
  const folder = await mkdtemp(join(tmpdir(), "daedlo-cli-run-"));
  const engine = join(folder, "engine.mjs");
  await writeFile(engine, await readFile(enginePath, "utf8"), { mode: 0o755 });
  await writeFile(join(folder, "fixture-config.json"), JSON.stringify(config));
  const h = harness({
    args,
    enginePath: engine,
    createSession: createDriverSession,
    adapter: {
      model: { id: "test", version: "1" },
      observe: async () => ({
        connected: true,
        session: "alpha",
        facts: { text: "draft", saved: false },
      }),
      handlers: {
        edit: async (_, x) => x.effect(() => {}),
        save: async (_, x) => x.effect(() => {}),
      },
    },
    ...more,
  });
  t.after(async () => {
    await h.dispose();
    await rm(folder, { recursive: true, force: true });
  });
  return h;
}
const accepted = { save: { kind: "success", label: "One note saved" } };
const refused = { save: { kind: "validation", label: "Write a note first" } };

for (const { name, config, args, code, lines } of [
  {
    name: "passes a flow that succeeds",
    config: { verifyOutcomes: accepted },
    lines: [
      "PASS sample: One note saved (outcome success, expected success, effect uncertain)",
    ],
  },
  {
    name: "passes a refusal that the flow expects",
    config: { expects: "validation", verifyOutcomes: refused },
    lines: [
      "PASS sample: Write a note first (outcome validation, expected validation, effect uncertain)",
    ],
  },
  {
    name: "fails a flow that should have been refused",
    config: { expects: "validation", verifyOutcomes: accepted },
    code: 1,
    lines: [
      "FAIL sample: One note saved (outcome success, expected validation, effect uncertain)",
    ],
  },
  {
    name: "names the step of a refusal that comes too early",
    config: { expects: "validation", verifyOutcomes: { edit: refused.save } },
    code: 1,
    lines: [
      "FAIL sample: Write a note first (outcome validation at step 1 of 2, expected validation, effect uncertain)",
    ],
  },
  {
    name: "runs several flows in order",
    config: { verifyOutcomes: accepted },
    args: ["--run", "sample", "--run", "sample"],
    lines: Array(2).fill(
      "PASS sample: One note saved (outcome success, expected success, effect uncertain)",
    ),
  },
  {
    name: "stops at the first flow that does not pass",
    config: { verifyOutcomes: refused },
    args: ["--run", "sample", "--run", "sample"],
    code: 1,
    lines: [
      "FAIL sample: Write a note first (outcome validation, expected success, effect uncertain)",
    ],
  },
])
  test(`CLI --run ${name}`, async (t) => {
    const h = await runFlow(t, { config, args });
    await bounded(h.run);
    assert.deepEqual(h.lines, lines);
    assert.equal(h.process.exitCode, code);
    assert.equal(h.calls.viewer, 0, "No viewer starts");
    assert.equal(h.calls.browser, 1);
    assert.deepEqual(
      h.calls.reports[0].runs.map((run) => run.lastResult.passed),
      lines.map((line) => line.startsWith("PASS")),
      "The report keeps every run",
    );
  });

test("CLI --run names the model's flows when it does not know the one asked for", async (t) => {
  const h = await runFlow(t, { args: ["--run", "sample", "--run", "missing"] });
  await bounded(h.run);
  assert.equal(h.process.exitCode, 1);
  assert.deepEqual(h.lines, []);
  assert.deepEqual(h.diagnostics, [
    "This model has no flow missing. Its flows: sample.",
  ]);
  assert.deepEqual(h.calls.reports[0].runs, [], "Nothing ran");
});

test("CLI --run says why it could not run a flow", async (t) => {
  let observations = 0;
  const h = await runFlow(t, {
    adapter: {
      model: { id: "test", version: "1" },
      observe: async () => {
        if (++observations > 1) throw Error("private detail");
        return { connected: true, session: "alpha", facts: { text: "" } };
      },
      handlers: { edit: async () => {}, save: async () => {} },
    },
  });
  await bounded(h.run);
  assert.equal(h.process.exitCode, 1);
  assert.equal(h.lines.length, 1);
  assert.match(h.lines[0], /^FAIL sample: .+ \(rejected, expected success, /);
  assert.doesNotMatch(h.lines[0], /private detail|undefined/);
});

test("CLI --run stopped before or during its flow never exits as passed", async (t) => {
  const starting = deferred(),
    started = deferred();
  const before = await runFlow(t, {
    createAdapter: async () => {
      starting.resolve();
      await started.promise;
      return { model: { id: "test", version: "1" } };
    },
  });
  await bounded(starting.promise);
  before.process.emit("SIGINT");
  started.resolve();
  await bounded(before.run);
  assert.deepEqual(before.lines, []);
  assert.equal(before.process.exitCode, 1);

  const entered = deferred();
  let over = false;
  t.after(() => {
    over = true;
  });
  const during = await runFlow(t, {
    config: { verifyOutcomes: accepted },
    adapter: {
      model: { id: "test", version: "1" },
      observe: async () => ({
        connected: true,
        session: "alpha",
        facts: { text: "draft", saved: false },
      }),
      handlers: {
        edit: async (_, x) => {
          entered.resolve();
          while (!over) {
            await x.boundary();
            await tick();
          }
        },
        save: async () => {},
      },
    },
  });
  await bounded(entered.promise);
  during.process.emit("SIGHUP");
  await bounded(during.run);
  assert.match(
    during.lines[0],
    /^FAIL sample: .+ \(stopped, expected success, /,
  );
  assert.equal(during.process.exitCode, 1);
  assert.equal(
    during.calls.reports[0].lastResult.execution,
    "stopped",
    "The report is written after the window closed",
  );
  assert.equal(during.process.listenerCount("SIGHUP"), 0);
});

test("CLI report says how many runs a session without listeners evicted", async (t) => {
  const reports = new Map(
    ["r1", "r2"].map((runId, index) => [
      runId,
      { runId, lastResult: { finishedAt: `2026-12-14T10:0${index}:00Z` } },
    ]),
  );
  const h = harness({
    args: ["--exit-after-startup"],
    project: () => ({
      url: "about:blank",
      createSession: async () =>
        customSession({
          report: (options) =>
            options?.runId
              ? (reports.get(options.runId) ?? null)
              : {
                  identity: { model: { id: "custom", version: "1" } },
                  completedRunIds: ["r2", "r1"],
                  completedRunsEvicted: 5,
                },
        }),
    }),
  });
  t.after(() => h.dispose());
  await bounded(h.run);
  const report = h.calls.reports[0];
  assert.deepEqual(
    report.runs.map((run) => run.runId),
    ["r1", "r2"],
  );
  assert.equal(report.runsOmitted, 5);
});

// A project may run checks before it hands its session to the CLI. The file
// keeps the runs the session still holds then and counts those it dropped, once,
// also when the project returns a wrapper around the session it handed over.
for (const { name, ownedAt, returned, omitted } of [
  {
    name: "a session owned after 18 of 20 runs",
    ownedAt: 18,
    returned: (driver) => driver,
    omitted: 2,
  },
  {
    name: "a wrapper around a session owned at once",
    ownedAt: 0,
    returned: (driver) => ({ ...driver }),
    omitted: 0,
  },
  {
    name: "a wrapper around a session owned after 18 of 20 runs",
    ownedAt: 18,
    returned: (driver) => ({ ...driver }),
    omitted: 2,
  },
])
  test(`CLI report counts the runs dropped before ownership once: ${name}`, async (t) => {
    const h = harness({
      args: ["--exit-after-startup"],
      project: () => ({
        url: "about:blank",
        createSession: async ({ ownSession }) => {
          const driver = await createDriverSession({
            page: { isClosed: () => false },
            enginePath,
            adapter: {
              model: { id: "test", version: "1" },
              observe: async () => ({
                connected: true,
                session: "alpha",
                facts: { text: "draft", saved: false },
              }),
              handlers: {
                edit: async (_, x) => x.effect(() => {}),
                save: async (_, x) => x.effect(() => {}),
              },
            },
          });
          for (let i = 0; i < 20; i++) {
            if (i === ownedAt) ownSession(driver);
            await driver.execute(
              "edit",
              { text: `check ${i}` },
              (await driver.snapshot()).revision,
            );
          }
          return returned(driver);
        },
      }),
    });
    t.after(() => h.dispose());
    await bounded(h.run);
    const report = h.calls.reports[0];
    assert.equal(report.completedRunsEvicted, 4);
    assert.equal(report.runsOmitted, omitted);
    assert.equal(
      new Set(report.runs.map((run) => run.runId)).size,
      20 - omitted,
    );
    assert.equal(report.runs.length, 20 - omitted);
  });

// A file keeps 1,000 runs. The runs of a session that is handed over later push
// older ones out, and those are missing as well as the runs it dropped itself.
test("CLI report counts the runs that a later session pushes out", async (t) => {
  const standIn = (name, count, finishesOwned) => {
    const reports = Array.from({ length: count }, (_, index) => ({
      runId: `${name}-${index}`,
      lastResult: { finishedAt: `${name}-${String(index).padStart(4, "0")}` },
    }));
    return customSession({
      onRunCompleted: (listener) => {
        if (finishesOwned) reports.forEach(listener);
      },
      report: (options) =>
        options?.runId
          ? reports.find(({ runId }) => runId === options.runId)
          : {
              identity: { model: { id: "custom", version: "1" } },
              completedRunIds: reports.slice(-16).map(({ runId }) => runId),
              completedRunsEvicted: Math.max(0, count - 16),
            },
    });
  };
  const h = harness({
    args: ["--exit-after-startup"],
    project: () => ({
      url: "about:blank",
      createSession: async ({ ownSession }) => {
        ownSession(standIn("first", 1000, true));
        return standIn("second", 20, false);
      },
    }),
  });
  t.after(() => h.dispose());
  await bounded(h.run);
  const report = h.calls.reports[0];
  assert.equal(report.runs.length, 1000);
  assert.equal(report.runsOmitted, 20, "16 pushed out and 4 dropped");
});
