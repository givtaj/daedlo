// Browser Driver adaptation of the Roots driver: generalized model, execution and viewer interfaces; later lifecycle and reporting changes. See THIRD_PARTY_NOTICES.md and licenses/Apache-2.0.txt at the package root.
import { groupRecipePaths } from "./recipe-paths.mjs";

const $ = (id) => document.getElementById(id);
const text = (value) =>
  value === null || value === undefined
    ? "—"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
const title = (value) =>
  text(value)
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
const setText = (element, value) => {
  if (element.textContent !== value) element.textContent = value;
};
const node = (tag, className, content) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = text(content);
  return element;
};
let latest,
  descriptorKey,
  presentationKey,
  pending = false,
  disconnectPending = false,
  startingPresentation = false,
  advancePending = false,
  streamFailed = false,
  awaitingStream = false,
  lastStreamRetry = 0,
  connectionIssue = null,
  statusFresh = false,
  stopExpiresAt = 0,
  stopExpiryTimer,
  statusSequence = 0,
  lastSettledStatus = 0,
  lifecycleEvents = null;
const endedLifecycles = new Set();
// Status reads still waiting for the viewer. The first is the original read; a
// later one is a recovery probe that the server may defer with 204.
const pendingStatusReads = new Set();
const STATUS_TIMEOUT_MS = 3000;
const RECONNECT_GRACE_MS = 5000;
const commandViews = new Map(),
  recipeViews = new Map(),
  presentationViews = new Map(),
  stateViews = new Map();

function message(value, failed = false) {
  $("action-message").textContent = value || "";
  $("action-message").hidden = !value;
  $("action-message").classList.toggle("error", failed);
}

async function mutate(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      result.error ||
        result.reason ||
        `Request ${result.execution || "rejected"}`,
    );
  return result;
}

// The words for a flow that names another result than success and ended so.
const asExpected = {
  validation: "Refused, as expected",
  recoverable_error: "Error, as expected",
};

function displayResult(result, progress) {
  if (!result) return;
  const outcome = result.outcome;
  const effect = result.effect;
  // Compare with the named result only when the flow had an outcome and its
  // cleanup is complete. One that was stopped or refused keeps the usual words.
  const compared = result.expected && outcome && !result.cleanupFailed;
  // A guard refusal with no write attempted is a settled result, not an
  // unknown one. It is still never shown as an application success.
  const kind = compared
    ? result.passed
      ? "expected"
      : "unexpected"
    : outcome?.kind ||
      (result.execution === "rejected" && effect?.status === "not_attempted"
        ? "refused"
        : "unknown");
  $("outcome-label").textContent =
    outcome?.label ||
    result.error ||
    result.reason ||
    (result.execution === "rejected"
      ? "Command rejected before execution"
      : "No confirmed application outcome");
  $("outcome-kind").textContent =
    kind === "expected"
      ? asExpected[result.expected]
      : kind === "unexpected"
        ? "Not as expected"
        : title(kind);
  $("outcome-kind").hidden = false;
  $("outcome-kind").className = `pill outcome-${kind}`;
  const effectText =
    typeof effect === "object" && effect
      ? effect.label || effect.status || effect.kind || text(effect)
      : effect;
  $("effect-label").textContent =
    `Execution: ${title(result.execution || "unknown")}${effectText ? ` · Application effect: ${title(effectText)}` : " · Persistence not confirmed by this result"}`;
  if (compared) {
    // The named result counts for the last step only, so name an earlier one.
    const { step, total } = progress ?? {};
    const early = step < total - 1 ? ` at step ${step + 1} of ${total}` : "";
    $("effect-label").textContent +=
      ` · Outcome: ${title(outcome.kind)}${early}, expected: ${title(result.expected)}`;
  }
  if (result.cleanupFailed)
    $("effect-label").textContent += " · Owned transient cleanup incomplete";
  const operations = $("effect-operations");
  operations.replaceChildren();
  for (const operation of effect?.operations || []) {
    const item = node(
      "li",
      "",
      `${operation.label}: ${title(operation.status)}`,
    );
    item.dataset.operationId = operation.id;
    operations.append(item);
  }
  operations.hidden = !operations.children.length;
  displayFirstFailure(result.firstFailure);
  displayPage(result);
  $("last-result").dataset.outcome = kind;
}

// A step that did not pass can keep the page's visible text and a screenshot
// with form fields hidden, so the reason is visible beside the result.
function displayPage(result) {
  const page = result?.page;
  $("result-page").hidden = !page;
  $("result-page-text").textContent = !page
    ? ""
    : page.text
      ? `“${page.text}${page.truncated ? "…" : ""}”`
      : "The page showed no text.";
  const image = $("result-page-screenshot");
  const source =
    page?.screenshot === true && result.runId
      ? `/run-screenshot?runId=${encodeURIComponent(result.runId)}`
      : "";
  if ((image.getAttribute("src") || "") !== source) {
    if (source) image.setAttribute("src", source);
    else image.removeAttribute("src");
  }
  image.hidden = !source;
}

const dispositions = {
  not_dispatched: "Not dispatched",
  dispatched: "Dispatched",
  unknown: "Unknown",
};
const shown = (value) =>
  typeof value === "string" ? value : JSON.stringify(value);

// The report retains this record independently of truncated events. It states
// what the integration checked; persistence evidence stays in the effect line.
function displayFirstFailure(failure) {
  const panel = $("first-failure");
  const details = $("first-failure-details");
  details.replaceChildren();
  panel.hidden = !failure;
  if (!failure) {
    $("first-failure-check").textContent = "";
    delete panel.dataset.check;
    return;
  }
  panel.dataset.check = failure.check ?? "";
  $("first-failure-check").textContent =
    failure.label ||
    (failure.check ? text(failure.check) : "Unidentified check");
  const lines = [
    `Check: ${failure.check ? text(failure.check) : "unidentified"}`,
    `Step ${Number(failure.step) + 1}${failure.command ? ` (${text(failure.command)})` : ""} · ${failure.phase === "after_effect" ? "after a guarded write" : "before any guarded write"}`,
  ];
  if ("expected" in failure || "observed" in failure)
    lines.push(
      `Expected ${"expected" in failure ? shown(failure.expected) : "not reported"} · Observed ${"observed" in failure ? shown(failure.observed) : "not reported"}`,
    );
  if (failure.locator)
    lines.push(`Locator matches: ${failure.locator.matches}`);
  if (failure.request)
    lines.push(
      `Request: ${[
        failure.request.method,
        failure.request.route,
        failure.request.status !== undefined
          ? `status ${failure.request.status}`
          : "",
      ]
        .filter(Boolean)
        .join(" ")}`,
    );
  lines.push(
    `Business write: ${dispositions[failure.write] || "Unknown"}${Number.isInteger(failure.writes) ? ` (${failure.writes} ${failure.writes === 1 ? "write" : "writes"})` : ""}`,
  );
  if (failure.detailsOmitted)
    lines.push("Unsupported or private details were omitted");
  for (const line of lines) details.append(node("li", "", line));
}

