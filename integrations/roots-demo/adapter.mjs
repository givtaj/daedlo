// Reads the hosted Roots demo through its visible pages and performs the
// guarded clicks. The Rust model decides what is allowed and what results mean.
import { setTimeout as delay } from "node:timers/promises";

export const origin = "https://platform-dev.givtaj.workers.dev";
const waitTimeout = 15_000;
const saveTimeout = 20_000;
const quick = { timeout: 1_000 };
// A saved experience can take a moment to show on a fresh page.
const readAttempts = 4;
const readInterval = 1_500;

const visible = (locator) => locator.filter({ visible: true });
const button = (scope, name) =>
  visible(scope.getByRole("button", { name, exact: true }));
const noteField = (page) =>
  visible(page.getByRole("textbox", { name: "How was it?", exact: true }));
const experiences = (page, date) =>
  page.getByRole("region", { name: `Experiences on ${date}`, exact: true });

// The new banner stays mounted across Today and Journal. Roots replaces it
// when the customer changes. Read the actual address from the read-only
// Profile field in a separate tab, leaving the working tab's draft untouched.
const demoByPage = new WeakMap();
const banner = (page) =>
  visible(
    page.getByRole("complementary", { name: "Demo account", exact: true }),
  );
const temporary = (page) =>
  visible(page.getByText("Temporary account · sample data", { exact: true }));

async function demoProfile(page) {
  const marker = banner(page);
  if ((await marker.count()) !== 1 || (await temporary(page).count()) !== 1)
    return null;
  const previous = demoByPage.get(page);
  if (
    previous &&
    (await previous.node
      .evaluate((node) => node.isConnected)
      .catch(() => false))
  )
    return previous.account;
  await previous?.node.dispose().catch(() => {});
  demoByPage.delete(page);
  const node = await marker.elementHandle(quick);
  const tab = await page.context().newPage();
  try {
    await tab.goto(origin + "/", { timeout: waitTimeout });
    await banner(tab).waitFor(quick);
    await temporary(tab).waitFor(quick);
    await button(
      tab.getByRole("navigation", { name: "Main navigation" }),
      "Profile",
    ).click(quick);
    const email = visible(tab.getByLabel("Email", { exact: true }));
    await email.waitFor(quick);
    if (await email.isEditable(quick)) return null;
    const account = await email.inputValue(quick);
    if (!/^demo-[a-f0-9]{16}@demo\.roots\.invalid$/.test(account)) return null;
    if (!(await node.evaluate((element) => element.isConnected))) return null;
    demoByPage.set(page, { node, account });
    return account;
  } finally {
    if (!demoByPage.has(page)) await node.dispose().catch(() => {});
    await tab.close().catch(() => {});
  }
}

// Calendar days are named like "2026-12-14, 1 experience".
function parseDay(name) {
  const match = /^(\d{4}-\d{2}-\d{2}), (\d+) experiences?$/.exec(name ?? "");
  return match ? { date: match[1], count: Number(match[2]) } : null;
}

