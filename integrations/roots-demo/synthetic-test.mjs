// Offline checks for the Roots demo integration. A small page with the same
// labels as Roots answers every request; nothing reaches the live site.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { createDriverSession } from "../../packages/runtime/src/index.mjs";
import {
  createAdapter,
  origin,
  readFacts,
  readJournalDay,
  waitUntilDrawn,
} from "./adapter.mjs";
import { enginePath, runCheck, runChecks } from "./project.mjs";

const appPage = `<!doctype html><html><head><title>Roots</title></head><body><main>
<h1>Roots</h1>
<nav aria-label="Main navigation"><button type="button">Today</button><button type="button">Smoking Journal</button></nav>
<div id="view"></div></main>
<script>
let state, screen = "today", draft = null, saving = false, errors = false, busy = false, flash = "", selected;
const view = document.getElementById("view");
const esc = (text) => text.replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
async function load() {
  state = await (await fetch("/fixture/state")).json();
  selected = state.today;
  render();
}
function render() {
  const status = flash ? '<p role="status">' + flash + "</p>" : "";
  if (!state.account) {
    view.innerHTML = status + '<section aria-labelledby="d"><h3 id="d">No invite? Try the demo</h3>' +
      (busy ? "<p>Lots of people are trying the demo. Wait 5 seconds, then try again.</p>" : "") +
      '<button type="button" id="try">Try the demo</button></section>';
    return;
  }
  const header = '<aside aria-label="Demo account"><p><strong>You are exploring a demo.</strong> Sample data.</p></aside>' +
    "<p>Signed in as <strong>" + esc(state.account) + '</strong></p><button type="button" id="signout">Sign out</button>';
  const title = screen === "today" ? "Today" : "Smoking Journal";
  let body = "";
  if (screen === "loading") body = '<p role="status">Loading your journal…</p>';
  if (screen === "journal") {
    const [year, month] = state.today.split("-");
    const days = new Date(Date.UTC(+year, +month, 0)).getUTCDate();
    let calendar = "";
    for (let day = 1; day <= days; day++) {
      const date = year + "-" + month + "-" + String(day).padStart(2, "0");
      const count = state.entries.filter((entry) => entry.date === date).length;
      calendar += '<button type="button" data-date="' + date + '" aria-label="' + date + ", " + count +
        (count === 1 ? " experience" : " experiences") + '" aria-pressed="' + (date === selected) + '">' + day + "</button>";
    }
    const disabled = saving ? " disabled" : "";
    const form = draft === null ? '<button type="button" id="log">Log experience</button>' :
      '<form novalidate><h3>Log experience</h3><p role="status">' +
      (saving ? "Saving experience for " : "Unsaved draft · Will save to ") + selected + "</p>" +
      '<label for="notes">How was it?</label><textarea id="notes"' + disabled + ">" + esc(draft) + "</textarea>" +
      "<p>Required, 1–4000 characters.</p>" +
      (errors ? '<p>Enter your experience notes.</p><div role="alert">Check the highlighted fields.</div>' : "") +
      '<button type="button" id="save"' + disabled + ">" + (saving ? "Saving experience…" : "Save experience") + "</button>" +
      '<button type="button" id="cancel"' + disabled + ">Cancel</button></form>";
    const list = state.entries.filter((entry) => entry.date === selected).map((entry) =>
      "<article><h5>Strain not specified</h5><time>" + entry.date + "</time><p>" + esc(entry.note) + "</p><p>Unrated</p></article>").join("");
    body = '<div role="group" aria-label="Calendar ' + year + "-" + month + '">' + calendar + "</div>" + form + status +
      '<section aria-labelledby="l"><h3 id="l">Experiences on ' + selected + "</h3>" + (list || "<p>No experiences yet for this day.</p>") + "</section>";
  }
  view.innerHTML = '<section aria-labelledby="h"><h2 id="h">' + title + "</h2>" + header + body + "</section>";
}
view.addEventListener("input", (event) => { if (event.target.id === "notes") draft = event.target.value; });
view.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  flash = "";
  if (button.id === "try") {
    busy = !(await fetch("/fixture/demo", { method: "POST" })).ok;
    screen = "today";
    await load();
  } else if (button.id === "signout") {
    await fetch("/fixture/signout", { method: "POST" });
    draft = null;
    flash = "You have signed out.";
    await load();
  } else if (button.id === "log" || button.id === "cancel") {
    draft = button.id === "log" ? "" : null;
    errors = false;
    render();
  } else if (button.id === "save") {
    errors = !draft;
    if (errors) return render();
    saving = true;
    render();
    const response = await fetch("/fixture/experiences", { method: "POST", body: JSON.stringify({ date: selected, note: draft }) });
    state.entries.push(await response.json());
    saving = false;
    draft = null;
    flash = "Experience saved.";
    render();
  } else if (button.dataset.date) {
    selected = button.dataset.date;
    render();
  }
});
document.querySelector("nav").addEventListener("click", (event) => {
  if (event.target.textContent !== "Smoking Journal") return;
  screen = "loading";
  render();
  setTimeout(() => { screen = "journal"; render(); }, 150);
});
load();
</script></body></html>`;