// Render ownership from one snapshot. A command response can arrive after a
// different client starts the next run, so it must not replace this view.
function currentFinalization(driver) {
  const finalization = driver?.finalization;
  return driver?.busy &&
    driver.runId &&
    finalization?.runId === driver.runId &&
    ["effect_evidence", "run_cleanup"].includes(finalization.phase) &&
    ["pending", "stalled"].includes(finalization.status)
    ? finalization
    : null;
}

function finalizationLabel(finalization) {
  return finalization.phase === "effect_evidence"
    ? "Waiting for effect evidence"
    : "Waiting for run cleanup";
}

function renderResults(driver) {
  const result = driver.lastResult;
  const active = Boolean(driver.busy);
  const sameRun = Boolean(driver.runId && result?.runId === driver.runId);
  const finalization = currentFinalization(driver);
  $("active-result").hidden = !active;
  $("active-result").dataset.runId = driver.runId || "";
  $("active-run-identity").textContent = driver.runId
    ? `Run ${text(driver.runId)}`
    : "Run identity unavailable";
  $("active-outcome-label").textContent = finalization
    ? `${finalizationLabel(finalization)}; final application outcome pending`
    : sameRun
      ? "Finalizing this run; final application outcome pending"
      : "Run in progress; final application outcome pending";
  const detail = $("finalization-detail");
  detail.hidden = !finalization;
  detail.classList.toggle("stalled", finalization?.status === "stalled");
  detail.textContent = finalization
    ? [
        finalization.status === "stalled"
          ? "Taking longer than expected. This run remains active; no new action can start."
          : "This run stays active until evidence and cleanup finish.",
        finalization.stopRequested
          ? "Stop requested; waiting for this work to settle. Completed writes are not undone."
          : "",
      ]
        .filter(Boolean)
        .join(" ")
    : "";

  // lastResult can already refer to this run while endRun is still pending.
  // Wait for finalization, including cleanup, before presenting its final result.
  $("last-result").hidden = active && (!result || sameRun);
  if (result && !(active && sameRun)) {
    const attribution = !result.runId
      ? "unattributed"
      : sameRun
        ? "current"
        : driver.runId
          ? "previous"
          : "recorded";
    $("last-result").dataset.attribution = attribution;
    $("result-heading").textContent = {
      current: "Current run result",
      previous: "Previous run result",
      recorded: "Recorded run result",
      unattributed: "Retained result",
    }[attribution];
    $("result-identity").textContent = [
      result.runId ? `Run ${text(result.runId)}` : "Run identity unavailable",
      result.finishedAt
        ? `Finished ${text(result.finishedAt)}`
        : "Completion time unavailable",
    ].join(" · ");
    displayResult(result, sameRun ? driver.progress : undefined);
  } else {
    delete $("last-result").dataset.attribution;
    delete $("last-result").dataset.outcome;
    $("result-heading").textContent = "Application outcome";
    $("result-identity").textContent = "";
    $("outcome-label").textContent = active
      ? "Run in progress; final application outcome pending"
      : "No action has run yet";
    $("effect-label").textContent =
      "Results appear after the application is observed.";
    $("outcome-kind").hidden = true;
    $("outcome-kind").className = "pill";
    $("effect-operations").replaceChildren();
    $("effect-operations").hidden = true;
    displayFirstFailure(null);
    displayPage(null);
  }
}

async function run(id, params, recipe = false) {
  if (
    !latest?.driver?.revision ||
    pending ||
    latest.driver.busy ||
    !latest.connected
  )
    return;
  const revision = latest.driver.revision;
  pending = true;
  message("Running the selected action…");
  updateAvailability();
  try {
    const body = recipe
      ? { id, revision, recipe: true }
      : { id, params, revision };
    const result = await mutate("/command", body);
    message(
      result.execution === "failed"
        ? result.error || "Execution failed; inspect the observed outcome."
        : "",
      result.execution === "failed",
    );
  } catch (error) {
    message(error.message, true);
  } finally {
    pending = false;
    await refresh();
  }
}

async function present(id) {
  if (
    !latest?.driver?.revision ||
    pending ||
    latest.driver.busy ||
    latest.driver.paused ||
    !latest.connected
  )
    return;
  const revision = latest.driver.revision;
  pending = true;
  startingPresentation = true;
  message("Starting the presentation…");
  updateAvailability();
  try {
    const result = await mutate("/presentation", { id, revision });
    message(
      result.execution === "failed"
        ? result.error ||
            result.reason ||
            "Presentation halted; inspect the observed outcome."
        : "",
      result.execution === "failed",
    );
  } catch (error) {
    message(error.message, true);
  } finally {
    pending = false;
    startingPresentation = false;
    await refresh();
  }
}

function buildPresentations(presentations) {
  presentationViews.clear();
  $("presentations").replaceChildren();
  $("presentation-catalog").hidden = !presentations.length;
  for (const presentation of presentations) {
    const card = node("div", "recipe-card");
    const button = node("button", "recipe-button presentation-button");
    button.type = "button";
    button.dataset.presentation = presentation.id;
    button.append(
      node("span", "recipe-icon", "▷"),
      node("strong", "", `Start ${presentation.title}`),
    );
    const explanation = node(
      "p",
      "presentation-description",
      presentation.explanation,
    );
    const reason = node("p", "command-reason");
    reason.id = `presentation-reason-${presentation.id}`;
    button.setAttribute("aria-describedby", reason.id);
    button.addEventListener("click", () => void present(presentation.id));
    card.append(button, explanation, reason);
    $("presentations").append(card);
    presentationViews.set(presentation.id, { button, reason });
  }
}

