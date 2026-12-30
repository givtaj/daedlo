// Pictures of the first page, printed as text into the log. Not for merge.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const browser = await chromium.launch();
for (const [name, root] of [["new", process.argv[2]], ["old", process.argv[3]]]) {
  const server = createServer(async (request, response) => {
    const path = normalize(new URL(request.url, "http://x").pathname);
    try {
      const body = await readFile(join(root, path === "/" ? "index.html" : path));
      response.setHeader("content-type", types[extname(path === "/" ? ".html" : path)] ?? types[extname(path)] ?? "text/html; charset=utf-8").end(body);
    } catch { response.statusCode = 404; response.end(); }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  for (const [width, height, scale] of [[1440, 900, 1], [1366, 657, 1], [390, 844, 2], [360, 640, 2]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const box = await page.evaluate(() => Object.fromEntries([["intro", ".intro"], ["action", ".hero .actions a"], ["needs", ".needs"], ["press", ".machine"]].map(([key, at]) => { const r = document.querySelector(at).getBoundingClientRect(); return [key, `${Math.round(r.top)}-${Math.round(r.bottom)}`]; })));
    const lines = await page.evaluate(() => { const p = document.querySelector(".intro"); return Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)); });
    console.log(`TRY ${name} ${width}x${height}: intro ${lines} lines, ${JSON.stringify(box)}, wider than the screen: ${await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)}`);
    const text = (await page.screenshot({ type: "jpeg", quality: 55 })).toString("base64");
    for (let at = 0; at < text.length; at += 6000) console.log(`PIC ${name}-${width}x${height} ${text.slice(at, at + 6000)}`);
    await context.close();
  }
  server.close();
}
await browser.close();