export async function readFacts(page) {
  const statuses = (
    await visible(page.getByRole("status")).allInnerTexts()
  ).map((text) => text.trim());
  const draft = statuses
    .map((text) =>
      /^(?:Unsaved draft · Will save to|Saving experience for) (\d{4}-\d{2}-\d{2})$/.exec(
        text,
      ),
    )
    .find(Boolean);
  const shown = async (locator) => (await locator.count()) > 0;
  const signedIn = visible(
    page.getByRole("paragraph").filter({ hasText: /^Signed in as / }),
  );
  const pressed = visible(
    page
      .getByRole("group", { name: /^Calendar / })
      .getByRole("button", { pressed: true }),
  );
  const note = noteField(page);
  const form = (await note.count()) === 1;
  const signedInCount = await signedIn.count();
  const classic =
    signedInCount === 1 &&
    (await shown(
      visible(
        banner(page).getByText("You are exploring a demo.", { exact: true }),
      ),
    ));
  const account =
    signedInCount === 1
      ? (await signedIn.innerText(quick)).replace(/^Signed in as\s*/, "")
      : signedInCount === 0
        ? await demoProfile(page).catch(() => null)
        : null;
  return {
    bot_check:
      (await shown(visible(page.getByText(/verify you are human/i)))) ||
      page
        .frames()
        .some((frame) =>
          frame.url().startsWith("https://challenges.cloudflare.com/"),
        ),
    try_demo: await shown(button(page, "Try the demo")),
    demo_busy: await shown(
      visible(page.getByText(/^Lots of people are trying the demo\./)),
    ),
    account,
    demo_banner: classic || (signedInCount === 0 && Boolean(account)),
    journal: await shown(
      visible(
        page.getByRole("region", { name: "Smoking Journal", exact: true }),
      ),
    ),
    loading: statuses.some((text) =>
      /^Loading your (journal|calendar)…$/.test(text),
    ),
    selected_day:
      (await pressed.count()) === 1
        ? parseDay(await pressed.getAttribute("aria-label", quick))
        : null,
    log_button: await shown(button(page, "Log experience")),
    form,
    saving: await shown(button(page, "Saving experience…")),
    target_date: draft?.[1] ?? null,
    note: form ? await note.inputValue(quick) : null,
    saved_status: statuses.includes("Experience saved."),
    note_error: await shown(
      visible(page.getByText("Enter your experience notes.", { exact: true })),
    ),
    form_alert: await shown(
      visible(
        page
          .getByRole("alert")
          .filter({ hasText: /^Check the highlighted fields\.$/ }),
      ),
    ),
  };
}

// Waits for a page condition. On timeout it returns and the model decides.
async function until(page, ready, timeout = waitTimeout) {
  const deadline = Date.now() + timeout;
  for (;;) {
    // A page in mid-change can fail one read; the next read decides.
    const facts = await readFacts(page).catch(() => null);
    if (facts && ready(facts)) return true;
    if (Date.now() > deadline) return false;
    await delay(100);
  }
}

// Roots draws its page after the browser's load event. It has drawn once it
// shows Try the demo, a signed-in account or a bot check. The CLI waits for
// this through the project's ready check before the first observation.
export async function waitUntilDrawn(page, { signal } = {}) {
  const drawn = await until(
    page,
    (facts) =>
      signal?.aborted || facts.bot_check || facts.try_demo || facts.account,
  );
  if (!drawn) throw Error("Roots did not show Try the demo or an account.");
}

const journalReady = (facts) =>
  facts.journal && !facts.loading && facts.selected_day && facts.log_button;

async function countMatches(region, note) {
  let matches = 0;
  for (const article of await region.getByRole("article").all()) {
    const paragraphs = await article.getByRole("paragraph").allTextContents();
    if (paragraphs.includes(note)) matches++;
  }
  return matches;
}

// Opens Roots in a new tab of the same signed-in browser, opens the journal on
// `date` and reads that day's count and the experiences whose note is `note`.
export async function readJournalDay(context, date, note, expectedAccount) {
  if (!expectedAccount?.endsWith("@demo.roots.invalid")) return null;
  const sameDemo = (f) => f.demo_banner && f.account === expectedAccount;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Invalid journal date.");
  const tab = await context.newPage();
  try {
    await tab.goto(origin + "/", { timeout: waitTimeout });
    if (
      !(await until(tab, (f) => f.account || f.try_demo)) ||
      !sameDemo(await readFacts(tab))
    )
      return null;
    await button(
      tab.getByRole("navigation", { name: "Main navigation" }),
      "Smoking Journal",
    ).click({ timeout: waitTimeout });
    if (!(await until(tab, journalReady))) return null;
    const day = visible(
      tab.getByRole("button", {
        name: new RegExp(`^${date}, \\d+ experiences?$`),
      }),
    );
    if ((await day.getAttribute("aria-pressed", quick)) !== "true") {
      await day.click(quick);
      if (!(await until(tab, (f) => f.selected_day?.date === date)))
        return null;
    }
    if (!sameDemo(await readFacts(tab))) return null;
    return {
      count: parseDay(await day.getAttribute("aria-label", quick))?.count,
      matches: await countMatches(experiences(tab, date), note),
    };
  } finally {
    await tab.close().catch(() => {});
  }
}