function renderPresentation(driver, connected) {
  const presentation = driver.presentation;
  document.body.classList.toggle("presenting", Boolean(presentation));
  $("presentation-panel").hidden = !presentation;
  if (!presentation) return;
  const running = presentation.status === "running";
  const holding = running && presentation.phase === "holding";
  const finalization = running && currentFinalization(driver);
  $("presentation-panel").dataset.status = presentation.status;
  $("presentation-title").textContent = presentation.title;
  $("presentation-progress").textContent =
    `Stage ${presentation.stage} of ${presentation.total}`;
  $("presentation-meter").max = presentation.total || 1;
  $("presentation-meter").value =
    presentation.status === "completed"
      ? presentation.total
      : Math.max(
          0,
          presentation.stage - (presentation.phase === "executing" ? 1 : 0),
        );
  $("presentation-stage").textContent = presentation.stageTitle;
  $("presentation-explanation").textContent = presentation.explanation;
  const phase = $("presentation-phase");
  const hint = $("presentation-hold");
  if (finalization) {
    phase.textContent = "Finalizing";
    hint.textContent = finalizationLabel(finalization);
    if (Number.isInteger(driver.progress?.step))
      $("presentation-meter").value = driver.progress.step;
  } else if (running && !connected) {
    phase.textContent = "Connection unavailable";
    hint.textContent = "Observation unavailable; inspect the connection.";
  } else if (running) {
    phase.textContent = driver.paused
      ? "Paused by presenter"
      : holding
        ? "Holding for explanation"
        : "Executing stage";
    hint.textContent = holding
      ? presentation.manual
        ? "Waiting for Advance"
        : `${Math.ceil(Math.max(0, presentation.remainingMs) / 1000)}s remaining${driver.paused ? " · countdown paused" : " · or Advance when ready"}`
      : "Observing and executing guarded application actions…";
  } else {
    phase.textContent = title(presentation.status);
    hint.textContent =
      "Presentation finished. Inspect the application outcome below.";
  }
  $("presentation-reason").textContent = presentation.reason || "";
  $("presentation-reason").hidden = !presentation.reason;
}

function buildParameter(id, name, parameter) {
  const wrapper = node(
    "div",
    parameter.type === "boolean" ? "parameter boolean-parameter" : "parameter",
  );
  const label = node("label", "", parameter.label || name);
  const inputId = `parameter-${id}-${name}`;
  label.htmlFor = inputId;
  let input;
  if (parameter.type === "select") {
    input = node("select");
    if (!parameter.required && parameter.default === undefined) {
      const blank = node("option", "", "Choose…");
      blank.value = "";
      input.append(blank);
    }
    for (const [index, option] of (parameter.options || []).entries()) {
      const item = node("option", "", option.label);
      item.value = String(index);
      if (option.value === parameter.default) item.selected = true;
      input.append(item);
    }
  } else {
    input = node("input");
    input.type =
      parameter.type === "boolean"
        ? "checkbox"
        : parameter.type === "number"
          ? "number"
          : parameter.type === "password"
            ? "password"
            : "text";
    if (parameter.type === "password") {
      input.autocomplete = "off";
      input.spellcheck = false;
      input.autocapitalize = "none";
    }
    if (parameter.type === "boolean")
      input.checked = parameter.default ?? false;
    else
      input.value =
        parameter.default === undefined ? "" : text(parameter.default);
    if (parameter.type === "number") {
      input.step = "any";
      if (parameter.minimum !== undefined) input.min = parameter.minimum;
      if (parameter.maximum !== undefined) input.max = parameter.maximum;
    }
    if (
      ["text", "password"].includes(parameter.type) &&
      parameter.maxLength !== undefined
    )
      input.maxLength = parameter.maxLength;
  }
  input.id = inputId;
  input.name = name;
  let touched = false;
  input.addEventListener("input", () => {
    touched = true;
  });
  // Required boolean means the value must be supplied; false remains a valid value.
  if (parameter.type !== "boolean")
    input.required = Boolean(parameter.required);
  if (parameter.type === "boolean") wrapper.append(input, label);
  else wrapper.append(label, input);
  return {
    wrapper,
    input,
    value: () =>
      parameter.type === "boolean"
        ? input.checked
        : input.value === ""
          ? ["text", "password"].includes(parameter.type) && touched
            ? ""
            : undefined
          : parameter.type === "number"
            ? Number(input.value)
            : parameter.type === "select"
              ? parameter.options[Number(input.value)]?.value
              : input.value,
    clearSensitive: () => {
      if (parameter.type === "password") {
        input.value = "";
        touched = false;
      }
    },
  };
}

