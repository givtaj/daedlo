// Browser Driver adaptation of the Roots driver: generalized model, execution and viewer interfaces; later lifecycle and reporting changes. See THIRD_PARTY_NOTICES.md and licenses/Apache-2.0.txt at the package root.
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { createEngineClient } from "./engine-client.mjs";
import { validateDescriptor, validateParams } from "./catalog.mjs";
import { DriverError, reject } from "./errors.mjs";
import { executableHash, runtimeIdentity } from "./identity.mjs";
import { publicEffectReport } from "./effects.mjs";
import { publicFailureRecord } from "./failures.mjs";
import { validatePresentations } from "./presentation.mjs";
import { createVisibleCursor, supportsVisibleTyping } from "./motion.mjs";
import { capturePageEvidence } from "./page-evidence.mjs";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const validWait = (value) =>
  Number.isSafeInteger(value) && value > 0 && value <= 60000;
const incompleteCleanup = () =>
  Object.assign(
    new DriverError(
      "cleanup_incomplete",
      "Driver cleanup is still pending. Retain this session and retry close after the pending work settles.",
    ),
    { cleanupPending: true },
  );
async function waitUntil(promise, deadline) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(incompleteCleanup()),
          Math.max(0, deadline - performance.now()),
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const speeds = {
  slow: { move: 18, key: 55, wait: 220 },
  normal: { move: 8, key: 22, wait: 65 },
  fast: { move: 1, key: 0, wait: 0 },
};
function publicError(error) {
  if (error instanceof DriverError)
    return {
      ...(error.code !== undefined ? { error_code: error.code } : {}),
      ...(error.message !== undefined ? { error: error.message } : {}),
    };
  return {
    error_code: "adapter_error",
    error:
      "Application adapter failed during this step. Review the integration before running it again.",
  };
}

