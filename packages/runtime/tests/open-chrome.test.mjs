import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createResourceScope } from "../src/resources.mjs";

test("the open Chrome viewer refuses an all-interfaces listener before project setup", () => {
  const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "--use-my-open-chrome",
      "--host",
      "0.0.0.0",
      "--public-origin",
      "http://127.0.0.1:4101",
      "--project",
      "unloaded-project.mjs",
    ],
    { encoding: "utf8" },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /open Chrome.*loopback/i);
});

test("open Chrome requests the user's browser and stops on denial without launching a fallback", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "daedlo-chrome-denial-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const module = join(dir, "browser.mjs");
  const project = join(dir, "project.mjs");
  writeFileSync(
    module,
    `
    export const chromium = {
      async connectOverCDP(channel, options) {
        console.log(JSON.stringify({channel, options}));
        throw Error("private diagnostic sentinel");
      },
      async launch() { console.log("fallback launch sentinel"); }
    };
  `,
  );
  writeFileSync(
    project,
    `
    export function createProject() {
      return {url:"https://fixture.test/",enginePath:"unused",createAdapter(){throw Error("unexpected adapter");}};
    }
  `,
  );
  const env = { ...process.env, PLAYWRIGHT_MODULE: module };
  delete env.CHROMIUM;
  const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
  const run = (input, ...extra) =>
    spawnSync(
      process.execPath,
      [cli, "--project", project, "--use-my-open-chrome", ...extra],
      {
        env,
        input,
        encoding: "utf8",
        timeout: 5000,
      },
    );
  const cancelled = run("");
  assert.ifError(cancelled.error);
  assert.equal(cancelled.status, 1, cancelled.stderr);
  assert.doesNotMatch(
    cancelled.stdout,
    /"channel"|fallback launch/,
    "Chrome must receive no connection request until the user is ready",
  );
  assert.match(cancelled.stderr, /cancelled/i);
  const result = run("\n");
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /"channel":"chrome"/, result.stderr);
  assert.match(result.stdout, /"noDefaults":true/);
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /private diagnostic sentinel|fallback launch sentinel|Daedlo monitor:/,
  );
  assert.match(result.stderr, /chrome:\/\/inspect\/#remote-debugging/);
  for (const address of ["127.0.0.1:9222", "[::1]:23456"]) {
    const explicit = run("\n", "--chrome-address", address);
    assert.ifError(explicit.error);
    assert.equal(explicit.status, 1, explicit.stderr);
    assert.equal(
      explicit.stdout.trim(),
      JSON.stringify({
        channel: `ws://${address}/devtools/browser`,
        options: { noDefaults: true, timeout: 60000 },
      }),
      explicit.stderr,
    );
    assert.doesNotMatch(explicit.stderr, /private diagnostic sentinel/);
  }
  assert.match(result.stderr, /--chrome-address/);
  const named = run("", "--chrome-tab", "Orders");
  assert.ifError(named.error);
  assert.match(
    named.stdout,
    /"channel":"chrome"/,
    "with a tab's name, Chrome's own prompt is the only question",
  );
  assert.match(named.stderr, /Choose Allow in Chrome/);
  assert.doesNotMatch(named.stderr, /Press Enter|type q/i);
});

test("refuses other Chrome addresses and incompatible launch modes before loading the project", () => {
  const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
  const invalid = [
    "https://127.0.0.1:9222",
    "localhost:9222",
    "0.0.0.0:9222",
    "127.0.0.1:9222/",
    "user@127.0.0.1:9222",
    "127.0.0.1:65536",
    "127.0.0.1:0",
    "[::]:9222",
    "127.0.0.1:9222\n",
  ];
  for (const address of [...invalid, "127.0.0.1:9222"]) {
    const attach = invalid.includes(address);
    const result = spawnSync(
      process.execPath,
      [
        cli,
        "--project",
        "unloaded-project.mjs",
        ...(attach ? ["--use-my-open-chrome"] : []),
        "--chrome-address",
        address,
      ],
      { encoding: "utf8" },
    );
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      attach
        ? /loopback address/
        : /--chrome-address requires --use-my-open-chrome/,
    );
  }
});