function buildDescriptor(descriptor) {
  commandViews.clear();
  recipeViews.clear();
  stateViews.clear();
  $("model-name").textContent = descriptor.label || descriptor.id;
  $("model-version").textContent = `${descriptor.id} · v${descriptor.version}`;
  $("state-tree").replaceChildren();
  const states = descriptor.states || [];
  const emitted = new Set();
  const appendState = (state, container, ancestors = []) => {
    if (emitted.has(state.id)) return;
    emitted.add(state.id);
    const li = node("li");
    const entry = node(
      "div",
      `tree-entry${state.support === "planned" ? " planned" : ""}`,
    );
    entry.dataset.state = state.id;
    entry.append(
      node("span", "tree-dot"),
      node("span", "tree-label", state.label),
    );
    if (state.support === "planned")
      entry.append(node("span", "planned-label", "Planned"));
    li.append(entry);
    container.append(li);
    stateViews.set(state.id, { entry, ancestors });
    const children = states.filter((child) => child.parent === state.id);
    if (children.length) {
      const ul = node("ul");
      li.append(ul);
      for (const child of children)
        appendState(child, ul, [...ancestors, state.id]);
    }
  };
  for (const state of states.filter(
    (item) => !item.parent || !states.some((other) => other.id === item.parent),
  ))
    appendState(state, $("state-tree"));
  for (const state of states)
    if (!emitted.has(state.id)) appendState(state, $("state-tree"));
  $("commands").replaceChildren();
  for (const command of descriptor.commands || []) {
    if (command.recipeOnly) continue;
    const form = node("form", "command-card");
    form.dataset.commandId = command.id;
    const header = node("div", "command-heading");
    header.append(
      node("span", "command-icon", "↗"),
      node("h3", "", command.label),
    );
    form.append(header);
    const fields = new Map();
    for (const [name, parameter] of Object.entries(command.params || {})) {
      const field = buildParameter(command.id, name, parameter);
      fields.set(name, field);
      form.append(field.wrapper);
    }
    const reason = node("p", "command-reason");
    reason.id = `reason-${command.id}`;
    const button = node("button", "command-button", command.label);
    button.type = "submit";
    button.dataset.command = command.id;
    button.setAttribute("aria-describedby", reason.id);
    form.append(reason, button);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const params = {};
      for (const [name, field] of fields) {
        const value = field.value();
        if (value !== undefined) params[name] = value;
      }
      // Capture the request first, then remove sensitive values from the form
      // before awaiting dispatch. Result/refresh paths must not restore them.
      for (const field of fields.values()) field.clearSensitive();
      void run(command.id, params);
    });
    commandViews.set(command.id, { form, button, reason, fields });
    $("commands").append(form);
  }
  if (!commandViews.size)
    $("commands").append(
      node("p", "empty-state", "This model has no commands."),
    );
  $("recipes").replaceChildren();
  const commandLabels = new Map(
    (descriptor.commands || []).map((command) => [command.id, command.label]),
  );
  const stepLabel = (step) => commandLabels.get(step.command) || step.command;
  const appendRecipe = (recipe, parent, sharedCount = 0) => {
    const container = node("div", "recipe-card");
    const button = node("button", "recipe-button");
    button.type = "button";
    button.dataset.recipe = recipe.id;
    const label = node("span");
    label.append(
      node("strong", "", recipe.label),
      node("small", "", `${recipe.steps?.length ?? 0} steps`),
    );
    button.append(
      node("span", "recipe-icon", "▷"),
      label,
      node("span", "recipe-arrow", "→"),
    );
    const reason = node("p", "command-reason");
    reason.id = `recipe-reason-${recipe.id}`;
    button.setAttribute("aria-describedby", reason.id);
    button.addEventListener("click", () => void run(recipe.id, {}, true));
    container.append(button, reason);
    const preview = node("details", "recipe-step-preview");
    preview.append(node("summary", "", "Preview steps"));
    const steps = node("ol", "recipe-step-list");
    steps.setAttribute("aria-label", `Full sequence for ${recipe.label}`);
    for (const [index, step] of (recipe.steps || []).entries()) {
      const item = node("li", "");
      item.append(node("span", "", stepLabel(step)));
      if (index < sharedCount)
        item.append(node("small", "shared-step-label", "Shared step"));
      steps.append(item);
    }
    preview.append(steps);
    if (!steps.children.length)
      preview.append(node("p", "empty-state", "No authored steps."));
    container.append(preview);
    parent.append(container);
    recipeViews.set(recipe.id, { button, reason });
  };
  for (const path of groupRecipePaths(descriptor.recipes || [])) {
    if (!path.sharedSteps.length) {
      for (const recipe of path.recipes) appendRecipe(recipe, $("recipes"));
      continue;
    }
    const group = node("details", "recipe-path-group");
    group.dataset.flowGroup = path.recipes[0].id;
    group.open = true;
    const summary = node("summary", "recipe-path-summary");
    const heading = node("span", "recipe-path-heading");
    heading.append(
      node("small", "", "Shared path"),
      node("strong", "", stepLabel(path.sharedSteps[0])),
    );
    summary.append(
      heading,
      node("span", "recipe-path-count", `${path.recipes.length} flows`),
    );
    group.append(summary);
    const content = node("div", "recipe-path-content");
    content.append(node("p", "shared-path-caption", "Shared starting steps"));
    const sharedSteps = node("ol", "shared-path-steps");
    for (const step of path.sharedSteps)
      sharedSteps.append(node("li", "", stepLabel(step)));
    content.append(
      sharedSteps,
      node(
        "p",
        "shared-path-note",
        "Each flow runs its full sequence with fresh checks.",
      ),
    );
    const branches = node("div", "recipe-path-branches");
    for (const recipe of path.recipes)
      appendRecipe(recipe, branches, path.sharedSteps.length);
    content.append(branches);
    group.append(content);
    $("recipes").append(group);
  }
  if (!recipeViews.size)
    $("recipes").append(node("p", "empty-state", "No authored recipes."));
}

function currentStopRunId() {
  const runId = latest?.controls?.stopRunId;
  return statusFresh &&
    performance.now() < stopExpiresAt &&
    latest?.driver?.busy === true &&
    typeof runId === "string" &&
    runId.length > 0 &&
    runId.length <= 256 &&
    runId === latest.driver.runId
    ? runId
    : null;
}

function updateAvailability() {
  const driver = latest?.driver;
  const blocked =
    pending || driver?.busy || driver?.paused || !latest?.connected;
  let available = 0;
  for (const [id, view] of commandViews) {
    const state = driver?.commands?.find((command) => command.id === id);
    const enabled = Boolean(state?.enabled);
    if (enabled && !blocked) available++;
    view.button.disabled = Boolean(blocked || !enabled);
    view.form.classList.toggle("unavailable", !enabled);
    view.reason.textContent =
      state?.reason || (!enabled ? "Unavailable in the observed state" : "");
    view.reason.hidden = !view.reason.textContent;
    for (const field of view.fields.values())
      field.input.disabled = Boolean(blocked || !enabled);
  }
  $("command-count").textContent = `${available} available`;
  for (const [id, view] of recipeViews) {
    const state = driver?.recipes?.find((recipe) => recipe.id === id);
    view.button.disabled = Boolean(blocked || !state?.enabled);
    view.reason.textContent =
      state?.reason ||
      (!state?.enabled ? "Unavailable in the observed state" : "");
    view.reason.hidden = !view.reason.textContent;
  }
  for (const [id, view] of presentationViews) {
    const state = driver?.presentations?.find(
      (presentation) => presentation.id === id,
    );
    view.button.disabled = Boolean(blocked || !state?.enabled);
    view.reason.textContent =
      state?.reason ||
      (!state?.enabled ? "Unavailable in the observed state" : "");
    view.reason.hidden = !view.reason.textContent;
  }
  const presentation = driver?.presentation;
  $("advance").disabled = Boolean(
    advancePending ||
      !latest?.connected ||
      driver?.paused ||
      currentFinalization(driver) ||
      presentation?.status !== "running" ||
      presentation?.phase !== "holding",
  );
  $("pause").disabled = !latest?.connected || !driver?.busy;
  $("pause").hidden = Boolean(driver?.paused);
  $("resume").hidden = !driver?.paused;
  $("resume").disabled = !latest?.connected;
  $("stop").disabled = !currentStopRunId();
  $("speed").disabled = !latest?.connected;
}

function fillFacts(target, values) {
  target.replaceChildren();
  for (const { label, value } of values)
    target.append(node("dt", "", label), node("dd", "", text(value)));
  if (!values.length) target.append(node("dt", "", "No additional facts"));
}

