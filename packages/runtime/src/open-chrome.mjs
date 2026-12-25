import { createInterface } from "node:readline";
import { chromeTabOrigin } from "./chrome-tab-origin.mjs";
import { bounded } from "./page-evidence.mjs";

export function chromeEndpointFromAddress(address) {
  const match = /^(127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})$/.exec(address);
  if (!match || match[0] !== address || Number(match[2]) > 65535)
    throw Error(
      "Use the loopback address shown by Chrome, such as 127.0.0.1:9222.",
    );
  return `ws://${address}/devtools/browser`;
}

export function matchesChromeOrigin(page, origin) {
  return (
    typeof origin === "string" &&
    !page.isClosed() &&
    chromeTabOrigin(page.url()) === origin
  );
}

async function selectTab(context, origin, ask, waitForEnter) {
  let choosing = false;
  for (;;) {
    const candidates = context
      .pages()
      .filter((page) => matchesChromeOrigin(page, origin));
    if (!candidates.length) {
      await waitForEnter(
        `No matching tab. Finish signing in at ${origin} in Chrome. Press Enter to check again, or type q to cancel.`,
      );
      choosing = false;
      continue;
    }
    let page = candidates[0];
    if (candidates.length === 1) {
      if (choosing)
        await waitForEnter(
          `One tab now matches ${origin}. Press Enter to use it, or type q to cancel.`,
        );
    } else {
      choosing = true;
      const answer = await ask(
        `${candidates.length} tabs match ${origin}. Enter a tab number (1–${candidates.length}) to preview it in Chrome, or type q to cancel.`,
      );
      page = /^[1-9]\d*$/.test(answer)
        ? candidates[Number(answer) - 1]
        : undefined;
      if (!page || !matchesChromeOrigin(page, origin)) continue;
      try {
        await page.bringToFront();
      } catch {
        if (matchesChromeOrigin(page, origin))
          throw Error("Could not preview the selected Chrome tab.");
        continue;
      }
      if (!matchesChromeOrigin(page, origin)) continue;
      const confirm = await ask(
        `Previewing tab ${answer}. Type use to attach to this tab, or press Enter to choose again.`,
      );
      if (confirm !== "use") continue;
    }
    if (matchesChromeOrigin(page, origin)) return page;
  }
}

// A name takes a tab only when exactly one open tab at the origin has it in its
// title. No other site's title is read. `page.title()` would not do: for a page
// that is still loading it can answer with the address.
async function selectNamedTab({ browser, context, origin, tabName, output }) {
  if (!(parseInt(browser.version(), 10) >= 144))
    throw Error(
      "--chrome-tab needs Chrome 144 or later. An older Chrome would let Daedlo in without asking you.",
    );
  const tabs = await Promise.all(
    context
      .pages()
      .filter((page) => matchesChromeOrigin(page, origin))
      .map(async (page) => ({
        page,
        title: await bounded(
          page.evaluate(() => document.title).catch(() => null),
          5000,
        ),
      })),
  );
  const open = tabs.filter(({ page }) => matchesChromeOrigin(page, origin));
  if (open.some(({ title }) => typeof title !== "string"))
    throw Error(
      `Could not read the title of every tab at ${origin}, so Daedlo chose none. Reload or close the tab that does not respond and start again.`,
    );
  const named = open.filter(({ title }) =>
    title.toLowerCase().includes(tabName.toLowerCase()),
  );
  if (!named.length)
    throw Error(
      `No open tab at ${origin} has "${tabName}" in its title. Open the app in Chrome, finish signing in and start again.`,
    );
  if (named.length > 1)
    throw Error(
      `${named.length} open tabs at ${origin} have "${tabName}" in their titles. Give more of the title, or leave out --chrome-tab to choose in the terminal.`,
    );
  const [{ page, title }] = named;
  await page.bringToFront();
  output.write(
    `Using the tab "${title.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")}" at ${origin}.\n`,
  );
  return page;
}