test("a tab's name needs a word and the open Chrome mode, before the project loads", () => {
  const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
  for (const [args, message] of [
    [["--chrome-tab", "Orders"], /--chrome-tab requires --use-my-open-chrome/],
    [["--use-my-open-chrome", "--chrome-tab", " "], /part of the tab's title/],
    [["--use-my-open-chrome", "--chrome-tab"], /Missing --chrome-tab value/],
  ]) {
    const result = spawnSync(
      process.execPath,
      [cli, "--project", "unloaded-project.mjs", ...args],
      { encoding: "utf8" },
    );
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
});

function tab(address) {
  return Object.assign(new EventEmitter(), {
    address,
    closed: false,
    previews: 0,
    url() {
      return this.address;
    },
    isClosed() {
      return this.closed;
    },
    async bringToFront() {
      this.previews++;
    },
  });
}
test("the selected tab must still have the exact HTTP origin and no embedded credentials", async () => {
  const { matchesChromeOrigin } = await import("../src/open-chrome.mjs");
  const origin = "https://fixture.test";
  assert.ok(
    matchesChromeOrigin(tab("https://fixture.test:443/doc?query"), origin),
  );
  for (const address of [
    "blob:https://fixture.test/abc",
    "data:text/html,test",
    "https://fixture.test.example/",
    "https://fixture.test:9443/",
    "http://fixture.test/",
    "https://user:pass@fixture.test/",
    "about:blank",
  ])
    assert.equal(matchesChromeOrigin(tab(address), origin), false);
  const closed = tab(origin);
  closed.closed = true;
  assert.equal(matchesChromeOrigin(closed, origin), false);
});

test("a connection that takes longer than a minute says what can hold it up", async () => {
  const { attachOpenChrome } = await import("../src/open-chrome.mjs");
  const late = Object.assign(Error("private diagnostic sentinel"), {
    name: "TimeoutError",
  });
  await assert.rejects(
    attachOpenChrome({
      chromium: { connectOverCDP: () => Promise.reject(late) },
      projectUrl: "https://fixture.test",
      tabName: "Orders",
      resources: createResourceScope(),
      signal: new AbortController().signal,
      input: new PassThrough(),
      output: new PassThrough(),
    }),
    (error) =>
      /Allow.*answer the question.*close the tab that does not respond/.test(
        error.message,
      ) && !/private/.test(error.message),
  );
});

test("a connection approved after cancellation is released before any tab is inspected", async () => {
  const { attachOpenChrome } = await import("../src/open-chrome.mjs");
  const resources = createResourceScope();
  const input = new PassThrough();
  const output = new PassThrough();
  const controller = new AbortController();
  const browser = new EventEmitter();
  let disconnects = 0;
  browser.close = async () => {
    disconnects++;
  };
  browser.contexts = () =>
    assert.fail("cancelled attachment must not enumerate tabs");
  const chromium = {
    async connectOverCDP() {
      controller.abort();
      return browser;
    },
  };
  input.end("\n");
  await assert.rejects(
    attachOpenChrome({
      chromium,
      resources,
      signal: controller.signal,
      projectUrl: "https://fixture.test",
      input,
      output,
    }),
    /abort/i,
  );
  assert.match(output.read().toString(), /Dismiss the permission prompt/);
  await resources.close();
  assert.equal(disconnects, 1);
});
async function selection(
  pages,
  respond,
  { tabName, version = "158.0.8127.108", transcript = [], inspect } = {},
) {
  const { attachOpenChrome } = await import("../src/open-chrome.mjs");
  const input = new PassThrough();
  const output = new PassThrough();
  const controller = new AbortController();
  const browser = new EventEmitter();
  let disconnects = 0;
  const context = Object.assign(new EventEmitter(), { pages: () => pages });
  const hidden = {
    pages: () => assert.fail("must only list the default Chrome context"),
  };
  browser.contexts = () => [context, hidden];
  browser.isConnected = () => true;
  browser.version = () => version;
  browser.close = async () => {
    disconnects++;
  };
  const resources = createResourceScope();
  output.on("data", (chunk) => {
    const line = chunk.toString();
    transcript.push(line);
    queueMicrotask(() => respond(line, { input, controller, browser }));
  });
  let connection;
  try {
    connection = await attachOpenChrome({
      chromium: { connectOverCDP: async () => browser },
      projectUrl: "https://fixture.test/app?private-project-query",
      tabName,
      resources,
      signal: controller.signal,
      input,
      output,
    });
    await inspect?.(connection);
  } finally {
    await resources.close();
    assert.equal(
      disconnects,
      1,
      "disconnect the owned connection exactly once",
    );
    assert.doesNotMatch(
      transcript.join(""),
      /private-|other\.test|unrelated\.test/,
    );
    input.destroy();
    output.destroy();
  }
  assert.equal(connection.context, context);
  assert.equal(connection.origin, "https://fixture.test");
  assert.equal(resources.snapshot().filter((r) => !r.owned).length, 3);
  return connection.page;
}

test("waits while sign-in finishes, then rechecks the existing default context", async () => {
  const signIn = tab("https://other.test/private-login");
  const pages = [
    signIn,
    tab("blob:https://fixture.test/private-blob"),
    tab("https://private-name@fixture.test/"),
  ];
  let scans = 0;
  const result = await selection(pages, (line, { input }) => {
    if (line.includes("Press Enter")) {
      if (++scans === 2) signIn.address = "https://fixture.test/private-draft";
      input.write("\n");
    }
  });
  assert.equal(scans, 2);
  assert.equal(result, signIn);
});

test("previews only a numbered matching tab and confirms it before attaching", async () => {
  const first = tab("https://fixture.test/private-first");
  const second = tab("https://fixture.test/private-second?private-query");
  const other = tab("https://unrelated.test/private-other");
  const chosen = await selection([first, other, second], (line, { input }) => {
    if (line.includes("Press Enter")) input.write("\n");
    if (line.includes("tab number")) input.write("2\n");
    if (line.includes("Type use")) input.write("use\n");
  });
  assert.equal(chosen, second);
  assert.deepEqual(
    [first.previews, other.previews, second.previews],
    [0, 0, 1],
  );
});

test("rechecks the chosen tab after preview if it redirects or closes", async () => {
  const stayed = tab("https://fixture.test/private-stayed");
  const changed = tab("https://fixture.test/private-before");
  const chosen = await selection([stayed, changed], (line, { input }) => {
    if (line.includes("Press Enter")) input.write("\n");
    if (line.includes("tab number")) input.write("2\n");
    if (line.includes("Type use")) {
      changed.address = "https://other.test/private-after";
      input.write("use\n");
    }
  });
  assert.equal(chosen, stayed);
});

test("dialogs stay with the user, except alerts and questions in the selected tab", async () => {
  const other = tab("https://fixture.test/private-other");
  const selected = tab("https://fixture.test/private-selected");
  const answers = (context, page, type) => {
    const given = [];
    const dialog = {
      page: () => page,
      type: () => type,
      accept: async () => given.push("accept"),
      dismiss: async () => given.push("dismiss"),
    };
    if (!context.emit("dialog", dialog)) return "nobody listens";
    page.emit("dialog", dialog);
    return given;
  };
  const transcript = [];
  let early;
  await selection(
    [other, selected],
    (line, { input, browser }) => {
      if (line.includes("Press Enter")) input.write("\n");
      if (line.includes("tab number")) {
        input.write("2\n");
        // No tab is selected yet, so this question waits for the user too.
        early = answers(browser.contexts()[0], selected, "confirm");
      }
      if (line.includes("Type use")) input.write("use\n");
    },
    {
      transcript,
      async inspect({ context }) {
        assert.deepEqual(early, []);
        const said = transcript.length;
        assert.deepEqual(answers(context, other, "confirm"), []);
        assert.deepEqual(answers(context, other, "beforeunload"), []);
        assert.deepEqual(answers(context, selected, "confirm"), ["dismiss"]);
        assert.deepEqual(answers(context, selected, "beforeunload"), []);
        for (const target of [selected, context]) {
          const adapter = () => {};
          target.on("dialog", adapter);
          for (const type of ["confirm", "beforeunload"])
            assert.deepEqual(answers(context, selected, type), []);
          target.off("dialog", adapter);
        }
        await new Promise(setImmediate);
        assert.deepEqual(transcript.slice(said), [
          'Chrome asks "Leave site?" in the selected tab. Answer it there to go on.\n',
        ]);
      },
    },
  );
});

for (const stop of ["EOF", "user quit", "signal", "disconnect"]) {
  test(`releases connection when waiting for input ends by ${stop}`, async () => {
    await assert.rejects(
      selection([], (line, { input, controller, browser }) => {
        if (!line.includes("Press Enter")) return;
        if (line.includes("request permission")) {
          input.write("\n");
          return;
        }
        if (stop === "EOF") input.end();
        if (stop === "user quit") input.write("q\n");
        if (stop === "signal") controller.abort();
        if (stop === "disconnect") browser.emit("disconnected");
      }),
      /cancel|disconnect|interrupt|abort/i,
    );
  });
}

function titled(address, title) {
  return Object.assign(tab(address), {
    evaluate: async () => (typeof title === "function" ? title() : title),
  });
}
// A coding agent has nobody at its terminal, so a question there ends the start.
const selectNamed = (pages, tabName, options) =>
  selection(pages, (_, { input }) => input.end(), { tabName, ...options });

test("takes the one tab that has the name in its title and says which", async () => {
  const other = titled("https://fixture.test/private-notes", "private-notes");
  const orders = titled("https://fixture.test/private-1", "Orders\u001b· Shop");
  const elsewhere = titled("https://other.test/orders", () =>
    assert.fail("must not read the title of a tab at another origin"),
  );
  const transcript = [];
  const chosen = await selectNamed([other, elsewhere, orders], "orders", {
    transcript,
  });
  assert.equal(chosen, orders);
  assert.deepEqual([other.previews, orders.previews], [0, 1]);
  assert.match(
    transcript.join(""),
    /Using the tab "Orders · Shop" at https:\/\/fixture\.test\.\n$/,
  );
  assert.doesNotMatch(transcript.join(""), /Press Enter|type q/i);
});

for (const [count, titles, message] of [
  [
    "no tab has",
    ["private-notes", ""],
    /No open tab at https:\/\/fixture\.test/,
  ],
  ["two tabs have", ["Orders", "private-orders"], /2 open tabs at/],
]) {
  test(`stops without touching a tab when ${count} the name`, async () => {
    const pages = titles.map((title) =>
      titled("https://fixture.test/private-page", title),
    );
    await assert.rejects(selectNamed(pages, "Orders"), (error) => {
      assert.match(error.message, message);
      assert.doesNotMatch(error.message, /private-/);
      return true;
    });
    assert.deepEqual(
      pages.map((page) => page.previews),
      [0, 0],
    );
  });
}

for (const [problem, title] of [
  ["fails", () => Promise.reject(Error("private-detail"))],
  ["never ends", () => new Promise(() => {})],
]) {
  test(`stops when reading a title ${problem}, because the name may fit that tab too`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const orders = titled("https://fixture.test/", "Orders");
    const silent = titled("https://fixture.test/private-page", title);
    const choice = assert.rejects(
      selectNamed([orders, silent], "Orders"),
      /Could not read the title of every tab at https:\/\/fixture\.test/,
    );
    await new Promise(setImmediate);
    t.mock.timers.tick(5000);
    await choice;
    assert.equal(orders.previews, 0);
  });
}

test("a tab that closes or leaves the site while titles are read does not count", async () => {
  const orders = titled("https://fixture.test/", "Orders");
  const closing = titled("https://fixture.test/private-1", () => {
    closing.closed = true;
    throw Error("private-closed");
  });
  const leaving = titled("https://fixture.test/private-2", () => {
    leaving.address = "https://other.test/";
    return "Orders";
  });
  assert.equal(await selectNamed([closing, orders, leaving], "Orders"), orders);
});

test("a tab's name is refused in a Chrome that lets a program in without asking", async () => {
  const orders = titled("https://fixture.test/", () =>
    assert.fail("must not read any tab"),
  );
  await assert.rejects(
    selectNamed([orders], "Orders", { version: "143.0.7499.10" }),
    /Chrome 144 or later/,
  );
});