export async function createDriverSession({
  page,
  context,
  enginePath,
  adapter,
  identity = {},
  resources,
  presentations = [],
  finalizationWaitMs = 5000,
  runJournal,
  pageEvidence = false,
}) {
  if (typeof pageEvidence !== "boolean")
    reject("invalid_page_evidence", "Page evidence must be true or false.");
  if (!validWait(finalizationWaitMs))
    reject(
      "invalid_wait",
      "Finalization wait must be an integer from 1 to 60000 milliseconds.",
    );
  if (
    runJournal !== undefined &&
    (!runJournal ||
      typeof runJournal !== "object" ||
      Array.isArray(runJournal) ||
      typeof runJournal.startRun !== "function" ||
      typeof runJournal.beforeEffect !== "function")
  )
    reject(
      "invalid_run_journal",
      "Run journal requires startRun and beforeEffect callbacks.",
    );
  // Pin the validated callbacks for this session. The sink receives detached
  // public metadata and cannot mutate the canonical report's identity.
  const journal = runJournal
    ? {
        startRun: runJournal.startRun.bind(runJournal),
        beforeEffect: runJournal.beforeEffect.bind(runJournal),
      }
    : null;
  async function checkpoint(phase, info) {
    try {
      await journal[phase](structuredClone(info));
    } catch {
      reject(
        "storage_unavailable",
        "Run history could not be saved. Repair storage before continuing.",
      );
    }
  }
  if (!page || !adapter || typeof adapter.observe !== "function")
    reject(
      "invalid_adapter",
      "A browser page and observation adapter are required.",
    );
  const buildIdentity = {
    ...runtimeIdentity(),
    engineSha256: executableHash(enginePath),
  };
  const engine = createEngineClient(enginePath);
  let descriptor, presentationCatalog, supportsRecipeContext;
  const checked = (r) => {
    if (!r.ok)
      reject(
        r.error_code ?? "model_error",
        r.error ?? "Model rejected the operation.",
      );
    return r;
  };
  try {
    const hello = checked(await engine.request({ op: "hello" }));
    descriptor = validateDescriptor(hello.descriptor, adapter);
    supportsRecipeContext = hello.capabilities?.recipeContext === 1;
    if (
      descriptor.commands.some((command) => command.recipeOnly) &&
      !supportsRecipeContext
    )
      reject(
        "contract_mismatch",
        "Recipe-only commands require engine recipe-context support.",
      );
    presentationCatalog = validatePresentations(presentations, descriptor);
  } catch (error) {
    await engine.close();
    throw error;
  }
  const commands = new Map(descriptor.commands.map((c) => [c.id, c]));
  const cursor = createVisibleCursor(page);
  let busy = false,
    paused = false,
    pauseGeneration = 0,
    stopping = false,
    closed = false,
    closing = false,
    speed = "normal",
    execution = "idle",
    runId = null,
    effectIndex = 0,
    activeRun = null,
    lastResult = null,
    active = null,
    finalization = null,
    finalizationController = null,
    closePromise,
    presentation = null,
    advanceRequested = false,
    holdTick = null,
    failureSlot = null;
  const completedCleanup = new Set();
  const pendingCleanup = new Map();
  let progress = { step: 0, total: 0, lastAction: null },
    lastState = null;
  const waiters = new Set(),
    holdInterrupts = new Set(),
    events = [],
    completedRuns = new Map(),
    runListeners = new Set();
  let completedRunsEvicted = 0;
  const emit = (type, detail = {}) => {
    events.push({
      sequence: (events.at(-1)?.sequence ?? 0) + 1,
      at: new Date().toISOString(),
      runId,
      type,
      ...detail,
    });
    if (events.length > 200) events.shift();
  };
  const wake = () => {
    for (const resolve of waiters) resolve();
    waiters.clear();
    for (const interrupt of holdInterrupts) interrupt();
  };
  async function raw() {
    if (closed || page.isClosed?.() || !engine.connected())
      reject("disconnected", "Browser or engine is disconnected.");
    let observation;
    try {
      observation = await adapter.observe();
    } catch (error) {
      if (error instanceof DriverError) throw error;
      reject("observation_failed", "Application observation is unavailable.");
    }
    if (
      !observation ||
      typeof observation.connected !== "boolean" ||
      typeof observation.session !== "string" ||
      !observation.facts ||
      typeof observation.facts !== "object" ||
      Array.isArray(observation.facts)
    )
      reject(
        "invalid_observation",
        "Adapter returned an invalid observation envelope.",
      );
    if (!observation.connected)
      reject("disconnected", "Application observation is disconnected.");
    return structuredClone(observation);
  }
  async function inspect(observation, publish = true) {
    const r = checked(await engine.request({ op: "observe", observation }));
    if (
      !descriptor.states.some(
        (s) => s.id === r.state?.id && s.support === "supported",
      ) ||
      typeof r.fingerprint !== "string"
    )
      reject("unknown_state", "The model did not observe a supported state.");
    for (const choice of r.commands ?? [])
      if (!commands.has(choice.id))
        reject("invalid_catalog", "Engine advertised an unknown command.");
    const state = {
      connected: observation.connected,
      state: r.state,
      revision: r.fingerprint,
      commands: (r.commands ?? []).filter(
        (command) => !commands.get(command.id)?.recipeOnly,
      ),
      recipes: r.recipes ?? [],
      display: r.display ?? [],
    };
    if (publish) lastState = state;
    return { observation, response: r };
  }
  async function read() {
    return inspect(await raw());
  }
  const base = () => ({
    descriptor: structuredClone(descriptor),
    execution,
    busy,
    paused,
    speed,
    runId,
    activeRun: activeRun ? { ...activeRun } : null,
    progress: { ...progress },
    finalization: structuredClone(finalization),
    presentations: presentationCatalog.map((p) => {
      const choice = (
        p.recipe ? lastState?.recipes : lastState?.commands
      )?.find((c) => c.id === (p.recipe ?? p.command));
      return {
        id: p.id,
        title: p.title,
        explanation: p.explanation,
        enabled: Boolean(choice?.enabled),
        ...(choice?.reason ? { reason: choice.reason } : {}),
      };
    }),
    presentation: structuredClone(presentation),
    lastResult: structuredClone(lastResult),
    identity: {
      ...identity,
      ...buildIdentity,
      protocol: 1,
      model: { id: descriptor.id, version: descriptor.version },
    },
  });
  async function snapshot() {
    try {
      await read();
      return { ...lastState, ...base() };
    } catch (error) {
      return {
        ...base(),
        connected: false,
        presentations: presentationCatalog.map((p) => ({
          id: p.id,
          title: p.title,
          explanation: p.explanation,
          enabled: false,
          reason: publicError(error).error,
        })),
        state: null,
        revision: null,
        commands: [],
        recipes: [],
        display: [],
        ...publicError(error),
      };
    }
  }
  async function boundary() {
    if (stopping || closed) reject("stopped", "Stopped at an action boundary.");
    while (paused) {
      execution = "paused";
      await new Promise((resolve) => waiters.add(resolve));
      if (stopping || closed)
        reject("stopped", "Stopped at an action boundary.");
    }
    execution = "running";
  }
  async function authorize(id, params, expected, boundSession, recipeContext) {
    await boundary();
    const observation = await raw();
    if (boundSession !== undefined && observation.session !== boundSession)
      reject(
        "session_changed",
        "Application session changed; execution cannot continue.",
      );
    const authorized = checked(
      await engine.request({
        op: "command",
        observation,
        fingerprint: expected,
        command: id,
        params,
        ...(recipeContext ? { recipeContext } : {}),
      }),
    );
    if (!isDeepStrictEqual(authorized.action, { id, params }))
      reject(
        "invalid_action",
        "Engine authorization does not match the requested command and parameters.",
      );
    return observation;
  }
  async function perform(
    id,
    params,
    revision,
    boundSession,
    onEffect,
    recipeContext,
  ) {
    const c = commands.get(id);
    // Bind check recording to this run and step; a retained context cannot
    // write into a later run or a completed report.
    const slot = failureSlot,
      step = progress.step;
    let dispatched = false;
    let before = await authorize(
        id,
        params,
        revision,
        boundSession,
        recipeContext,
      ),
      expected = revision;
    const originalSession = before.session;
    let actionSession = originalSession;
    const currentCheck = () =>
      authorize(
        id,
        params,
        expected,
        boundSession ?? actionSession,
        recipeContext,
      );
    async function effect(fn) {
      if (journal) {
        await currentCheck();
        if (stopping || closed)
          reject("stopped", "Stopped at an action boundary.");
        // One saved intent belongs to this primitive, including across Pause.
        // Disk I/O yields, so it precedes the complete final authorization loop.
        await checkpoint("beforeEffect", {
          runId,
          command: id,
          effectIndex: ++effectIndex,
        });
      }
      while (true) {
        await boundary();
        const generation = pauseGeneration;
        await currentCheck();
        // Observation and engine authorization both yield to controls. Pause
        // invalidates this authorization even if Resume already arrived.
        if (stopping || closed)
          reject("stopped", "Stopped at an action boundary.");
        if (!paused && generation === pauseGeneration) break;
      }
      // Keep the final control decision and dispatch in one synchronous turn.
      onEffect(id);
      dispatched = true;
      emit("effect_started", { command: id });
      await fn();
      const next = await read();
      expected = next.response.fingerprint;
      if (
        (boundSession !== undefined &&
          next.observation.session !== boundSession) ||
        (!c.changesSession && next.observation.session !== originalSession)
      )
        reject(
          "session_changed",
          "Application session changed during the action.",
        );
      actionSession = next.observation.session;
      emit("effect_finished", { command: id });
    }
    async function move(locator) {
      await boundary();
      await currentCheck();
      await cursor.ensure();
      if (locator.scrollIntoViewIfNeeded)
        await locator.scrollIntoViewIfNeeded();
      const box = await locator.boundingBox?.();
      if (box && page.mouse)
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
          steps: speeds[speed].move,
        });
      await delay(speeds[speed].wait);
      // A human edit during visible motion or pause must invalidate the click.
      await boundary();
      await currentCheck();
    }
    const x = {
      get recipeContext() {
        return recipeContext;
      },
      boundary,
      effect,
      click: async (locator) => {
        await move(locator);
        await effect(() => locator.click({ timeout: 12000 }));
      },
      fill: async (locator, value, options) => {
        // Long or test-only text can go in at once, still as one guarded step.
        const instant = options?.instant === true;
        await move(locator);
        if (!instant && (await supportsVisibleTyping(locator))) {
          await effect(() => locator.fill("", { timeout: 12000 }));
          for (const character of String(value)) {
            await delay(speeds[speed].key);
            await effect(() =>
              locator.pressSequentially(character, { timeout: 12000 }),
            );
          }
        } else {
          // Dates, times and other native controls require Playwright's fill
          // semantics; typing into browser-specific segments changes their value.
          if (instant)
            emit("instant_fill", {
              command: id,
              characters: [...String(value)].length,
            });
          await effect(() => locator.fill(String(value), { timeout: 12000 }));
        }
      },
      select: async (locator, value) => {
        await move(locator);
        await effect(() => locator.selectOption(value, { timeout: 12000 }));
      },
      press: async (locator, key) => {
        await move(locator);
        await effect(() => locator.press(key, { timeout: 12000 }));
      },
      getSpeed: () => speed,
      recordFailure(value) {
        if (!slot?.open || slot.record) return false;
        slot.record = {
          runId: slot.runId,
          step,
          command: id,
          phase: dispatched ? "after_effect" : "before_effect",
          ...publicFailureRecord(value),
        };
        emit("check_failed", { command: id, phase: slot.record.phase });
        return true;
      },
    };
    await adapter.handlers[id](params, x);
    if (adapter.settle) await adapter.settle();
    // An already dispatched effect must finish read-only verification even
    // while paused or stopping. Boundaries still guard every future effect.
    const after = await raw();
    if (after.session !== originalSession && !c.changesSession)
      reject(
        "session_changed",
        "Application session changed during verification.",
      );
    let evidence = {};
    if (adapter.evidence) evidence = await adapter.evidence(id, before, after);
    const verification = checked(
      await engine.request({
        op: "verify",
        before,
        observation: after,
        command: id,
        params,
        evidence: evidence ?? {},
        ...(recipeContext ? { recipeContext } : {}),
      }),
    );
    if (
      !["success", "validation", "recoverable_error", "unknown"].includes(
        verification.outcome?.kind,
      )
    )
      reject("invalid_outcome", "Engine returned an unsupported outcome.");
    emit("verified", { command: id, outcome: verification.outcome.kind });
    // Carry the exact verified observation into the next recipe step. Reading
    // the browser again here could silently adopt an intervening human edit.
    const verified = await inspect(after);
    if (stopping || closed)
      reject("stopped", "Stopped after the current action was verified.");
    return {
      outcome: verification.outcome,
      revision: verified.response.fingerprint,
      session: after.session,
    };
  }
  function stageStarted(profile, index) {
    if (!profile) return;
    holdTick = null;
    const stage = profile.stages[index];
    advanceRequested = false;
    presentation = {
      id: profile.id,
      title: profile.title,
      status: "running",
      phase: "executing",
      stage: index + 1,
      total: profile.stages.length,
      stageId: `${runId}:${index + 1}`,
      stageTitle: stage.title,
      explanation: stage.explanation,
      holdMs: stage.holdMs,
      remainingMs: stage.holdMs,
      manual: stage.manual,
    };
    emit("presentation_stage", {
      presentationId: profile.id,
      stage: index + 1,
    });
  }
  async function checkHeldState(expected, session) {
    if (stopping || closed)
      reject("stopped", "Presentation stopped during a hold.");
    // Observation has no effect. Let Stop interrupt a stalled adapter read,
    // discard late results, and never publish them into a subsequent run.
    const current = await new Promise((resolve, fail) => {
      let settled = false;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        holdInterrupts.delete(interrupt);
        fn(value);
      };
      const interrupt = () => {
        if (stopping || closed)
          finish(
            fail,
            new DriverError("stopped", "Presentation stopped during a hold."),
          );
      };
      const timer = setTimeout(
        () =>
          finish(
            fail,
            new DriverError(
              "observation_failed",
              "Presentation observation did not finish within 5 seconds.",
            ),
          ),
        5000,
      );
      holdInterrupts.add(interrupt);
      void (async () => {
        const observation = await raw();
        if (settled) return;
        const current = await inspect(observation, false);
        finish(resolve, current);
      })().catch((error) => finish(fail, error));
    });
    if (stopping || closed)
      reject("stopped", "Presentation stopped during a hold.");
    if (current.observation.session !== session)
      reject(
        "session_changed",
        "Application session changed during the presentation hold.",
      );
    if (current.response.fingerprint !== expected)
      reject(
        "stale_observation",
        "Application changed during the presentation hold. Inspect the current state before choosing another command.",
      );
  }
  async function holdStage(result) {
    presentation.phase = "holding";
    emit("presentation_hold", {
      presentationId: presentation.id,
      stage: presentation.stage,
    });
    holdTick = performance.now();
    // Observe throughout a hold, even when presenter-paused. Never adopt a new
    // revision merely because the viewer or an external actor changed the app.
    try {
      while (true) {
        await checkHeldState(result.revision, result.session);
        execution = paused ? "paused" : "running";
        tickHold();
        if (
          !paused &&
          (advanceRequested ||
            (!presentation.manual && presentation.remainingMs <= 0))
        ) {
          await checkHeldState(result.revision, result.session);
          // Pause can arrive while this last observation is pending.
          if (!paused) break;
        }
        await new Promise((resolve) => {
          const done = () => {
            clearTimeout(timer);
            waiters.delete(done);
            resolve();
          };
          const timer = setTimeout(done, 100);
          waiters.add(done);
        });
      }
      presentation.remainingMs = 0;
      emit("presentation_advanced", {
        presentationId: presentation.id,
        stage: presentation.stage,
      });
    } finally {
      tickHold();
      holdTick = null;
      presentation.phase = "executing";
    }
  }
  function tickHold() {
    if (holdTick === null) return;
    const now = performance.now();
    if (!paused)
      presentation.remainingMs = Math.max(
        0,
        presentation.remainingMs - (now - holdTick),
      );
    holdTick = now;
  }
  function finishPresentation(status, reason) {
    if (!presentation) return;
    tickHold();
    holdTick = null;
    presentation.status = status;
    presentation.phase = "finished";
    if (reason) presentation.reason = reason;
    emit("presentation_finished", { presentationId: presentation.id, status });
  }
  async function finalize(phase, info, hook) {
    const state = {
      runId: info.runId,
      phase,
      status: "pending",
      stopRequested: stopping || closing,
    };
    const controller = new AbortController();
    finalization = state;
    finalizationController = controller;
    if (state.stopRequested) controller.abort();
    emit("finalization_pending", { phase });
    const timer = setTimeout(() => {
      state.status = "stalled";
      emit("finalization_stalled", { phase });
    }, finalizationWaitMs);
    try {
      // A wait threshold is not proof of cancellation. Keep this exact hook and
      // its run active until it settles; no later run may reuse adapter state.
      return await hook({ ...info, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      finalization = null;
      finalizationController = null;
      emit("finalization_settled", { phase });
    }
  }
  // `dispatched` records the commands whose guarded effects were dispatched.
  // A model can declare each command's `writes`. Effects only from commands
  // declared `writes:false` attempted no business write, so the hook is not
  // asked. A declared write that dispatched cannot be reported as not attempted.
  async function effectReport(dispatched, info) {
    if (!dispatched.size) return { status: "not_attempted" };
    const declared = [...dispatched].map((id) => commands.get(id)?.writes);
    if (declared.every((writes) => writes === false))
      return { status: "not_attempted" };
    let report = { status: "uncertain" };
    if (adapter.effectStatus) {
      try {
        report = publicEffectReport(
          await finalize("effect_evidence", info, (context) =>
            adapter.effectStatus(context),
          ),
        );
      } catch {}
    }
    if (declared.includes(true) && report.status === "not_attempted") {
      emit("effect_status_corrected", {
        command: info.command,
        status: "uncertain",
      });
      return { status: "uncertain" };
    }
    return report;
  }
  function start(id, params, revision, recipe, profile) {
    // Unknown user input is not public command metadata.
    const command = (
      recipe ? descriptor.recipes.some((r) => r.id === id) : commands.has(id)
    )
      ? id
      : null;
    // How the last step must end for the run to pass. A flow can name another
    // result than success, for example that the application refuses the input.
    const expects =
      (recipe && descriptor.recipes.find((r) => r.id === id)?.expects) ||
      "success";
    const named = expects === "success" ? {} : { expected: expects };
    const startedAt = new Date().toISOString();
    const refused = (code, message) => ({
      ok: false,
      passed: false,
      execution: "rejected",
      error_code: code,
      error: message,
      effect: { status: "not_attempted" },
      command,
      recipe,
      ...named,
      startedAt,
      finishedAt: new Date().toISOString(),
    });
    if (closed || closing)
      return Promise.resolve(refused("closed", "Driver is closed or closing."));
    if (busy)
      return Promise.resolve(refused("busy", "Another command is running."));
    if (paused)
      return Promise.resolve(
        refused("paused", "Resume before starting a command."),
      );
    if (typeof revision !== "string" || !revision)
      return Promise.resolve(
        refused("revision_required", "An observed revision is required."),
      );
    if (!recipe && commands.get(id)?.recipeOnly)
      return Promise.resolve(
        refused(
          "recipe_scope_required",
          "This command requires a canonical recipe step.",
        ),
      );
    presentation = null;
    busy = true;
    stopping = false;
    execution = "running";
    runId = randomUUID();
    effectIndex = 0;
    activeRun = { command, recipe };
    // A recipe refused before planning still reports its declared length, so
    // a viewer can show that none of its steps started.
    progress = {
      step: 0,
      total: recipe
        ? (descriptor.recipes.find((r) => r.id === id)?.steps.length ?? 0)
        : 1,
      lastAction: null,
    };
    const slot = (failureSlot = { runId, record: null, open: true });
    emit("run_started", { command, recipe });
    const firstEvent = events.at(-1).sequence;
    stageStarted(profile, 0);
    const runIdentity = structuredClone(base().identity);
    const runInfo = { runId, command: id, recipe };
    active = (async () => {
      let attempted = false,
        effect,
        result,
        pageCapture = null;
      const dispatched = new Set();
      const onEffect = (command) => {
        attempted = true;
        dispatched.add(command);
      };
      // Read the page while it still shows how the step ended. Read-only and
      // bounded; only runs that did not pass, and only when enabled.
      const capture = async () => {
        if (pageEvidence && !pageCapture)
          pageCapture = await capturePageEvidence(page);
      };
      try {
        if (journal) {
          await checkpoint("startRun", {
            runId,
            command,
            recipe,
            startedAt,
            identity: runIdentity,
          });
          // A storage barrier may outlive Pause/Stop. Do not enter customer
          // setup until controls allow the run to continue.
          do {
            await boundary();
          } while (paused);
          if (stopping || closed)
            reject("stopped", "Stopped at an action boundary.");
        }
        if (adapter.beginRun)
          await adapter.beginRun({ runId, command: id, recipe });
        let outcome,
          passed = false;
        if (recipe) {
          const initial = await raw();
          const plan = checked(
            await engine.request({
              op: "recipe",
              observation: initial,
              fingerprint: revision,
              recipe: id,
            }),
          ).plan;
          const canonical = descriptor.recipes
            .find((r) => r.id === id)
            ?.steps.map((step) => ({
              command: step.command,
              params: validateParams(commands.get(step.command), step.params),
            }));
          if (!canonical || !isDeepStrictEqual(plan, canonical))
            reject(
              "invalid_recipe",
              "Engine plan differs from its declared recipe.",
            );
          const session = initial.session;
          progress.total = plan.length;
          let expected = revision;
          for (const [index, step] of plan.entries()) {
            await boundary();
            const command = commands.get(step.command);
            const values = validateParams(command, step.params);
            progress.step = index;
            progress.lastAction = step.command;
            if (index > 0) stageStarted(profile, index);
            const result = await perform(
              step.command,
              values,
              expected,
              session,
              onEffect,
              supportsRecipeContext
                ? Object.freeze({ recipe: id, step: index, session })
                : undefined,
            );
            // Verification may finish while paused, but a recipe must retain
            // its active run until Resume or Stop decides whether it can finish.
            await boundary();
            outcome = result.outcome;
            const last = index === plan.length - 1;
            if (outcome.kind !== (last ? expects : "success")) break;
            passed = last;
            progress.step = index + 1;
            expected = result.revision;
            if (profile) await holdStage(result);
            if (result.session !== session)
              reject(
                "session_changed",
                "Recipe cannot continue in another session.",
              );
          }
        } else {
          const command = commands.get(id);
          if (!command) reject("unknown_command", "Unknown command.");
          const values = validateParams(command, params);
          progress.lastAction = id;
          const result = await perform(
            id,
            values,
            revision,
            undefined,
            onEffect,
          );
          outcome = result.outcome;
          passed = outcome.kind === "success";
          progress.step = 1;
          if (profile && passed) await holdStage(result);
        }
        if (!passed) await capture();
        effect = await effectReport(dispatched, runInfo);
        // An awaited boundary can itself yield to Pause or Stop. Recheck each
        // return before fixing the execution result. Controls during endRun
        // can signal the hook but cannot undo the verified action.
        if (recipe) {
          do {
            await boundary();
          } while (paused);
        }
        if (stopping || closed)
          reject("stopped", "Stopped after the current action was verified.");
        result = {
          ok: true,
          passed,
          execution: "completed",
          runId,
          outcome,
          effect,
        };
      } catch (error) {
        // Retain evidence already collected on the success path; never rerun
        // the hook merely because Stop won the final publication decision.
        if (!(stopping || closed || error?.code === "stopped")) await capture();
        effect ??= await effectReport(dispatched, runInfo);
        const interrupted = stopping || closed || error?.code === "stopped";
        const failure = publicError(error);
        result = {
          ok: false,
          passed: false,
          execution: interrupted
            ? "stopped"
            : attempted
              ? "failed"
              : "rejected",
          runId,
          ...(interrupted
            ? {
                error_code: "stopped",
                error: "Stopped at an action boundary.",
                ...(failure.error_code !== "stopped"
                  ? { interruptionError: failure }
                  : {}),
              }
            : failure),
          effect,
        };
      } finally {
        // The first failed check is independent of retained events, execution
        // status and effect evidence. Later recording attempts are refused.
        slot.open = false;
        if (slot.record) result.firstFailure = structuredClone(slot.record);
        try {
          // Release only owned transient fixture resources. Stop must not leave
          // a fault installed, and finalization must never replay app actions.
          if (adapter.endRun)
            await finalize("run_cleanup", runInfo, (context) =>
              adapter.endRun(context),
            );
        } catch {
          result.ok = false;
          result.passed = false;
          result.cleanupFailed = true;
          result.cleanupError = {
            error_code: "cleanup_incomplete",
            error: "Owned transient cleanup is incomplete.",
          };
        }
        // A supplied scope can read the session while capturing resources.
        const runResources = structuredClone(resources?.snapshot?.() ?? []);
        // Publish the terminal events, result and detached report together.
        // Until this synchronous section the previous result owns lastResult.
        if (profile) {
          if (result.cleanupFailed)
            finishPresentation("halted", result.cleanupError.error);
          else if (result.execution === "stopped")
            finishPresentation("stopped", result.error);
          else if (result.passed) finishPresentation("completed");
          else
            finishPresentation("halted", result.error ?? result.outcome?.label);
          result.presentation = structuredClone(presentation);
          paused = false;
        }
        if (result.ok) emit("run_completed", { outcome: result.outcome.kind });
        else {
          // An adapter DriverError may omit its code; never emit an undefined field.
          const errorCode =
            result.error_code ?? result.cleanupError?.error_code;
          emit("run_finished", {
            execution: result.execution,
            ...(errorCode !== undefined ? { error_code: errorCode } : {}),
          });
        }
        if (result.cleanupFailed)
          emit("cleanup_failed", {
            error_code: result.cleanupError.error_code,
          });
        execution = paused ? "paused" : result.execution;
        // Typed values never enter this text; the screenshot masks form fields.
        if (pageCapture)
          result.page = {
            text: pageCapture.text,
            truncated: pageCapture.truncated,
            screenshot: pageCapture.screenshot !== undefined,
          };
        result.command = command;
        result.recipe = recipe;
        Object.assign(result, named);
        result.startedAt = startedAt;
        result.finishedAt = new Date().toISOString();
        const runEvents = events.filter(
          (event) => event.runId === runId && event.sequence >= firstEvent,
        );
        completedRuns.set(
          runId,
          structuredClone({
            format: "browser-driver-report/1",
            identity: runIdentity,
            runId,
            lastResult: result,
            events: runEvents,
            eventRange: {
              first: firstEvent,
              last: runEvents.at(-1).sequence,
              retainedFirst: runEvents[0].sequence,
              truncated: runEvents[0].sequence > firstEvent,
            },
            resources: runResources,
            ...(pageCapture?.screenshot !== undefined
              ? {
                  screenshot: {
                    type: "image/jpeg",
                    data: pageCapture.screenshot,
                  },
                }
              : {}),
          }),
        );
        if (completedRuns.size > 16) {
          completedRuns.delete(completedRuns.keys().next().value);
          completedRunsEvicted++;
        }
        lastResult = result;
        busy = false;
        activeRun = null;
        active = null;
        // Listeners get their own copy as soon as the report exists, so an
        // owner can keep every run; they cannot change or delay this run.
        for (const listener of runListeners) {
          try {
            listener(structuredClone(completedRuns.get(runId)));
          } catch {}
        }
      }
      return structuredClone(lastResult);
    })();
    return active;
  }
  const api = {
    startPresentation(id, revision) {
      const profile = presentationCatalog.find((p) => p.id === id);
      if (!profile)
        return Promise.resolve({
          ok: false,
          passed: false,
          execution: "rejected",
          error_code: "unknown_presentation",
          error: "Unknown presentation.",
          command: null,
          recipe: false,
          effect: { status: "not_attempted" },
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
        });
      return start(
        profile.recipe ?? profile.command,
        profile.params ?? {},
        revision,
        Boolean(profile.recipe),
        profile,
      );
    },
    advancePresentation(stageId) {
      if (
        !busy ||
        paused ||
        stopping ||
        presentation?.status !== "running" ||
        presentation.phase !== "holding" ||
        presentation.stageId !== stageId ||
        advanceRequested
      )
        return {
          ok: false,
          error_code: "presentation_not_holding",
          error:
            "Advance requires the current unpaused presentation hold. Refresh its stage before advancing.",
        };
      advanceRequested = true;
      wake();
      return { ok: true };
    },
    observe: snapshot,
    snapshot,
    execute: (id, params = {}, revision) => start(id, params, revision, false),
    runRecipe: (id, revision) => start(id, {}, revision, true),
    command: (request) =>
      request?.recipe
        ? start(request.id, {}, request.revision, true)
        : start(request?.id, request?.params ?? {}, request?.revision, false),
    pause() {
      if (closed) return { ok: false };
      tickHold();
      paused = true;
      pauseGeneration++;
      wake();
      if (busy) execution = "paused";
      emit("paused");
      return { ok: true, paused };
    },
    resume() {
      tickHold();
      paused = false;
      if (execution === "paused")
        execution = busy ? "running" : (lastResult?.execution ?? "idle");
      wake();
      emit("resumed");
      return { ok: true, paused };
    },
    stopRun(expectedRunId) {
      if (!busy || expectedRunId !== runId)
        return {
          ok: false,
          error_code: "run_not_active",
          error: "The requested run is no longer active.",
        };
      // Check ownership and signal the same run without yielding to a replacement.
      if (!stopping) api.stop();
      return { ok: true };
    },
    stop() {
      tickHold();
      stopping = true;
      if (finalization) finalization.stopRequested = true;
      finalizationController?.abort();
      paused = false;
      wake();
      execution = busy ? "running" : "stopped";
      emit("stop_requested");
      return { ok: true };
    },
    setSpeed(value) {
      if (!Object.hasOwn(speeds, value))
        reject("invalid_speed", "Speed must be slow, normal or fast.");
      speed = value;
      return { ok: true, speed };
    },
    report: ({ runId: completedId } = {}) =>
      completedId !== undefined
        ? structuredClone(completedRuns.get(completedId) ?? null)
        : structuredClone({
            format: "browser-driver-report/1",
            identity: base().identity,
            runId,
            progress: { ...progress },
            lastResult: structuredClone(lastResult),
            events: structuredClone(events),
            resources: resources?.snapshot?.() ?? [],
            completedRunIds: [...completedRuns.keys()],
            completedRunsEvicted,
            finalization: structuredClone(finalization),
          }),
    onRunCompleted(listener) {
      if (typeof listener !== "function")
        reject("invalid_listener", "A run listener must be a function.");
      runListeners.add(listener);
      return () => {
        runListeners.delete(listener);
      };
    },
    close({ timeoutMs = 5000 } = {}) {
      if (!validWait(timeoutMs))
        return Promise.reject(
          new DriverError(
            "invalid_wait",
            "Close wait must be an integer from 1 to 60000 milliseconds.",
          ),
        );
      closing = true;
      return (closePromise ??= (async () => {
        const deadline = performance.now() + timeoutMs;
        api.stop();
        // Retain the original active promise on a deadline. In particular,
        // never overlap adapter close with effect evidence or endRun.
        if (active) await waitUntil(active, deadline);
        closed = true;
        const errors = [];
        for (const [name, cleanup] of [
          ["cursor", () => cursor.close()],
          ["adapter", () => adapter.close?.()],
          ["engine", () => engine.close()],
          ["resources", () => resources?.close()],
        ]) {
          if (completedCleanup.has(name)) continue;
          let task = pendingCleanup.get(name);
          if (!task) {
            task = Promise.resolve()
              .then(cleanup)
              .then(
                () => ({ ok: true }),
                (error) => ({
                  ok: false,
                  pending: error?.cleanupPending === true,
                }),
              );
            pendingCleanup.set(name, task);
          }
          // An unresolved cleanup is retained and not invoked a second time.
          // A rejected cleanup can be retried on the next explicit close.
          const result = await waitUntil(task, deadline);
          pendingCleanup.delete(name);
          if (result.pending) throw incompleteCleanup();
          if (result.ok) {
            completedCleanup.add(name);
          } else {
            errors.push(
              new DriverError(
                "cleanup_incomplete",
                `Driver ${name} cleanup is incomplete.`,
              ),
            );
          }
        }
        if (errors.length) {
          throw new AggregateError(errors, "Driver cleanup incomplete.");
        }
      })().catch((error) => {
        closePromise = null;
        throw error;
      }));
    },
  };
  emit("attached");
  return api;
}