const botPage =
  "<!doctype html><html><body><main><h1>Just a moment...</h1>" +
  "<p>Verify you are human by completing the action below.</p></main></body></html>";

// Answers the fixture page's own requests. `duplicate` stores each save twice;
// `staleReads` serves the list from before a save to that many later loads;
// `busyDemos` turns that many Try the demo clicks away.
function createFixture({
  duplicate = false,
  staleReads = 0,
  botCheck = false,
  busyDemos = 0,
} = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const fixture = { demos: 0, writes: 0 };
  let account = null;
  let entries = [];
  let before = [];
  let staleLeft = 0;
  fixture.handle = async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (url.origin !== origin) return route.abort();
    switch (request.method() + " " + url.pathname) {
      case "GET /":
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: botCheck ? botPage : appPage,
        });
      case "GET /fixture/state": {
        const shown = staleLeft > 0 ? before : entries;
        staleLeft--;
        return json({ account, entries: shown, today });
      }
      case "POST /fixture/demo":
        if (busyDemos-- > 0) return route.fulfill({ status: 429 });
        fixture.demos++;
        account = `demo-${fixture.demos}@demo.roots.invalid`;
        entries = [{ date: today, note: "Sample experience" }];
        return json({ account });
      case "POST /fixture/signout":
        account = null;
        return json({});
      case "POST /fixture/experiences": {
        const record = request.postDataJSON();
        fixture.writes++;
        before = entries;
        staleLeft = staleReads;
        entries = [...entries, record, ...(duplicate ? [record] : [])];
        await delay(200);
        return json(record);
      }
      default:
        return route.abort();
    }
  };
  return fixture;
}

// Anything the routes do not answer fails at this proxy instead of reaching
// the real site. No request should even try.
let escaped = 0;
const offline = createServer((socket) => {
  escaped++;
  socket.destroy();
});
offline.listen(0, "127.0.0.1");
await once(offline, "listening");
const browser = await chromium.launch({
  proxy: { server: "http://127.0.0.1:" + offline.address().port },
});

async function withFixture(options, exercise) {
  const fixture = createFixture(options);
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1100, height: 780 },
  });
  let session;
  try {
    await context.route("**/*", fixture.handle);
    const page = await context.newPage();
    await page.goto(origin + "/");
    // The CLI runs the project's ready check here.
    await waitUntilDrawn(page);
    const adapter = createAdapter(page, context);
    session = await createDriverSession({
      page,
      context,
      enginePath,
      adapter,
      pageEvidence: true,
    });
    await exercise({ session, adapter, page, context, fixture });
  } finally {
    try {
      await session?.close();
    } finally {
      await context.close();
    }
  }
}

const note = () => "Daedlo check " + new Date().toISOString();
const kinds = ({ result }) => [result.outcome?.kind, result.effect.status];

