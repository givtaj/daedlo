import test from "node:test";
import assert from "node:assert/strict";
import { renderRunReport as render } from "../src/viewer/run-report.mjs";

function receipt() {
  const runId = "fixture-run-1";
  const at = "2026-12-07T10:00:00.000Z";
  return {
    format: "browser-driver-report/1",
    runId,
    lastResult: {
      runId,
      recipe: true,
      command: "save_example",
      execution: "stopped",
      effect: {
        status: "saved",
        operations: [{ label: "Note save", status: "saved" }],
      },
      cleanupFailed: true,
      startedAt: at,
      finishedAt: at,
    },
    events: [{ sequence: 17, at, runId, type: "verified", command: "save" }],
    eventRange: { first: 1, retainedFirst: 17, last: 17, truncated: true },
  };
}

test("a stopped run keeps its saved effect, missing outcome, incomplete cleanup and truncated timeline", () => {
  const html = render(receipt());
  for (const expected of [
    "<html",
    "fixture-run-1",
    "save_example",
    "Execution",
    "Stopped",
    "Application outcome",
    "Unavailable",
    "Persistence",
    "Saved",
    "Note save",
    "Cleanup",
    "Incomplete",
    "Earlier events were truncated",
    "17",
    "Verified",
    "save",
  ]) {
    assert.ok(
      html.includes(expected),
      `The HTML report must include ${expected}`,
    );
  }
});

test("only escaped public fields appear in the standalone page", () => {
  const r = receipt();
  const secret = "PRIVATE_PAYLOAD_SENTINEL";
  r.identity = { app: secret };
  r.resources = [{ label: secret }];
  r.lastResult.params = { text: secret };
  r.lastResult.error = secret;
  r.lastResult.outcome = {
    kind: "success",
    label: "<b>One row & retained</b>",
  };
  r.lastResult.effect.operations[0].id = secret;
  r.events[0].detail = secret;
  const html = render(r);
  assert.match(html, /&lt;b&gt;One row &amp; retained&lt;\/b&gt;/);
  assert.ok(!html.includes(secret));
  assert.doesNotMatch(html, /<script\b|\s(?:src|href)\s*=/i);
});

test("absent or unfamiliar evidence never supplies a successful outcome", () => {
  const r = receipt();
  r.lastResult.execution = "rejected";
  r.lastResult.error_code = "recipe_disabled";
  delete r.lastResult.cleanupFailed;
  delete r.lastResult.effect;
  r.events[0].type = "run_finished";
  const html = render(r);
  assert.match(html, /recipe_disabled/);
  assert.match(html, /No cleanup failure reported/);
  assert.doesNotMatch(html, /Verified commands/);
  assert.doesNotMatch(html, /\bSaved\b|\bSuccess\b/);
});

test("session summaries, foreign results and events from another run are rejected", () => {
  const r = receipt();
  for (const invalid of [
    { ...r, format: "other/1" },
    { ...r, completedRunIds: [r.runId] },
    { ...r, lastResult: { ...r.lastResult, runId: "other" } },
    { ...r, events: [{ ...r.events[0], runId: "other" }] },
    { ...r, lastResult: { ...r.lastResult, execution: "running" } },
    null,
  ])
    assert.throws(() => render(invalid), /completed.run report/i);
});

test("a human-readable flow heading and verified commands precede the collapsed primitive timeline", () => {
  const r = receipt();
  const event = r.events[0];
  r.events = [
    { ...event, type: "effect_started", sequence: 17, command: "edit_draft" },
    {
      ...event,
      type: "verified",
      sequence: 18,
      command: "edit_draft",
      outcome: "success",
    },
    {
      ...event,
      type: "verified",
      sequence: 19,
      command: "save",
      outcome: "recoverable_error",
    },
  ];
  r.eventRange.last = 19;
  const html = render(r);
  assert.match(html, /<h1>Save example<\/h1>/);
  assert.match(html, /<code>save_example<\/code>/);
  const summary = html.split("<details")[0];
  assert.match(summary, /Verified commands/);
  assert.match(
    summary,
    /Edit draft[\s\S]*Success[\s\S]*Save[\s\S]*Recoverable error/,
  );
  assert.doesNotMatch(summary, /Effect started/);
  assert.match(
    html,
    /<details><summary>Event timeline<\/summary>[\s\S]*Effect started/,
  );
});

test("finalization time and the retained event range must identify a finished receipt", () => {
  const r = receipt();
  for (const invalid of [
    { ...r, lastResult: { ...r.lastResult, finishedAt: undefined } },
    { ...r, lastResult: { ...r.lastResult, finishedAt: "yesterday" } },
    {
      ...r,
      lastResult: { ...r.lastResult, finishedAt: "2026-02-31T00:00:00.000Z" },
    },
    { ...r, eventRange: undefined },
    { ...r, events: [] },
    { ...r, eventRange: { ...r.eventRange, last: 16 } },
    { ...r, eventRange: { ...r.eventRange, truncated: false } },
    { ...r, eventRange: { ...r.eventRange, retainedFirst: 18 } },
    { ...r, events: [r.events[0], r.events[0]] },
  ])
    assert.throws(() => render(invalid), /completed.run report/i);
});