// This is a display of the runtime's canonical flow, never an execution plan.
// A viewer may join a run started by another client, so local button clicks are
// not a source of truth for either its identity or its completed steps.
function renderFlow(driver, connected) {
  const active = Boolean(driver.busy);
  // Evidence can remain pending before lastResult belongs to this run. Reuse
  // the result panel's validated run/phase/status guard instead of inferring
  // execution from retained results; keep the legacy same-run cleanup fallback.
  const finalizing = Boolean(
    currentFinalization(driver) ||
      (active && driver.runId && driver.lastResult?.runId === driver.runId),
  );
  const run = active
    ? driver.activeRun
    : driver.lastResult?.runId === driver.runId
      ? driver.lastResult
      : null;
  const descriptor = driver.descriptor;
  const recipe = run?.recipe
    ? descriptor?.recipes?.find(({ id }) => id === run.command)
    : null;
  const command = !run?.recipe
    ? descriptor?.commands?.find(({ id }) => id === run?.command)
    : null;
  const steps = recipe?.steps || (command ? [{ command: command.id }] : []);
  const progress = driver.progress;
  const completed = progress?.completed ?? progress?.index ?? progress?.step;
  const hasProgress =
    Number.isInteger(completed) &&
    completed >= 0 &&
    completed <= steps.length &&
    progress?.total === steps.length;
  const holding =
    active &&
    !finalizing &&
    driver.presentation?.phase === "holding" &&
    driver.presentation?.status === "running";
  const current = holding ? driver.presentation.stage - 1 : completed;
  const label = (id) =>
    descriptor?.commands?.find((item) => item.id === id)?.label || id;
  $("flow-title").textContent =
    recipe?.label ||
    command?.label ||
    driver.presentation?.title ||
    (active ? "Active run" : "Choose a command or flow");
  $("flow-panel").dataset.runId = driver.runId || "";
  $("flow-panel").dataset.observation = connected ? "current" : "stale";
  $("flow-run-identity").textContent = driver.runId
    ? `Run ${text(driver.runId)}`
    : "";
  const phase = finalizing
    ? "Finalizing"
    : active
      ? driver.paused
        ? "Paused"
        : holding
          ? "Holding"
          : "Running"
      : run
        ? title(run.execution || "unknown")
        : "Ready";
  $("flow-status").textContent =
    (!connected ? "Last observed · " : "") +
    (finalizing
      ? "Finalizing · Awaiting final outcome and cleanup"
      : steps.length && !hasProgress
        ? `${phase} · Step progress unavailable`
        : active && steps.length
          ? current < steps.length
            ? `${phase} · Step ${current + 1} of ${steps.length}: ${label(steps[current].command)}`
            : `${phase} · Finalizing ${steps.length} steps`
          : run && steps.length
            ? `${phase} · ${completed} of ${steps.length} steps finished`
            : active
              ? `${phase} · Flow details unavailable`
              : "Select an authored action to follow its progress here.");
  const list = $("flow-steps");
  // Keep scroll position stable across polls. Only replace the list when its
  // actual display changes, then reveal a new current step within this panel.
  const items = steps.map((step, index) => {
    const status = !hasProgress
      ? "unknown"
      : active && !finalizing && index === current
        ? "current"
        : index < completed
          ? "done"
          : active && !finalizing
            ? "upcoming"
            : index === completed && progress?.lastAction === step.command
              ? "interrupted"
              : "not-run";
    const last = index === steps.length - 1;
    const done =
      (last && run?.passed && asExpected[run.expected]) || "Finished";
    return { label: label(step.command), status, done };
  });
  const key = JSON.stringify([driver.runId, connected, items, holding]);
  if (list.dataset.renderKey !== key) {
    list.dataset.renderKey = key;
    list.replaceChildren();
    for (const [index, item] of items.entries()) {
      const row = node("li", "flow-step");
      row.dataset.stepStatus = item.status;
      if (item.status === "current" && connected)
        row.setAttribute("aria-current", "step");
      row.append(
        node("span", "flow-step-label", `${index + 1}. ${item.label}`),
        node(
          "span",
          "flow-step-state",
          {
            done: item.done,
            current: !connected
              ? "Last observed"
              : holding
                ? "Holding"
                : "Current",
            upcoming: "Upcoming",
            interrupted: "Needs attention",
            "not-run": "Not run",
            unknown: "Not observed",
          }[item.status],
        ),
      );
      list.append(row);
    }
    const row = list.querySelector('[aria-current="step"]');
    if (row) {
      const rect = row.getBoundingClientRect();
      const container = list.getBoundingClientRect();
      if (rect.bottom > container.bottom)
        list.scrollTop += rect.bottom - container.bottom;
      else if (rect.top < container.top)
        list.scrollTop += rect.top - container.top;
    }
  }
  list.hidden = !items.length;
}

function renderObservation(driver, connected) {
  const stateId = driver.state?.id;
  const current = stateViews.get(stateId);
  document.querySelector(".sidebar").dataset.observation = connected
    ? "current"
    : "stale";
  setText(
    $("observation-status"),
    connected
      ? "Current observation"
      : stateId
        ? "Last observed · observation unavailable"
        : "Observation unavailable",
  );
  for (const [id, view] of stateViews) {
    view.entry.classList.toggle("active", connected && id === stateId);
    view.entry.classList.toggle(
      "ancestor",
      connected && Boolean(current?.ancestors.includes(id)),
    );
    if (id === stateId && connected)
      view.entry.setAttribute("aria-current", "true");
    else view.entry.removeAttribute("aria-current");
  }
  const stateLabel =
    driver.descriptor?.states?.find((state) => state.id === stateId)?.label ||
    stateId ||
    "Unknown application state";
  setText(
    $("state-label"),
    connected
      ? stateLabel
      : stateId
        ? `Last observed: ${stateLabel}`
        : "Application observation unavailable",
  );
}

function imageConnected(snapshot = latest) {
  return Boolean(
    statusFresh && (snapshot?.connections?.browser ?? snapshot?.connected),
  );
}

function observedTime(value) {
  const time = new Date(value);
  return value && Number.isFinite(time.getTime())
    ? time.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "time unavailable";
}

function renderImage() {
  const connected = imageConnected();
  const received = $("browser-image").naturalWidth > 0;
  // A failed initial request can finish before this module installs its listener.
  if ($("browser-image").complete && !received) streamFailed = true;
  const state = !connected
    ? "disconnected"
    : streamFailed
      ? "unavailable"
      : received && !awaitingStream
        ? "live"
        : "waiting";
  document.querySelector(".browser-panel").dataset.imageState = state;
  $("mirror-status").textContent = {
    disconnected: received
      ? `Last captured frame · ${observedTime(latest?.updatedAt)}`
      : "No image available",
    unavailable: "Image unavailable",
    waiting: "Waiting for image",
    live: "Live mirror",
  }[state];
  $("mirror-status").title = latest?.updatedAt
    ? `Last captured ${latest.updatedAt}`
    : "Capture time unavailable";
  $("browser-image").alt =
    state === "live"
      ? "Live mirror of the controlled browser; use the command panel to interact"
      : "Last captured browser image; current appearance is not confirmed";
  // Keep the application visible. One primary notice explains connection issues;
  // the image's compact label says whether this is a retained frame.
  $("stream-error").hidden = true;
  $("frame-status").textContent =
    state === "live"
      ? "Watching controlled browser"
      : $("mirror-status").textContent;
}