export async function attachOpenChrome({
  chromium,
  endpoint = "chrome",
  tabName,
  projectUrl,
  resources,
  signal,
  input = process.stdin,
  output = process.stderr,
}) {
  const origin = chromeTabOrigin(projectUrl);
  if (!origin)
    throw Error(
      "Use my open Chrome requires an HTTP(S) project URL without embedded credentials.",
    );
  signal.throwIfAborted();

  const reader = createInterface({
    input,
    crlfDelay: Infinity,
    terminal: false,
  });
  const lines = reader[Symbol.asyncIterator]();
  let browser,
    waitingForPermission = false,
    disconnected = false;
  const onDisconnect = () => {
    disconnected = true;
    reader.close();
  };
  const onAbort = () => {
    reader.close();
    if (waitingForPermission)
      output.write(
        "Cancelling. Dismiss the permission prompt in Chrome to finish disconnecting.\n",
      );
  };
  signal.addEventListener("abort", onAbort, { once: true });
  const ask = async (prompt) => {
    output.write(prompt + "\n");
    const line = await lines.next();
    signal.throwIfAborted();
    if (disconnected || (browser && !browser.isConnected()))
      throw Error("Chrome disconnected during tab selection.");
    if (line.done || line.value.trim().toLowerCase() === "q")
      throw Error("Open Chrome attachment cancelled.");
    return line.value.trim();
  };
  const waitForEnter = async (prompt) => {
    let reply = await ask(prompt);
    while (reply)
      reply = await ask("Press Enter to continue, or type q to cancel.");
  };
  try {
    output.write(
      "Use my open Chrome requires desktop Chrome 144 or later. Enable remote debugging at chrome://inspect/#remote-debugging. Chrome will ask you to allow browser-wide debugging.\n",
    );
    if (tabName === undefined)
      await waitForEnter(
        `Open ${origin} in Chrome and finish signing in. Press Enter to request permission and select a matching tab, or type q to cancel.`,
      );
    signal.throwIfAborted();
    output.write("Choose Allow in Chrome when prompted.\n");
    waitingForPermission = true;
    try {
      browser = await chromium.connectOverCDP(endpoint, {
        noDefaults: true,
        timeout: 60000,
      });
    } catch (error) {
      signal.throwIfAborted();
      // Chrome refuses at once. Only a missing answer or a stuck tab takes a minute.
      if (error?.name === "TimeoutError")
        throw Error(
          "Could not connect to open Chrome within a minute. Choose Allow in Chrome when prompted. If you did, a tab holds up the connection: answer the question that is open in it, or close the tab that does not respond. Then start again.",
        );
      throw Error(
        "Could not connect to open Chrome. Check chrome://inspect/#remote-debugging and choose Allow when prompted." +
          (endpoint === "chrome"
            ? " If Chrome shows a server address, retry with --chrome-address followed by that address."
            : ""),
      );
    } finally {
      waitingForPermission = false;
    }
    // A public CDP connection has a bounded timeout but no AbortSignal.
    // Register even a late connection so cancellation can release its transport.
    resources.own(browser, {
      label: "Chrome debugging connection",
      close: (connection) => connection.close(),
    });
    resources.attach(browser, { label: "user's open Chrome" });
    signal.throwIfAborted();
    browser.on("disconnected", onDisconnect);
    if (!browser.isConnected())
      throw Error("Chrome disconnected during tab selection.");
    const context = browser.contexts()[0];
    if (!context)
      throw Error("Open Chrome did not provide its default browser context.");
    resources.attach(context, { label: "user's Chrome context" });
    let page;
    // The user answers dialogs. In the selected tab only "Leave site?" waits; any
    // other dialog there is dismissed, unless the adapter listens.
    context.on("dialog", (dialog) => {
      if (
        dialog.page() !== page ||
        page.listenerCount("dialog") ||
        context.listenerCount("dialog") > 1
      )
        return;
      if (dialog.type() === "beforeunload")
        output.write(
          'Chrome asks "Leave site?" in the selected tab. Answer it there to go on.\n',
        );
      else dialog.dismiss().catch(() => {});
    });
    page =
      tabName === undefined
        ? await selectTab(context, origin, ask, waitForEnter)
        : await selectNamedTab({ browser, context, origin, tabName, output });
    signal.throwIfAborted();
    if (disconnected || !browser.isConnected())
      throw Error("Chrome disconnected during tab selection.");
    resources.attach(page, { label: "selected Chrome tab" });
    return { page, context, origin };
  } finally {
    signal.removeEventListener("abort", onAbort);
    browser?.off("disconnected", onDisconnect);
    reader.close();
  }
}
