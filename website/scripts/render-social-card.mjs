// Render public/social-card.jpg, the link preview every page names in
// og:image, from social-card.html at exactly 1200 by 630 pixels.
//
//   node website/scripts/render-social-card.mjs
//
// Run it on a Mac. The headline is set in Helvetica Neue, like the site, and
// other systems substitute a different sans; the script stops if they do.
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const source = new URL("./social-card.html", import.meta.url);
const output = fileURLToPath(
  new URL("../public/social-card.jpg", import.meta.url),
);

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
  });
  await page.goto(pathToFileURL(fileURLToPath(source)).href, {
    waitUntil: "load",
  });
  await page.evaluate(() => document.fonts.ready);
  const problems = await page.evaluate(() => {
    const found = [];
    for (const image of document.images)
      if (!image.complete || image.naturalWidth === 0)
        found.push("image did not load: " + image.getAttribute("src"));
    const width = (font) => {
      const context = document.createElement("canvas").getContext("2d");
      context.font = font;
      return context.measureText("Did it save?").width;
    };
    if (
      width('bold 100px "Helvetica Neue", monospace') ===
      width("bold 100px monospace")
    )
      found.push("Helvetica Neue is not installed");
    if (
      ![...document.fonts].some(
        (face) =>
          face.family.includes("Instrument Serif") && face.status === "loaded",
      )
    )
      found.push("Instrument Serif Italic did not load");
    return found;
  });
  if (problems.length)
    throw new Error("Cannot render the preview: " + problems.join("; "));
  await page.screenshot({ path: output, type: "jpeg", quality: 85 });
  console.log("Wrote " + output);
} finally {
  await browser.close();
}
