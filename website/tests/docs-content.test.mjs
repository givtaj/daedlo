import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const sourceSite = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const site = resolve(process.env.DAEDLO_WEBSITE_ROOT ?? sourceSite, "public");
async function docs() {
  try {
    return await readFile(resolve(site, "docs.html"), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return readFile(resolve(site, "404.html"), "utf8");
  }
}

test("the public docs give readers on-site paths to an example, setup and troubleshooting", async () => {
  const html = await docs();
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  for (const id of ["first-example", "setup", "troubleshooting"]) {
    assert.ok(
      main.includes(`href="#${id}"`),
      `A docs reader needs a direct link to ${id}.`,
    );
    assert.ok(
      main.includes(`id="${id}"`),
      `The ${id} instructions must be on the page.`,
    );
  }
  for (const target of [
    "/demo-roots-evidence.json",
    "/demo-evidence.json",
    "/install.html#agent",
    "/compose.html#prerequisites",
  ]) {
    assert.ok(
      main.includes(`href="${target}"`),
      `Missing on-site destination ${target}`,
    );
  }
});

test("recovery commands address the existing managed owner and preserve the original run", async () => {
  const html = await docs();
  const recovery = html.slice(
    html.indexOf('id="troubleshooting"'),
    html.indexOf("</main>"),
  );
  for (const action of ["status", "retry-evidence"]) {
    assert.ok(
      recovery.includes(`"$native" ${action} --config "$project_config"`),
      `Use the owner's installed native tools for ${action}.`,
    );
  }
  assert.match(recovery, /runId/);
  assert.match(recovery, /supervisor\/run-reports/);
  assert.doesNotMatch(recovery, /"\$native" (?:start|abandon|restart|stop) /);
});

test("a visitor can run the disposable save before connecting an application", async () => {
  const html = await docs();
  const sample = html.match(/<section id="sample-save"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(sample, "The on-site guide must offer a runnable disposable sample.");
  assert.match(sample, /npm ci[\s\S]*playwright install chromium[\s\S]*npm run sample:save/);
  assert.match(
    sample,
    /href="https:\/\/github\.com\/givtaj\/daedlo\/archive\/[0-9a-f]{40}\.zip"/,
    "The sample download must identify the reviewed source revision.",
  );
  assert.match(sample, /saved\.json/);
  assert.match(sample, /rejected\.json/);
  assert.match(sample, /not_attempted/);
  assert.match(sample, /no viewer URL/i);
  assert.ok(html.indexOf('id="first-example"') < html.indexOf('id="sample-save"'));
  assert.ok(html.indexOf('id="sample-save"') < html.indexOf('id="setup"'));
});

test("the docs lead into the released Universal recording and history workflow", async () => {
  const index = await docs();
  assert.ok(
    index.includes('href="/docs/universal"'),
    "A reader at /docs needs an on-site entry to the Universal guide.",
  );
  const guide = await readFile(resolve(site, "docs/universal.html"), "utf8");
  assert.ok(guide.includes('rel="canonical" href="https://daedlo.com/docs/universal"'));
  for (const id of ["install", "record", "history", "backup", "troubleshooting"]) {
    assert.ok(guide.includes(`href="#${id}"`) && guide.includes(`id="${id}"`), id);
  }
  assert.match(guide, /shasum -a 256 -c/);
  assert.match(guide, /daedlo-universal --help/);
  assert.match(guide, /universal-live\/record\.mjs/);
  assert.match(guide, /history --workspace/);
  assert.match(guide, /verify-backup --backup/);
  assert.match(guide, /Example note/);
  assert.ok(guide.includes('href="/docs#sample-save"'));
});

test("the Universal handbook links to the local Areas preview and its full-size screenshot", async () => {
  const guide = await readFile(resolve(site, "docs/universal.html"), "utf8");
  assert.ok(guide.includes('href="#areas"'), "The handbook contents must link to the Areas preview.");
  const section = guide.match(/<section id="areas"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(section, "The Areas preview must be present in the handbook.");
  assert.match(section, /local (?:development )?preview/i);
  assert.match(section, /href="\/universal-areas\.png"/);
  assert.match(section, /href="\/universal-areas-sketch\.png"[^>]*>View the original Areas sketch<\/a>/);
  const image = section.match(/<img\b[^>]*src="\/universal-areas\.png"[^>]*>/)?.[0];
  assert.ok(image, "The real Areas screenshot must appear inline.");
  assert.match(image, /alt="[^"]*Interface[^"]*Stop[^"]*"/);
  const png = await readFile(resolve(site, "universal-areas.png"));
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.ok(image.includes(`width="${png.readUInt32BE(16)}"`));
  assert.ok(image.includes(`height="${png.readUInt32BE(20)}"`));
  const sketch = await readFile(resolve(site, "universal-areas-sketch.png"));
  assert.equal(sketch.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
});