function channel(id, status, value) {
  const row = document.querySelector(`[data-channel="${id}"]`);
  row.dataset.status = status;
  setText(row.querySelector(".channel-value"), value);
  setText(
    row.querySelector(".channel-icon"),
    {
      success: "✓",
      warning: "!",
      error: "×",
      neutral: "○",
    }[status],
  );
}

function renderConnection() {
  const ended = latest?.lifecycle?.status === "ended";
  const canDisconnect = latest?.canDisconnect === true;
  setText(
    $("browser-mode"),
    canDisconnect ? "Your open Chrome" : "Controlled browser",
  );
  $("disconnect-chrome").hidden = !canDisconnect || ended;
  $("disconnect-chrome").disabled = disconnectPending || !statusFresh;
  const issue = connectionIssue;
  const lost = issue && Date.now() - issue.since >= RECONNECT_GRACE_MS;
  const imageState =
    document.querySelector(".browser-panel").dataset.imageState;
  let label = latest?.connected ? "Connected" : "Connecting";
  let detail = "";
  let severity = latest?.connected ? "success" : "warning";
  let reason = "";
  if (ended) {
    label = "Viewer closed";
    severity = "neutral";
    reason = "viewer_closed";
    detail = `Viewer closed at ${observedTime(latest.lifecycle.endedAt)}. The last recorded result is retained. This does not mean the application or browser was closed.`;
    channel("viewer", "neutral", "Closed");
  } else if (issue) {
    reason = issue.code;
    const invalid = issue.code === "status_invalid";
    const rendering = issue.code === "render_failed";
    label = invalid
      ? "Status unavailable"
      : rendering
        ? "Display error"
        : lost
          ? "Connection lost"
          : "Reconnecting";
    severity = invalid || rendering || lost ? "error" : "warning";
    detail = invalid
      ? "The viewer returned an invalid status response. Check the viewer process and its local diagnostics."
      : rendering
        ? "The viewer could not display the latest status. Check local diagnostics or reload the viewer."
        : lost
          ? "Cannot reach the local viewer. Check that its process is running. If restarting it, open its current viewer address."
          : "Waiting for the local viewer. If rebuilding or restarting, keep this page open; connection checks continue automatically.";
    detail += " Commands are disabled; reconnecting never replays them.";
    channel("viewer", severity, label);
  } else if (!statusFresh) {
    label = "Connecting";
    severity = "neutral";
    channel("viewer", "neutral", "Connecting");
  } else {
    channel("viewer", "success", "Connected");
    if (!latest?.connected) {
      const mismatch =
        latest?.frontend?.matchesTarget === false ||
        latest?.frontend?.matchesModel === false;
      label = mismatch
        ? "Target mismatch"
        : latest?.connections?.browser === false
          ? "Browser unavailable"
          : "Waiting for application";
      severity =
        mismatch || latest?.connections?.browser === false
          ? "error"
          : "warning";
      reason = mismatch
        ? "target_mismatch"
        : latest?.driver?.error_code || "observation_unavailable";
      detail =
        latest?.connections?.browser === false
          ? "The controlled browser is unavailable. Reopen the browser through the driver, then check the connection."
          : latest?.frontend?.matchesTarget === false ||
              latest?.frontend?.matchesModel === false
            ? "Target or model mismatch. Inspect the selected application before continuing."
            : "Application observation is unavailable. If the site or API is rebuilding or restarting, wait for it to return. Actions become available after a fresh observation. No command is replayed.";
    } else if (imageState === "unavailable") {
      severity = "warning";
      reason = "image_unavailable";
      detail =
        "Browser image unavailable. The driver is connected; the read-only image stream will reconnect automatically.";
    }
  }
  if (!statusFresh || ended) {
    channel("browser", "neutral", "Unknown");
    channel("application", "neutral", "Unknown");
  } else {
    const browser =
      latest?.connections?.browser ?? (latest?.connected ? true : null);
    const application = latest?.connections?.application ?? latest?.connected;
    channel(
      "browser",
      browser === true ? "success" : browser === false ? "error" : "neutral",
      browser === true
        ? "Connected"
        : browser === false
          ? "Disconnected"
          : "Unknown",
    );
    channel(
      "application",
      application ? "success" : "warning",
      application ? "Current" : "Unavailable",
    );
  }
  channel(
    "image",
    imageState === "live"
      ? "success"
      : imageState === "unavailable" || imageState === "waiting"
        ? "warning"
        : "neutral",
    {
      live: "Live",
      unavailable: "Unavailable",
      waiting: "Waiting",
      disconnected: "Last image",
    }[imageState],
  );
  setText($("connection"), label);
  $("connection").classList.toggle(
    "connected",
    Boolean(latest?.connected && !issue && !ended),
  );
  $("connection").dataset.status = severity;
  $("live-dot").classList.toggle("offline", imageState !== "live");
  $("live-dot").dataset.status =
    imageState === "live"
      ? "success"
      : ended || !statusFresh
        ? "neutral"
        : "warning";
  $("connection-error").hidden = !detail;
  $("connection-error").dataset.reason = reason;
  $("connection-error").dataset.severity = severity;
  setText($("connection-detail"), detail);
  $("check-connection").disabled = pendingStatusReads.size > 0;
  // The single notice already covers mismatch, without a second warning band.
  $("frontend-warning").hidden = true;
}

function staleObservation() {
  statusFresh = false;
  clearTimeout(stopExpiryTimer);
  stopExpiresAt = 0;
  if (latest) latest = { ...latest, connected: false };
  const driver = latest?.driver || {};
  renderPresentation(driver, false);
  renderObservation(driver, false);
  renderFlow(driver, false);
  if (driver.busy) {
    $("execution-state").textContent =
      "Last observed: " +
      (currentFinalization(driver)
        ? "Finalizing"
        : title(driver.execution || "running"));
    $("active-outcome-label").textContent =
      "Live observation unavailable; final application outcome unknown";
  }
  renderImage();
  updateAvailability();
  renderConnection();
}