export function createAdapter(page, context = page.context()) {
  // The write this run attempted: "demo" (Try the demo) or "experience".
  let write = null;
  let demoStarted = false;
  let readback = null;
  const go = async (x, control, ready, timeout) => {
    await x.click(control);
    await until(page, ready, timeout);
  };
  return {
    model: { id: "roots_demo_journal", version: "1" },
    beginRun() {
      write = null;
      demoStarted = false;
      readback = null;
    },
    async observe() {
      const facts = await readFacts(page);
      return {
        connected: true,
        session: facts.account ?? "signed-out",
        facts,
      };
    },
    handlers: {
      start_demo: async (_, x) => {
        write = "demo";
        await go(
          x,
          button(page, "Try the demo"),
          (f) => f.demo_banner && f.account,
        );
      },
      open_journal: (_, x) =>
        go(
          x,
          button(
            page.getByRole("navigation", { name: "Main navigation" }),
            "Smoking Journal",
          ),
          journalReady,
        ),
      log_experience: (_, x) =>
        go(x, button(page, "Log experience"), (f) => f.form),
      // One guarded fill: typing a 4,000-character note key by key would take minutes.
      fill_note: ({ note }, x) =>
        x.fill(noteField(page), note, { instant: true }),
      save: async (_, x) => {
        write = "experience";
        await go(
          x,
          button(page, "Save experience"),
          (f) => !f.saving && (f.saved_status || f.note_error || f.form_alert),
          saveTimeout,
        );
      },
      cancel: (_, x) =>
        go(x, button(page, "Cancel"), (f) => f.log_button && !f.form),
      sign_out: (_, x) => go(x, button(page, "Sign out"), (f) => f.try_demo),
    },
    // After a save, compare the page with a fresh tab, retrying while the fresh
    // tab does not show what the page shows yet.
    async evidence(command, before, after) {
      if (write === "demo")
        demoStarted = Boolean(after.facts.demo_banner && after.facts.account);
      if (command !== "save" || write !== "experience") return {};
      const date = before.facts.target_date;
      const note = before.facts.note ?? "";
      const countBefore = before.facts.selected_day?.count;
      if (!date || !Number.isInteger(countBefore)) return {};
      const shown = after.facts.selected_day;
      const pageCount = shown?.date === date ? shown.count : null;
      const pageMatches = await countMatches(experiences(page, date), note);
      let reload = null;
      let reads = 0;
      while (reads < readAttempts) {
        if (reads++) await delay(readInterval);
        reload = await readJournalDay(
          context,
          date,
          note,
          before.facts.account,
        ).catch(() => null);
        if (reload?.count === pageCount && reload.matches === pageMatches)
          break;
      }
      readback = {
        countBefore,
        pageCount,
        pageMatches,
        reloadCount: reload?.count ?? null,
        reloadMatches: reload?.matches ?? null,
        reads,
      };
      return {
        page_matches: pageMatches,
        reload_count: readback.reloadCount,
        reload_matches: readback.reloadMatches,
      };
    },
    // Try the demo creates an account: the page shows it or not. For a saved
    // experience, the fresh tab decides.
    effectStatus() {
      const effect = (id, label, status) => ({
        status,
        operations: [{ id, label, status }],
      });
      if (write === "demo")
        return effect(
          "demo-account",
          "Demo account",
          demoStarted ? "saved" : "uncertain",
        );
      if (write !== "experience") return { status: "not_attempted" };
      const r = readback;
      const experience = (status) =>
        effect("experience", "Journal experience", status);
      if (r?.reloadCount === r?.countBefore + 1 && r.reloadMatches === 1)
        return experience("saved");
      if (
        r?.pageCount === r?.countBefore &&
        r.pageMatches === 0 &&
        r.reloadCount === r.countBefore &&
        r.reloadMatches === 0
      )
        return experience("rejected");
      return experience("uncertain");
    },
    lastReadback: () => readback,
  };
}
