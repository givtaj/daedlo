#!/usr/bin/env node
// Browser Driver adaptation of the Roots driver: generalized model, execution and viewer interfaces; later lifecycle and reporting changes. See THIRD_PARTY_NOTICES.md and licenses/Apache-2.0.txt at the package root.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { writeFile } from "node:fs/promises";
import {
  attachOpenChrome,
  chromeEndpointFromAddress,
  matchesChromeOrigin,
} from "./open-chrome.mjs";
import { installedCommand } from "./identity.mjs";
import { validateProjectReady, waitForProjectReady } from "./project-ready.mjs";
import { viewerAddress } from "./viewer/address.mjs";
import {
  createDriverSession,
  createResourceScope,
  createViewer,
} from "./index.mjs";

// This source ships in more than one package. Help names the command that the
// surrounding package installs, such as the standalone recorder's.
function usage() {
  const command = installedCommand();
  const indent = " ".repeat(command.length + 1);
  return `${command} --project PATH [--port NUMBER] [--headed] [--use-my-open-chrome] [--report PATH]
${indent}[--run FLOW]... [--exit-after-startup]
${indent}[--chrome-tab NAME] [--chrome-address 127.0.0.1:PORT]
${indent}[--host 127.0.0.1|0.0.0.0 --public-origin http://127.0.0.1:PUBLISHED_PORT]

Start a trusted project's local Daedlo integration.
The project module exports createProject({resources}) and returns:
  {url, enginePath, createAdapter({page,context}), identity?, presentations?, pageEvidence?}
or {url, createSession({page,context,resources,signal,ownSession})} returning a complete session.
Either may add ready({page,context,signal}) and readyTimeoutMs (default 15000):
the CLI waits for ready after opening the page, before the first observation.
Use it for single-page apps that draw after the browser's load event.
The two creation routes are mutually exclusive. By default the CLI starts its own browser.
--report               When the CLI stops, write the session report and every completed run's report.
--run                  Run this flow of the model without a viewer, print PASS or FAIL, and exit.
                       The exit code is 0 only when the flow passed. Repeat --run to run more
                       flows in that order; the first one that does not pass is the last to run.
--exit-after-startup   Close and exit once startup finishes, without a viewer. For scripted checks
                       that run in createSession; set process.exitCode there to report a failure.
--use-my-open-chrome   Use my open Chrome (desktop Chrome 144+). Enable remote debugging
                       at chrome://inspect/#remote-debugging and allow the connection in Chrome.
                       Sign in and select the app tab at the terminal prompt.
                       Disconnect in the viewer or press Ctrl+C to leave Chrome and its tabs open.
--chrome-tab           With --use-my-open-chrome, use the one open tab of the app that has NAME in its
                       title, without questions in the terminal. You still choose Allow in Chrome.
--chrome-address       With --use-my-open-chrome, use the loopback server address shown in Chrome's remote debugging settings.
Existing attached resources are preserved. Without --run, the CLI dispatches no command itself.
Trusted project factories may perform explicitly configured startup actions.
The viewer binds to loopback by default. Container binding requires an explicit
public loopback origin and a Docker port published only on host 127.0.0.1.
Optional environment:
  PLAYWRIGHT_MODULE  Playwright module URL or path resolved from the working directory.
  CHROMIUM           Browser executable path, passed unchanged to Playwright.
Unset or empty values use Playwright defaults; selected module or launch failures do not fall back.
`;
}
function options(args) {
  const result = { port: 0, headed: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--help" || args[i] === "-h") return { help: true };
    if (args[i] === "--headed") {
      result.headed = true;
      continue;
    }
    if (args[i] === "--use-my-open-chrome") {
      result.useOpenChrome = true;
      continue;
    }
    if (args[i] === "--exit-after-startup") {
      result.exitAfterStartup = true;
      continue;
    }
    if (
      ![
        "--project",
        "--port",
        "--report",
        "--run",
        "--host",
        "--chrome-tab",
        "--chrome-address",
        "--public-origin",
      ].includes(args[i])
    )
      throw Error(`Unknown option: ${args[i]}`);
    const key = args[i].slice(2),
      value = args[++i];
    if (!value || value.startsWith("--")) throw Error(`Missing --${key} value`);
    if (key === "port") {
      if (!/^\d+$/.test(value) || Number(value) > 65535)
        throw Error("Port must be 0..65535");
      result.port = Number(value);
    } else if (key === "host") {
      if (!["127.0.0.1", "0.0.0.0"].includes(value))
        throw Error("Host must be 127.0.0.1 or 0.0.0.0");
      result.host = value;
    } else if (key === "run") {
      (result.run ??= []).push(value);
      result.exitAfterStartup = true;
    } else if (key === "chrome-tab") {
      result.chromeTab = value.trim();
      if (!result.chromeTab)
        throw Error("--chrome-tab needs a part of the tab's title.");
    } else if (key === "chrome-address")
      result.chromeEndpoint = chromeEndpointFromAddress(value);
    else if (key === "public-origin") result.publicOrigin = value;
    else result[key] = resolve(value);
  }
  if (!result.project)
    throw Error("--project is required. Use --help for the project contract.");
  if (result.chromeEndpoint && !result.useOpenChrome)
    throw Error("--chrome-address requires --use-my-open-chrome.");
  if (result.chromeTab && !result.useOpenChrome)
    throw Error("--chrome-tab requires --use-my-open-chrome.");
  if (result.useOpenChrome && result.host === "0.0.0.0")
    throw Error(
      "Use my open Chrome requires a loopback viewer. Use --host 127.0.0.1.",
    );
  viewerAddress(result.host ?? "127.0.0.1", result.publicOrigin);
  return result;
}
async function launchOwnedPage(
  chromium,
  projectUrl,
  opt,
  resources,
  checkStop,
) {
  const browser = await chromium.launch({
    headless: !opt.headed,
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    // Let the CLI settle runs and complete retryable cleanup before closing Chrome.
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  resources.own(browser, {
    label: "controlled browser",
    close: (b) => b.close(),
  });
  checkStop();
  const context = await browser.newContext({
    viewport: { width: 1100, height: 780 },
  });
  checkStop();
  const page = await context.newPage();
  checkStop();
  await page.goto(projectUrl);
  return { page, context };
}
// Run flows in the given order, one printed verdict each. A flow that does not
// pass ends the list, because a later flow may build on it.
async function runFlows(session, flows) {
  const { descriptor } = await session.snapshot();
  const known = descriptor.recipes.map(({ id }) => id);
  const unknown = flows.find((flow) => !known.includes(flow));
  if (unknown !== undefined)
    throw Error(
      `This model has no flow ${unknown}. Its flows: ${known.join(", ") || "none"}.`,
    );
  for (const flow of flows) {
    const { revision, error } = await session.snapshot();
    // Without an observation there is no revision to run on; say why instead.
    const result = revision
      ? await session.runRecipe(flow, revision)
      : { execution: "rejected", error, effect: { status: "not_attempted" } };
    const { passed, outcome, effect, expected = "success" } = result;
    const facts = [
      outcome ? `outcome ${outcome.kind}` : result.execution,
      `expected ${expected}`,
      `effect ${effect.status}`,
      ...(result.cleanupFailed ? ["cleanup incomplete"] : []),
    ];
    console.log(
      `${passed ? "PASS" : "FAIL"} ${flow}: ${outcome?.label ?? result.error} (${facts.join(", ")})`,
    );
    if (!passed) return false;
  }
  return true;
}
async function main() {
  // Shutdown must also work after the terminal has closed. Open both streams
  // now, because opening one later blocks on macOS, and let their writes fail.
  for (const stream of [process.stdout, process.stderr])
    stream?.on("error", () => {});
  const opt = options(process.argv.slice(2));
  if (opt.help) {
    console.log(usage());
    return;
  }
  const resources = createResourceScope();
  const startupController = new AbortController();
  const ownedSessions = new WeakSet();
  // With --report, keep every completed run as it finishes. A session keeps
  // only its latest 16 in memory; the file should hold the whole CLI session.
  const keptRuns = new Map(),
    keptFrom = new WeakSet();
  let runsOmitted = 0;
  const keepRun = (report) => {
    if (typeof report?.runId !== "string" || keptRuns.has(report.runId)) return;
    keptRuns.set(report.runId, report);
    if (keptRuns.size > 1000) {
      keptRuns.delete(keptRuns.keys().next().value);
      runsOmitted++;
    }
  };
  // Hand over each run the session still holds; return how many it dropped
  // unheard. A run kept before means this session was heard before, perhaps
  // inside a wrapper, so the runs it dropped are kept or counted already.
  const readRetained = (candidate, keep) => {
    const view = candidate.report();
    let heard = false;
    for (const runId of Array.isArray(view?.completedRunIds)
      ? view.completedRunIds
      : []) {
      heard ||= keptRuns.has(runId);
      keep(candidate.report({ runId }), runId);
    }
    return !heard && Number.isSafeInteger(view?.completedRunsEvicted)
      ? view.completedRunsEvicted
      : 0;
  };
  const keepRuns = (candidate) => {
    if (
      !opt.report ||
      keptFrom.has(candidate) ||
      typeof candidate?.onRunCompleted !== "function"
    )
      return;
    try {
      candidate.onRunCompleted(keepRun);
      keptFrom.add(candidate);
      // The listener misses runs that finished before this point. Reading them
      // can push older runs out, which keepRun counts, so add only afterwards.
      const dropped = readRetained(candidate, keepRun);
      runsOmitted += dropped;
    } catch {
      // A facade that refuses listeners still has its retained reports.
    }
  };
  const runReports = () => {
    const runs = new Map(keptRuns);
    let omitted = runsOmitted;
    try {
      // Without a listener, runs the session evicted are gone: say how many.
      omitted += readRetained(session, (report, runId) => {
        if (report && !runs.has(runId)) runs.set(runId, report);
      });
    } catch {
      // The session view below reports what is still available.
    }
    const finished = (report) => String(report?.lastResult?.finishedAt ?? "");
    return {
      runs: [...runs.values()].sort((a, b) =>
        finished(a).localeCompare(finished(b)),
      ),
      runsOmitted: omitted,
    };
  };
  let session,
    flowsPassed = !opt.run,
    stopping = false,
    shutdownPromise,
    sessionClosePromise,
    sessionClosed = false,
    shutdownComplete = false,
    retryKeepalive,
    finish;
  const lifetime = new Promise((r) => (finish = r));
  const closeSession = () => {
    if (sessionClosed) return Promise.resolve();
    return (sessionClosePromise ??= (async () => {
      await session.close();
      sessionClosed = true;
    })());
  };
  const ownSession = (candidate) => {
    if (typeof candidate?.close !== "function")
      throw Error("Owned sessions require a close method.");
    if (!ownedSessions.has(candidate)) {
      resources.own(candidate, {
        label: "driver session",
        close: (value) => (value === session ? closeSession() : value.close()),
      });
      ownedSessions.add(candidate);
    }
    keepRuns(candidate);
    return candidate;
  };
  const checkStop = () => {
    if (stopping) throw Error("Startup interrupted.");
  };
  const startup = (async () => {
    const moduleOverride = process.env.PLAYWRIGHT_MODULE;
    const playwrightSpecifier = moduleOverride
      ? /^(file:|[a-z]+:)/i.test(moduleOverride)
        ? moduleOverride
        : pathToFileURL(resolve(moduleOverride)).href
      : "playwright";
    const { chromium } = await import(playwrightSpecifier);
    checkStop();
    const method = opt.useOpenChrome ? "connectOverCDP" : "launch";
    if (typeof chromium?.[method] !== "function")
      throw Error(`Selected Playwright module must export chromium.${method}.`);
    const projectModule = await import(pathToFileURL(opt.project).href);
    checkStop();
    if (typeof projectModule.createProject !== "function")
      throw Error("Project must export createProject.");
    const project = await projectModule.createProject({ resources });
    checkStop();
    const customSession = typeof project?.createSession === "function";
    if (
      !project?.url ||
      (customSession && project.createAdapter !== undefined) ||
      (!customSession &&
        (project.createSession !== undefined ||
          !project.enginePath ||
          typeof project.createAdapter !== "function"))
    )
      throw Error(
        "Project must provide exactly one complete adapter or session creation route.",
      );
    validateProjectReady(project);
    if (
      project.pageEvidence !== undefined &&
      (customSession || typeof project.pageEvidence !== "boolean")
    )
      throw Error(
        "Project pageEvidence must be true or false, and only with createAdapter. A createSession project passes pageEvidence to createDriverSession.",
      );
    const { page, context, origin } = opt.useOpenChrome
      ? await attachOpenChrome({
          chromium,
          endpoint: opt.chromeEndpoint,
          tabName: opt.chromeTab,
          projectUrl: project.frontend?.targetOrigin ?? project.url,
          resources,
          signal: startupController.signal,
        })
      : await launchOwnedPage(chromium, project.url, opt, resources, checkStop);
    checkStop();
    if (origin) {
      // Stop an active run even if a trusted session factory or viewer is still starting.
      const endAttachment = () => {
        if (stopping) return;
        console.error(
          "The selected Chrome tab is no longer available at the project origin. Disconnecting.",
        );
        signal();
      };
      const onNavigation = (frame) => {
        if (frame === page.mainFrame() && !matchesChromeOrigin(page, origin))
          endAttachment();
      };
      page.on("framenavigated", onNavigation);
      page.on("close", endAttachment);
      page.on("crash", endAttachment);
      resources.own(
        () => {
          page.off("framenavigated", onNavigation);
          page.off("close", endAttachment);
          page.off("crash", endAttachment);
        },
        {
          label: "Chrome tab listeners",
          close: (remove) => remove(),
        },
      );
      if (!matchesChromeOrigin(page, origin))
        throw Error("The selected Chrome tab changed before attachment.");
    }
    if (project.ready !== undefined) {
      await waitForProjectReady({
        project,
        page,
        context,
        signal: startupController.signal,
      });
      checkStop();
    }
    let model;
    if (customSession) {
      const candidate = await project.createSession({
        page,
        context,
        resources,
        signal: startupController.signal,
        ownSession,
      });
      // Acquire a closable return before validation or an interruption check.
      // Invalid candidates never become active sessions: shutdown must not call
      // missing stop/report methods before their owned close can run.
      if (typeof candidate?.close === "function") ownSession(candidate);
      if (
        !candidate ||
        [
          "startPresentation",
          "advancePresentation",
          "observe",
          "snapshot",
          "execute",
          "runRecipe",
          "command",
          "pause",
          "resume",
          "stop",
          "setSpeed",
          "report",
          "close",
        ].some((method) => typeof candidate[method] !== "function")
      )
        throw Error(
          "Project createSession must return a complete DriverSession.",
        );
      session = candidate;
      checkStop();
      model = session.report()?.identity?.model;
      if (typeof model?.id !== "string" || typeof model?.version !== "string")
        throw Error("Custom session report must identify its model.");
    } else {
      const adapter = await project.createAdapter({ page, context });
      try {
        checkStop();
        session = await createDriverSession({
          page,
          context,
          enginePath: project.enginePath,
          adapter,
          identity: project.identity,
          presentations: project.presentations,
          // Steps that do not pass keep a text excerpt and a masked screenshot.
          pageEvidence: project.pageEvidence ?? true,
        });
      } catch (error) {
        // Until a session exists, the launcher still owns adapter cleanup.
        if (typeof adapter?.close === "function")
          resources.own(adapter, {
            label: "startup adapter",
            close: (a) => a.close(),
          });
        throw error;
      }
      resources.own(session, {
        label: "driver session",
        close: closeSession,
      });
      keepRuns(session);
      model = adapter.model;
    }
    checkStop();
    if (opt.run) {
      flowsPassed = await runFlows(session, opt.run);
      return null;
    }
    if (opt.exitAfterStartup) {
      console.log(
        `Model: ${model.id}@${model.version} · protocol 1 · startup finished, closing`,
      );
      return null;
    }
    let viewer;
    try {
      viewer = await createViewer({
        page,
        context,
        session,
        port: opt.port,
        host: opt.host,
        publicOrigin: opt.publicOrigin,
        frontend:
          origin && project.frontend
            ? {
                ...project.frontend,
                ownership: {
                  ...project.frontend.ownership,
                  browser: "attached",
                  context: "attached",
                },
              }
            : project.frontend,
        ...(origin && { captureOrigin: origin, onDisconnect: signal }),
      });
    } catch (error) {
      if (typeof error?.close === "function")
        resources.own(error, {
          label: "viewer startup cleanup",
          close: (failure) => failure.close(),
        });
      throw error;
    }
    resources.own(viewer, { label: "live viewer", close: (v) => v.close() });
    checkStop();
    console.log(`Daedlo monitor: ${viewer.url}`);
    console.log(
      `Model: ${model.id}@${model.version} · protocol 1 · ${origin ? "Ctrl+C to disconnect from Chrome" : "Ctrl+C to close"}`,
    );
    return viewer;
  })();
  const shutdown = () => {
    if (shutdownComplete) return Promise.resolve();
    return (shutdownPromise ??= (async () => {
      stopping = true;
      startupController.abort(Error("Startup interrupted."));
      session?.stop();
      if (session) void closeSession().catch(() => {});
      await startup.catch(() => {});
      // Seal new commands and await the active run, including endRun. Share the
      // promise with the resource scope so failures are retried only on the next
      // shutdown attempt, never twice during this attempt.
      let cleanupError;
      if (session) {
        try {
          await closeSession();
        } catch (error) {
          // A bounded wait can expire while the original run or close hook
          // still needs its browser and fixture. Retain those dependencies as
          // well as the session; retry only after an explicit later signal.
          if (error?.cleanupPending === true) cleanupError = error;
        }
      }
      if (!cleanupError) {
        try {
          await resources.close();
        } catch (error) {
          cleanupError = error;
        }
      }
      try {
        if (opt.report && session)
          await writeFile(
            opt.report,
            JSON.stringify(
              {
                ...session.report(),
                ...runReports(),
                resources: resources.snapshot(),
              },
              null,
              2,
            ) + "\n",
          );
      } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
      }
      if (cleanupError) {
        sessionClosePromise = undefined;
        // Signal listeners do not keep Node alive once its other handles close.
        retryKeepalive ??= setInterval(() => {}, 1000);
        console.error(
          `${cleanupError.message} Send Ctrl+C or SIGTERM to retry.`,
        );
        return;
      }
      shutdownComplete = true;
      clearInterval(retryKeepalive);
      finish();
    })().finally(() => {
      shutdownPromise = undefined;
    }));
  };
  const signal = () => {
    shutdown().catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  };
  // A closed terminal window sends SIGHUP.
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  for (const name of signals) process.on(name, signal);
  try {
    try {
      await startup;
      // Scripted checks are done once startup returns: shut down as Ctrl+C would.
      if (opt.exitAfterStartup) signal();
    } catch (error) {
      if (!stopping) {
        console.error(error.message);
        process.exitCode = 1;
      }
      await shutdown();
    }
    await lifetime;
  } finally {
    for (const name of signals) process.off(name, signal);
    // Also when a signal ended startup before the flows could run.
    if (!flowsPassed) process.exitCode ||= 1;
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
