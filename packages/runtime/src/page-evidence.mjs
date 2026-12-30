// Bounded page evidence for runs that did not pass and for startup diagnostics.
// Text inside form fields and editable regions never contributes, and those
// controls are masked in the screenshot, so typed values stay out of reports.
export const PAGE_TEXT_LIMIT = 500;
export const SCREENSHOT_BYTE_LIMIT = 512 * 1024;
const SKIPPED =
  'script, style, noscript, template, input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const MASKED =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

// Runs in the page. Keep it self-contained: Playwright serializes it.
function collectVisibleText({ limit, skipped }) {
  const body = document.body;
  if (!body) return { text: "", truncated: false };
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const parts = [];
  let length = 0;
  let visited = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // Very large pages stop early instead of stalling the run.
    if (++visited > 20000) return { text: parts.join(" "), truncated: true };
    const parent = node.parentElement;
    if (!parent || parent.closest(skipped)) continue;
    if (
      typeof parent.checkVisibility === "function" &&
      !parent.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      })
    )
      continue;
    const text = node.data.replace(/\s+/g, " ").trim();
    if (!text) continue;
    parts.push(text);
    length += text.length + 1;
    if (length > limit) return { text: parts.join(" "), truncated: true };
  }
  return { text: parts.join(" "), truncated: false };
}

/** The promise's value, or null when it takes longer than `timeoutMs`. */
export async function bounded(promise, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// The page is untrusted: check the shape and bound the text again here.
function cleanText(value) {
  if (typeof value?.text !== "string") return null;
  const characters = [
    ...value.text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim(),
  ];
  return {
    text: characters.slice(0, PAGE_TEXT_LIMIT).join(""),
    truncated: value.truncated === true || characters.length > PAGE_TEXT_LIMIT,
  };
}

/**
 * Returns `{text, truncated, screenshot?}` or null when nothing could be read.
 * `screenshot` is a base64 JPEG of the viewport with form fields masked. Never
 * throws and never waits much longer than `timeoutMs` for each part.
 */
export async function capturePageEvidence(
  page,
  { screenshot = true, timeoutMs = 3000 } = {},
) {
  try {
    if (!page || page.isClosed?.() || typeof page.evaluate !== "function")
      return null;
    const text = cleanText(
      await bounded(
        Promise.resolve(
          page.evaluate(collectVisibleText, {
            limit: PAGE_TEXT_LIMIT,
            skipped: SKIPPED,
          }),
        ).catch(() => null),
        timeoutMs,
      ),
    );
    let image = null;
    // Without masking support the screenshot could show typed values: skip it.
    if (
      screenshot &&
      typeof page.screenshot === "function" &&
      typeof page.locator === "function" &&
      !page.isClosed?.()
    ) {
      image = await bounded(
        Promise.resolve(
          page.screenshot({
            type: "jpeg",
            quality: 50,
            scale: "css",
            timeout: timeoutMs,
            mask: [page.locator(MASKED)],
          }),
        ).catch(() => null),
        timeoutMs + 500,
      );
      if (
        !Buffer.isBuffer(image) ||
        !image.length ||
        image.length > SCREENSHOT_BYTE_LIMIT
      )
        image = null;
    }
    if (!text && !image) return null;
    return {
      text: text?.text ?? "",
      truncated: text?.truncated ?? false,
      ...(image ? { screenshot: image.toString("base64") } : {}),
    };
  } catch {
    return null;
  }
}

/** A short quoted excerpt of the visible page text for a terminal message. */
export async function describePage(page, { timeoutMs = 2000 } = {}) {
  const evidence = await capturePageEvidence(page, {
    screenshot: false,
    timeoutMs,
  });
  if (!evidence) return "The page could not be read.";
  if (!evidence.text) return "The page showed no text.";
  return `The page showed: "${evidence.text}${evidence.truncated ? "…" : ""}"`;
}