function renderExecution(driver, connected) {
  $("execution-state").textContent = currentFinalization(driver)
    ? "Finalizing"
    : driver.paused
      ? "Driver paused"
      : title(
          typeof driver.execution === "object"
            ? driver.execution.status
            : driver.execution || "idle",
        );
  $("run-id").textContent = driver.runId ? `Run ${text(driver.runId)}` : "";
  $("speed").value = driver.speed || "normal";
  const progress = driver.progress;
  const index = progress?.completed ?? progress?.index ?? progress?.step ?? 0;
  const total = progress?.total || 0;
  const finished = Boolean(
    !driver.busy &&
      driver.lastResult?.runId &&
      driver.lastResult.runId === driver.runId,
  );
  $("progress-bar").classList.toggle("running", Boolean(driver.busy));
  $("progress-bar").classList.toggle("paused", Boolean(driver.paused));
  $("progress-label").textContent =
    progress?.label ||
    (total
      ? finished
        ? `${index} of ${total} steps finished`
        : `Step ${index} of ${total}`
      : driver.busy
        ? "Executing and observing the application…"
        : finished
          ? "Run finished; step progress unavailable"
          : "Ready for a command");
  renderResults(driver);
  if (!connected && driver.busy) {
    $("execution-state").textContent =
      `Last observed: ${$("execution-state").textContent}`;
    $("active-outcome-label").textContent =
      "Live observation unavailable; final application outcome unknown";
  }
}

function render(snapshot) {
  const frontend = snapshot.frontend;
  $("frontend-identity").hidden = !frontend;
  $("frontend-warning").hidden = true;
  if (frontend) {
    $("frontend-name").textContent = frontend.name;
    document.title = `${frontend.name} · Daedlo`;
    fillFacts($("frontend-details"), [
      { label: "Target", value: frontend.targetOrigin || "Not configured" },
      {
        label: "Observed origin",
        value: frontend.currentOrigin || "Unavailable",
      },
      {
        label: "Model",
        value: `${frontend.model.id}@${frontend.model.version}`,
      },
      { label: "Evidence", value: frontend.evidenceLocation },
      {
        label: "Ownership",
        value: `Browser: ${frontend.ownership.browser}; context: ${frontend.ownership.context}; application: ${frontend.ownership.application}`,
      },
    ]);
    const mismatch =
      frontend.matchesTarget === false || frontend.matchesModel === false;
    $("frontend-warning").hidden = !mismatch;
    $("frontend-warning").textContent = mismatch
      ? "Target or model mismatch. Commands are disabled for this frontend."
      : "";
  }
  const recovered =
    !imageConnected() && (snapshot.connections?.browser ?? snapshot.connected);
  latest = snapshot;
  statusFresh = true;
  if (recovered) reconnectImage();
  const driver = snapshot.driver || {};
  if (driver.descriptor) {
    const key = JSON.stringify(driver.descriptor);
    if (key !== descriptorKey) {
      buildDescriptor(driver.descriptor);
      descriptorKey = key;
    }
  }
  const presentations = driver.presentations || [];
  const catalogKey = JSON.stringify(
    presentations.map(({ id, title, explanation }) => ({
      id,
      title,
      explanation,
    })),
  );
  if (catalogKey !== presentationKey) {
    buildPresentations(presentations);
    presentationKey = catalogKey;
  }
  renderPresentation(driver, snapshot.connected);
  if (
    startingPresentation &&
    driver.busy &&
    driver.presentation?.status === "running"
  ) {
    startingPresentation = false;
    message("Presentation running…");
  }
  $("frame-count").textContent = `${snapshot.frames || 0} frames`;
  renderObservation(driver, snapshot.connected);
  fillFacts($("display-facts"), driver.display || []);
  fillFacts(
    $("identity-values"),
    Object.entries(driver.identity || {}).map(([label, value]) => ({
      label,
      value,
    })),
  );
  renderExecution(driver, snapshot.connected);
  renderFlow(driver, snapshot.connected);
  renderImage();
  renderConnection();
  updateAvailability();
  if (streamFailed && imageConnected() && Date.now() - lastStreamRetry > 5000) {
    reconnectImage();
  }
}

function reconnectImage() {
  // Status recovery is not image recovery. Establish a new read-only stream and
  // wait for its first load before making a live-image claim again.
  awaitingStream = true;
  streamFailed = false;
  lastStreamRetry = Date.now();
  $("browser-image").src = `/stream?reconnect=${lastStreamRetry}`;
}

function validStatus(snapshot) {
  const object = (value) =>
    value && typeof value === "object" && !Array.isArray(value);
  return (
    object(snapshot) &&
    typeof snapshot.connected === "boolean" &&
    object(snapshot.driver) &&
    (!snapshot.lifecycle ||
      (object(snapshot.lifecycle) &&
        typeof snapshot.lifecycle.id === "string" &&
        snapshot.lifecycle.id.length > 0 &&
        ["open", "ended"].includes(snapshot.lifecycle.status))) &&
    (!snapshot.connections ||
      (object(snapshot.connections) &&
        typeof snapshot.connections.browser === "boolean" &&
        typeof snapshot.connections.application === "boolean"))
  );
}

function viewerEnded(payload) {
  const lifecycle = payload?.lifecycle;
  if (
    !lifecycle ||
    typeof lifecycle.id !== "string" ||
    lifecycle.status !== "ended" ||
    (latest?.lifecycle?.id && latest.lifecycle.id !== lifecycle.id)
  )
    return;
  endedLifecycles.add(lifecycle.id);
  if (endedLifecycles.size > 16)
    endedLifecycles.delete(endedLifecycles.values().next().value);
  const driver = { ...latest?.driver };
  // The server proves this is its current run and a completed immutable report.
  // Closing can race a poll, so its final run may be unseen in the viewer.
  if (payload.lastResult?.runId) {
    // A terminal result proves completion, not the last step observed by a poll.
    driver.progress = {};
    driver.runId = payload.lastResult.runId;
    driver.activeRun = null;
    driver.finalization = null;
    driver.presentation = payload.lastResult.presentation || null;
    driver.paused = false;
    driver.lastResult = payload.lastResult;
    driver.execution = payload.lastResult.execution;
    driver.busy = false;
    renderExecution(driver, false);
  }
  latest = { ...latest, connected: false, lifecycle, driver };
  connectionIssue = null;
  lifecycleEvents?.close();
  lifecycleEvents = null;
  staleObservation();
}

