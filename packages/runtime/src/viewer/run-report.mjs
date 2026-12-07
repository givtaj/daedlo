const executionStates = ["completed", "stopped", "rejected", "failed"];
const outcomeKinds = ["success", "validation", "recoverable_error", "unknown"];
const effectStates = ["saved", "uncertain", "rejected", "not_attempted"];
const eventTypes = [
  "run_started",
  "effect_started",
  "effect_finished",
  "verified",
  "run_completed",
  "run_finished",
  "finalization_pending",
  "finalization_stalled",
  "finalization_settled",
  "cleanup_failed",
  "paused",
  "resumed",
  "stop_requested",
  "presentation_stage",
  "presentation_hold",
  "presentation_advanced",
  "presentation_finished",
];

function escapeText(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function label(value) {
  if (typeof value !== "string") return "";
  return escapeText(value.length > 512 ? value.slice(0, 511) + "…" : value);
}

function words(value) {
  return value[0].toUpperCase() + value.slice(1).replaceAll("_", " ");
}

function status(value, allowed) {
  return allowed.includes(value) ? words(value) : "Unavailable";
}

function isTimestamp(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}

function timestamp(value) {
  if (!isTimestamp(value)) return "";
  return `<time datetime="${value}">${value.slice(0, 10)} · ${value.slice(11, 23)} UTC</time>`;
}

function card(title, value, detail = "", tone = "") {
  return `<div class="card ${tone}"><dt>${title}</dt><dd>${value}</dd>${detail ? `<dd class="detail">${detail}</dd>` : ""}</div>`;
}

function matchesEventRange(report) {
  const { events, eventRange: range, runId } = report;
  return (
    Array.isArray(events) &&
    events.length > 0 &&
    events.length <= 200 &&
    Number.isSafeInteger(range?.first) &&
    range.first > 0 &&
    range.first <= range.retainedFirst &&
    range.retainedFirst === events[0]?.sequence &&
    range.last === events.at(-1)?.sequence &&
    range.truncated === range.first < range.retainedFirst &&
    events.every(
      (event, index) =>
        event?.runId === runId &&
        Number.isSafeInteger(event.sequence) &&
        (!index || event.sequence > events[index - 1].sequence),
    )
  );
}

function coverageText(events, range) {
  return range.truncated
    ? `Earlier events were truncated. This run began at #${range.first}. The first retained event is #${range.retainedFirst}.`
    : `${events.length} recorded ${events.length === 1 ? "event" : "events"}.`;
}

function verifiedCommands(events) {
  const rows = events
    .filter(
      (event) =>
        event.type === "verified" &&
        typeof event.command === "string" &&
        event.command,
    )
    .map(
      (event) =>
        `<li><div>${label(words(event.command))}</div><strong>${status(event.outcome, outcomeKinds)}</strong></li>`,
    );
  return rows.length
    ? `<section><h2>Verified commands</h2><ol class="verified">${rows.join("")}</ol></section>`
    : "";
}

function timeline(events) {
  const rows = events.map((event) => {
    const sequence = Number.isSafeInteger(event.sequence)
      ? event.sequence
      : "—";
    const name = eventTypes.includes(event.type)
      ? words(event.type)
      : "Unrecognized event";
    const phase = ["effect_evidence", "run_cleanup"].includes(event.phase)
      ? words(event.phase)
      : "";
    const detail = [
      label(event.command),
      phase,
      outcomeKinds.includes(event.outcome) ? words(event.outcome) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return `<li><span class="sequence">#${sequence}</span><div><strong>${name}</strong>${detail ? `<small>${detail}</small>` : ""}</div>${timestamp(event.at)}</li>`;
  });
  return `<details><summary>Event timeline</summary><ol class="timeline">${rows.join("")}</ol></details>`;
}

const styles = `
:root {
  color-scheme: light;
  font:
    16px/1.5 Inter,
    system-ui,
    sans-serif;
  color: #1d292f;
  background: #f2f5f3;
}
* {
  box-sizing: border-box;
}
body {
  margin: 0;
}
header {
  background: #152e2c;
  color: white;
}
header div,
main {
  max-width: 60rem;
  margin: auto;
  padding: 1.6rem clamp(1rem, 4vw, 2.4rem);
}
header span {
  color: #c3dfd8;
  margin-left: 0.75rem;
}
main {
  padding-bottom: 3rem;
}
h1 {
  font-size: clamp(1.7rem, 5vw, 2.5rem);
  margin: 0.1rem 0;
}
h2 {
  font-size: 1.25rem;
  margin: 1.8rem 0 0.45rem;
}
h1,
.meta,
dd,
li {
  overflow-wrap: anywhere;
}
.meta,
.coverage,
small,
time,
.sequence {
  color: #425d59;
}
.meta {
  margin: 0.35rem 0;
}
.meta code {
  font-size: 0.9em;
}
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(12rem, 100%), 1fr));
  gap: 0.75rem;
}
.card,
ol,
ul {
  border: 1px solid #cddbd6;
  border-radius: 0.65rem;
  background: white;
}
.card {
  padding: 1rem;
  border-top: 3px solid #677e77;
}
.good {
  border-top-color: #15785f;
}
.warning {
  border-top-color: #a66816;
}
.error {
  border-top-color: #a94343;
}
dt,
small,
time,
.sequence {
  font-size: 0.85rem;
}
dd {
  font-size: 1.15rem;
  font-weight: 650;
  margin: 0.3rem 0 0;
}
.detail {
  font-size: 0.91rem;
  font-weight: 400;
}
ol,
ul {
  list-style: none;
  padding: 0;
  overflow: hidden;
}
li {
  display: flex;
  align-items: baseline;
  gap: 1rem;
  padding: 0.7rem 1rem;
}
li + li {
  border-top: 1px solid #e0e8e4;
}
li div {
  flex: 1;
  min-width: 0;
}
small {
  display: block;
}
details {
  margin-top: 1.75rem;
}
summary {
  cursor: pointer;
  font-weight: 650;
}
summary:focus-visible {
  outline: 2px solid #15785f;
  outline-offset: 3px;
}
.verified {
  max-width: 40rem;
}
@media (max-width: 40rem) {
  .timeline li {
    display: grid;
    grid-template-columns: 2.5rem 1fr;
    gap: 0.1rem 0.5rem;
  }
  li time {
    grid-column: 2;
  }
}
@media print {
  body {
    background: white;
  }
  header {
    color: #1d292f;
    background: white;
  }
  header span {
    color: #425d59;
  }
  li,
  .card {
    break-inside: avoid;
  }
}
`;

// Render only the public fields we present. Never serialize the entire receipt into markup.
export function renderRunReport(report) {
  const result = report?.lastResult;
  if (
    report?.format !== "browser-driver-report/1" ||
    Object.hasOwn(report, "completedRunIds") ||
    typeof report.runId !== "string" ||
    !/^[\w-]{1,128}$/.test(report.runId) ||
    result?.runId !== report.runId ||
    !executionStates.includes(result.execution) ||
    !isTimestamp(result.finishedAt) ||
    !matchesEventRange(report)
  ) {
    throw new TypeError(
      "Expected a completed-run report with matching run identities.",
    );
  }

  const effect = result.effect?.status;
  const outcome = result.outcome?.kind;
  const command = label(result.command);
  const heading = command
    ? label(words(result.command))
    : result.recipe
      ? "Unknown recipe"
      : "Unknown command";
  const cards = [
    card(
      "Execution",
      words(result.execution),
      label(result.error_code),
      result.execution === "completed" ? "" : "warning",
    ),
    card(
      "Application outcome",
      status(outcome, outcomeKinds),
      label(result.outcome?.label),
      outcome === "success" ? "good" : "",
    ),
    card(
      "Persistence",
      status(effect, effectStates),
      "",
      effect === "saved" ? "good" : effect === "uncertain" ? "warning" : "",
    ),
    card(
      "Cleanup",
      result.cleanupFailed ? "Incomplete" : "No cleanup failure reported",
      "",
      result.cleanupFailed ? "error" : "",
    ),
  ];
  const operations = Array.isArray(result.effect?.operations)
    ? result.effect.operations
        .slice(0, 16)
        .map(
          (op) =>
            `<li><div>${label(op?.label) || "Unnamed operation"}</div><strong>${status(op?.status, effectStates)}</strong></li>`,
        )
        .join("")
    : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${heading} · Daedlo run report</title><style>${styles}</style></head>
<body><header><div><strong>Daedlo</strong><span>Run report</span></div></header>
<main><h1>${heading}</h1><p class="meta">${result.recipe ? "Recipe" : "Command"}${command ? ` <code>${command}</code>` : ""} · Run <code>${escapeText(report.runId)}</code></p>
<p class="meta">Started ${timestamp(result.startedAt) || "—"}<br>Finished ${timestamp(result.finishedAt) || "—"}</p>
<h2>Result</h2><dl class="cards">${cards.join("")}</dl>
${operations ? `<section><h2>Persistence by operation</h2><ul>${operations}</ul></section>` : ""}
<p class="coverage">${coverageText(report.events, report.eventRange)}</p>
${verifiedCommands(report.events)}
${timeline(report.events)}</main></body></html>`;
}
