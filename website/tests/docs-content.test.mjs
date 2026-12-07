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
    "/updates.html#managed-recovery-title",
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
});

test("the sample save is the first thing a docs reader meets, with requirements CI actually covers", async () => {
  const html = await docs();
  const contents =
    html.match(/<nav class="docs-contents"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
  assert.deepEqual(
    [...contents.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]),
    ["sample-save", "first-example", "setup", "troubleshooting"],
    "The on-page contents must start with the runnable sample.",
  );
  const order = ["sample-save", "first-example", "setup", "troubleshooting"].map(
    (id) => html.indexOf(`<section id="${id}"`),
  );
  assert.ok(order.every((position) => position >= 0));
  assert.deepEqual(
    order,
    [...order].sort((left, right) => left - right),
    "The sample must come before the recorded result and assisted setup.",
  );
  assert.ok(
    html.indexOf('class="universal-entry"') > html.indexOf('id="troubleshooting"'),
    "The separate Universal prerelease belongs below the first-run material.",
  );
  const sample = html.match(/<section id="sample-save"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.match(sample, /Node\.js 22 or 24/);
  assert.doesNotMatch(
    sample,
    /24\.22\.2|22\.23\.4|11\.21\.2/,
    "Do not turn testers away with exact patch pins that CI does not need.",
  );
  assert.match(sample, /without Codex/i);
  assert.match(sample, /macOS or Linux/);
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