function subscribeLifecycle() {
  if (lifecycleEvents) return;
  lifecycleEvents = new EventSource("/events");
  lifecycleEvents.addEventListener("open", () => {
    document.body.dataset.lifecycleEvents = "connected";
  });
  lifecycleEvents.addEventListener("viewer-ended", (event) => {
    try {
      viewerEnded(JSON.parse(event.data));
    } catch {
      /* Keep polling if an event is invalid. */
    }
  });
  // Older viewers can omit this channel. Status remains the source of availability.
}

// A newer settled read supersedes older ones, even when an older response was
// already decoded. Failure counts as settled so a late success cannot hide it.
function settleStatusRead(read) {
  if (read.controller.signal.aborted || read.sequence < lastSettledStatus)
    return false;
  lastSettledStatus = read.sequence;
  for (const other of pendingStatusReads)
    if (other.sequence < read.sequence) other.controller.abort();
  return true;
}

function statusIssue(reason) {
  if (latest?.lifecycle?.status === "ended") return;
  connectionIssue = {
    code: reason,
    since: connectionIssue?.since ?? Date.now(),
  };
  staleObservation();
  renderConnection();
}

async function refresh() {
  const requestedAt = performance.now();
  const [original, previousProbe] = pendingStatusReads;
  if (previousProbe) {
    // Keep the original read. Give successive probes longer to answer, even
    // when the server defers one while an abandoned observation settles.
    original.probeWindow *= 2;
    previousProbe.controller.abort();
    pendingStatusReads.delete(previousProbe);
  }
  const read = {
    sequence: ++statusSequence,
    controller: new AbortController(),
    probeWindow: STATUS_TIMEOUT_MS,
    retryAt: requestedAt + (original?.probeWindow ?? STATUS_TIMEOUT_MS),
  };
  pendingStatusReads.add(read);
  $("check-connection").disabled = true;
  // A slow read is not abandoned: a healthy adapter may still answer. Until a
  // newer status settles, retained state is stale and commands stay disabled.
  const timeout = setTimeout(() => {
    if (pendingStatusReads.has(read) && lastSettledStatus < read.sequence)
      statusIssue("status_timeout");
  }, STATUS_TIMEOUT_MS);
  let snapshot;
  let reason;
  try {
    const response = await fetch("/status", {
      cache: "no-store",
      signal: read.controller.signal,
      ...(original && { headers: { "X-Daedlo-Status-Probe": "1" } }),
    });
    if (original && response.status === 204) {
      // The server is still observing for older reads; probe again later.
      original.retryAt = performance.now() + STATUS_TIMEOUT_MS;
      return;
    }
    if (!response.ok) throw Error("Status request failed");
    try {
      snapshot = await response.json();
    } catch {
      reason = "status_invalid";
    }
    if (!reason && !validStatus(snapshot)) reason = "status_invalid";
  } catch {
    reason = "status_transport";
  } finally {
    clearTimeout(timeout);
    pendingStatusReads.delete(read);
  }
  if (!settleStatusRead(read)) return renderConnection();
  if (!reason) {
    const id = snapshot.lifecycle?.id;
    // A final lifecycle event wins over any already-running open status read.
    if (
      endedLifecycles.has(id) ||
      (latest?.lifecycle?.status === "ended" && !id)
    )
      return renderConnection();
    if (snapshot.lifecycle?.status === "ended") {
      // Status and SSE may arrive in either order. Use the same captured
      // terminal proof before closing the event stream; driver can still be
      // an older observation that began before the viewer closed.
      viewerEnded(snapshot.terminal || { lifecycle: snapshot.lifecycle });
      return renderConnection();
    }
    const previous = latest;
    connectionIssue = null;
    try {
      clearTimeout(stopExpiryTimer);
      stopExpiresAt = requestedAt + STATUS_TIMEOUT_MS;
      render(snapshot);
      if (currentStopRunId()) {
        stopExpiryTimer = setTimeout(
          () => {
            stopExpiresAt = 0;
            $("stop").disabled = true;
          },
          Math.max(0, stopExpiresAt - performance.now()),
        );
      }
      subscribeLifecycle();
    } catch {
      latest = previous;
      reason = "render_failed";
    }
  }
  if (reason) statusIssue(reason);
  renderConnection();
}

$("check-connection").addEventListener("click", () => void refresh());
$("disconnect-chrome").addEventListener("click", async () => {
  if (!latest?.canDisconnect || !statusFresh || disconnectPending) return;
  disconnectPending = true;
  renderConnection();
  try {
    await mutate("/control", {
      action: "disconnect",
      value: latest.lifecycle.id,
    });
  } catch (error) {
    message(error.message, true);
  } finally {
    disconnectPending = false;
    renderConnection();
  }
});

for (const action of ["pause", "resume"])
  $("" + action).addEventListener("click", async () => {
    try {
      await mutate("/control", { action });
      await refresh();
    } catch (error) {
      message(error.message, true);
    }
  });
$("stop").addEventListener("click", async () => {
  const runId = currentStopRunId();
  if (!runId) return;
  try {
    await mutate("/control", { action: "stop", runId });
  } catch (error) {
    message(error.message, true);
  } finally {
    await refresh();
  }
});
$("advance").addEventListener("click", async () => {
  const presentation = latest?.driver?.presentation;
  if (
    advancePending ||
    !latest?.connected ||
    latest.driver.paused ||
    currentFinalization(latest.driver) ||
    presentation?.status !== "running" ||
    presentation?.phase !== "holding"
  )
    return;
  const stageId = presentation.stageId;
  advancePending = true;
  updateAvailability();
  try {
    await mutate("/control", { action: "advance", value: stageId });
    message("");
  } catch (error) {
    message(error.message, true);
  } finally {
    await refresh();
    advancePending = false;
    updateAvailability();
  }
});
$("speed").addEventListener("change", async () => {
  try {
    await mutate("/control", { action: "speed", value: $("speed").value });
  } catch (error) {
    message(error.message, true);
  }
  await refresh();
});
$("browser-image").addEventListener("error", () => {
  streamFailed = true;
  awaitingStream = false;
  renderImage();
  renderConnection();
});
$("browser-image").addEventListener("load", () => {
  streamFailed = false;
  awaitingStream = false;
  renderImage();
  renderConnection();
});
function poll() {
  // A missing response can be recovered without discarding a healthy slow
  // one: probe only after the newest pending read has had its window.
  const newest = Array.from(pendingStatusReads).at(-1);
  if (
    latest?.lifecycle?.status !== "ended" &&
    (!newest || performance.now() >= newest.retryAt)
  )
    void refresh();
  setTimeout(poll, 500);
}
subscribeLifecycle();
void poll();
