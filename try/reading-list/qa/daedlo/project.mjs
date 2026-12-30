// Connects the reading list to Daedlo: serves it, reads the page, acts on it
// and looks into the browser's storage. What it all means is decided in engine/.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const url = "http://127.0.0.1:4312";
const model = { id: "reading-list", version: "1" };

export async function createProject({ resources }) {
  const owned = await serveApp(resources);
  return {
    url,
    enginePath: path("target/debug/reading-list-engine"),
    ready: ({ page }) => page.getByText(/^\d+ books?$/).waitFor(),
    createAdapter,
    identity: { application: "reading-list" },
    frontend: {
      name: "Reading list",
      targetOrigin: url,
      model,
      evidenceLocation: "qa/daedlo/reports",
      ownership: {
        browser: "owned",
        context: "owned",
        application: owned ? "owned" : "attached",
      },
    },
  };
}

// Uses the README's command, or the server that already runs this same app.
async function serveApp(resources) {
  const source = await readFile(path("../../site/app.js"), "utf8");
  const serving = () =>
    fetch(`${url}/app.js`, { signal: AbortSignal.timeout(2000) })
      .then(async (response) => (await response.text()) === source)
      .catch(() => false);
  if (await serving()) {
    resources.attach(url, { label: "reading list already running" });
    return false;
  }
  const server = spawn(
    "python3",
    ["-m", "http.server", "4312", "--bind", "127.0.0.1", "--directory", path("../../site")],
    { stdio: "ignore" },
  );
  await once(server, "spawn");
  const running = () => server.exitCode === null && server.signalCode === null;
  resources.own(server, {
    label: "reading list server",
    close: async () => {
      if (!running()) return;
      server.kill();
      await once(server, "exit");
    },
  });
  for (let tries = 0; !(await serving()); tries++) {
    if (!running() || tries === 50)
      throw Error("The reading list did not start. Does another program use port 4312?");
    await wait(100);
  }
  return true;
}

function createAdapter({ page, context }) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const field = (name) => page.getByRole("textbox", { name, exact: true });

  // Read through the browser itself, not through the app's own page.
  const stored = async () => {
    const { origins } = await context.storageState();
    const items = origins.find(({ origin }) => origin === url)?.localStorage;
    return items?.find(({ name }) => name === "reading-list.v1")?.value ?? null;
  };
  let before, effect, checks, evidenceFile;

  return {
    model,
    beginRun({ runId }) {
      effect = "not_attempted";
      checks = [];
      evidenceFile = path(`reports/${runId}.evidence.json`);
    },
    observe: () =>
      page.evaluate(() => {
        const clean = (text) => text.replace(/\s+/g, " ").trim();
        const line = (item) =>
          [...item.childNodes]
            .filter((node) => node.nodeName !== "BUTTON")
            .map((node) => node.textContent)
            .join("");
        const dialog = document.querySelector("dialog");
        const book = Object.fromEntries(new FormData(dialog.querySelector("form")));
        return {
          connected: true,
          session: "throwaway-browser",
          facts: {
            count: document.querySelector("#count").textContent,
            shown: [...document.querySelectorAll("#books li")].map((item) => clean(line(item))),
            form: dialog.open
              ? { book, problem: dialog.querySelector(".problem").textContent }
              : null,
          },
        };
      }),
    handlers: {
      open_form: (_, x) => x.click(button("Add a book")),
      async fill_form({ title, author, status }, x) {
        await x.fill(field("Title"), title);
        await x.fill(field("Author"), author);
        await x.click(page.getByRole("radio", { name: status, exact: true }));
      },
      async save_book(_, x) {
        before = await stored();
        effect = "uncertain";
        await x.click(button("Save"));
      },
      async reload(_, x) {
        before = await stored();
        await x.effect(() => page.reload());
      },
    },
    async evidence(command, { facts: was }, { facts: now }) {
      if (command !== "save_book" && command !== "reload") return {};
      const after = await stored();
      const unchanged = after === before;
      const old = JSON.parse(before ?? "[]");
      const { id, ...added } = JSON.parse(after ?? "[]").at(-1) ?? {};
      const saved =
        command === "save_book" &&
        Boolean(id) &&
        !old.some((book) => book.id === id) &&
        isDeepStrictEqual(JSON.parse(after), [...old, { id, ...added }]) &&
        isDeepStrictEqual(added, {
          title: was.form.book.title.trim(),
          author: was.form.book.author.trim(),
          status: was.form.book.status,
        });
      if (saved) effect = "saved";
      else if (command === "save_book" && unchanged && now.form?.problem) effect = "rejected";
      else if (!unchanged) effect = "uncertain";
      checks.push({ command, storedBefore: before, storedAfter: after });
      await mkdir(path("reports"), { recursive: true });
      await writeFile(evidenceFile, JSON.stringify(checks, null, 2) + "\n");
      return { saved, unchanged };
    },
    effectStatus: () => ({ status: effect }),
  };
}
