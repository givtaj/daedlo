// Waits for a project's own readiness check before the first observation.
// Single-page apps often draw after the browser's load event; observing them
// earlier makes the first step fail with an unrecognised page.
import { describePage } from "./page-evidence.mjs";

export const DEFAULT_READY_TIMEOUT_MS = 15000;
const MAX_READY_TIMEOUT_MS = 120000;

export function validateProjectReady(project) {
  if (project.ready !== undefined && typeof project.ready !== "function")
    throw Error("Project ready must be a function.");
  const timeout = project.readyTimeoutMs;
  if (
    timeout !== undefined &&
    (project.ready === undefined ||
      !Number.isSafeInteger(timeout) ||
      timeout < 1 ||
      timeout > MAX_READY_TIMEOUT_MS)
  )
    throw Error(
      "Project readyTimeoutMs needs a ready function and must be an integer from 1 to 120000.",
    );
}

// The first line of an error, bounded, for a terminal message.
function firstLine(error) {
  const text = String(error?.message ?? error ?? "unknown error").split(
    "\n",
  )[0];
  return text.length > 200 ? text.slice(0, 199) + "…" : text;
}

function shownAddress(page) {
  try {
    const url = new URL(page.url());
    return /^https?:$/.test(url.protocol) ? url.origin + url.pathname : null;
  } catch {
    return null;
  }
}

/**
 * Resolves once `project.ready({page, context, signal})` resolves. Rejects with
 * a message that says what the page showed when the check failed or did not
 * finish within `project.readyTimeoutMs` (default 15 s). Projects without a
 * ready function start as before.
 */
export async function waitForProjectReady({ project, page, context, signal }) {
  if (project.ready === undefined) return;
  const timeoutMs = project.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
  const controller = new AbortController();
  let timer, onAbort;
  try {
    const outcome = await Promise.race([
      Promise.resolve()
        .then(() => project.ready({ page, context, signal: controller.signal }))
        .then(
          () => ({ ready: true }),
          (error) => ({ error }),
        ),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
      }),
      new Promise((resolve) => {
        onAbort = () => resolve({ stopped: true });
        if (signal?.aborted) onAbort();
        else signal?.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
    if (outcome.ready) return;
    controller.abort(Error("The ready check was abandoned."));
    if (outcome.stopped) throw Error("Startup interrupted.");
    const seconds = Math.round(timeoutMs / 100) / 10;
    const reason = outcome.timedOut
      ? `did not finish within ${seconds} s`
      : `failed: ${firstLine(outcome.error)}`;
    const address = shownAddress(page);
    throw Error(
      `The app is not ready${address ? ` at ${address}` : ""}: the project's ready check ${reason}. ` +
        `${await describePage(page)} ` +
        "Check that the address opens the app in a normal browser and that the ready check waits for something the app shows once it has drawn.",
    );
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
}
