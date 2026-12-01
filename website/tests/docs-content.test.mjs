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