try {
  await withFixture({}, async ({ fixture, ...run }) => {
    const summary = await runChecks(run);
    assert.deepEqual(
      summary.map((entry) => [entry.name, entry.problems]),
      [
        ["saved", []],
        ["validation", []],
        ["refused", []],
      ],
    );
    assert.equal(fixture.demos, 3, "Each check starts its own demo account");
    const refused = run.session
      .report()
      .completedRunIds.map((runId) => run.session.report({ runId }).lastResult)
      .filter((result) => result.command === "save")
      .at(-1);
    assert.equal(refused.error_code, "note_too_long");
    assert.match(refused.page.text, /Log experience/);
    assert.doesNotMatch(
      refused.page.text,
      /xxxxxxxxxx/,
      "The typed note stays out of the page text",
    );
    assert.equal(fixture.writes, 1, "Only the saved check writes");
    assert.deepEqual(
      summary.map(({ readback }) => [
        readback.countBefore,
        readback.reloadCount,
      ]),
      [
        [1, 2],
        [1, 1],
        [1, 1],
      ],
    );
  });
  console.log("PASS saved, Roots validation and Daedlo refusal, one demo each");

  await withFixture({}, async ({ page, context }) => {
    const shell =
      '<nav aria-label="Main navigation"><button onclick="document.querySelector(\'label\').hidden=false">Profile</button></nav>' +
      '<aside aria-label="Demo account" data-roots-demo="true">Demo · 1h 57m left</aside>' +
      "<p>Temporary account · sample data</p>";
    let address = "demo-1234567890abcdef@demo.roots.invalid";
    await context.route(origin + "/", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body:
          shell +
          '<label hidden>Email<input type="email" readonly value="' +
          address +
          '"></label>',
      }),
    );
    await page.setContent(shell);
    const first = await readFacts(page);
    assert.equal(first.demo_banner, true);
    assert.equal(first.account, address);
    address = "demo-abcdef1234567890@demo.roots.invalid";
    await page.setContent(shell);
    assert.equal((await readFacts(page)).account, address);
    assert.equal(
      await readJournalDay(context, "2026-12-14", "sample", first.account),
      null,
    );
    address = "person@example.test";
    await page.setContent(shell);
    const ordinary = await readFacts(page);
    assert.equal(ordinary.account, null);
    assert.equal(ordinary.demo_banner, false);
    assert.equal(context.pages().length, 1);
  });
  console.log(
    "PASS countdown banner, demo identity, changed account and ordinary account refusal",
  );

  await withFixture({ staleReads: 2 }, async (run) => {
    const check = await runCheck(run, note());
    assert.deepEqual(kinds(check), ["success", "saved"]);
    assert.equal(check.readback.reads, 3);
  });
  console.log("PASS a lagging journal is confirmed on a later read");

  for (const [name, options] of [
    ["a duplicate", { duplicate: true }],
    ["a journal that never catches up", { staleReads: Infinity }],
  ]) {
    await withFixture(options, async (run) => {
      const check = await runCheck(run, note());
      assert.deepEqual(kinds(check), ["unknown", "uncertain"], name);
      assert.equal(check.readback.reads, 4, name);
      assert.equal(run.fixture.writes, 1, name);
    });
    console.log(`PASS ${name} gives unknown`);
  }

  await withFixture({ busyDemos: 1 }, async (run) => {
    const check = await runCheck(run, note());
    assert.deepEqual(kinds(check), ["success", "saved"]);
    assert.equal(check.demoTries, 2);
    assert.equal(run.fixture.demos, 1);
    const demoRuns = run.session
      .report()
      .completedRunIds.map((runId) => run.session.report({ runId }).lastResult)
      .filter((result) => result.command === "start_demo");
    assert.deepEqual(
      demoRuns.map((result) => [result.outcome.kind, result.effect.status]),
      [
        ["recoverable_error", "uncertain"],
        ["success", "saved"],
      ],
    );
    // The step that did not pass keeps what Roots said, and a screenshot.
    assert.equal(demoRuns[0].passed, false);
    assert.match(demoRuns[0].page.text, /Lots of people are trying the demo\./);
    assert.equal(demoRuns[0].page.screenshot, true);
    assert.equal(demoRuns[1].page, undefined);
  });
  console.log("PASS a busy demo start is tried again as Roots asks");

  await withFixture({ botCheck: true }, async ({ session, fixture }) => {
    const { revision, state } = await session.snapshot();
    assert.equal(state.id, "bot_check");
    const result = await session.execute("start_demo", {}, revision);
    assert.equal(result.execution, "rejected");
    assert.equal(result.error_code, "bot_check");
    assert.equal(result.effect.status, "not_attempted");
    assert.equal(fixture.demos, 0);
  });
  console.log("PASS a bot check stops Daedlo before any click");
  assert.equal(escaped, 0, "A request tried to leave the fixture");
  console.log("PASS no request left the fixture");
} finally {
  await browser.close();
  offline.close();
}
