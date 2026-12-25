import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const website = resolve(
  process.env.DAEDLO_WEBSITE_ROOT ??
    fileURLToPath(new URL("../", import.meta.url)),
);
const read = (file) => readFile(resolve(website, file), "utf8");
const text = (html) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
function section(html, title) {
  const found = html.match(
    new RegExp(
      `<section[^>]*aria-labelledby="${title}"[^>]*>([\\s\\S]*?)</section>`,
    ),
  );
  assert.ok(found, `Missing customer guidance section: ${title}`);
  return found[1];
}

test("alpha14 homepage identifies the new release without relabelling the recorded alpha9 flow", async () => {
  const html = await read("public/index.html");
  // The homepage names the current release in one line. Its notes and the
  // tools update live on the release page and the updates page.
  const current = html.match(
    /<p\b[^>]*\bid="latest-release"[^>]*>([\s\S]*?)<\/p>/,
  )?.[1];
  assert.ok(current, "The homepage must name the current release.");
  assert.match(text(current), /Available now · 0\.1\.4-alpha\.14/);
  assert.match(current, /releases\/tag\/v0\.1\.4-alpha\.14/);
  const record = html.match(
    /<section\b[^>]*\bid="record"[^>]*>([\s\S]*?)<\/section>/i,
  )?.[1];
  assert.ok(record, "The recorded evidence needs its own homepage section.");
  assert.match(text(record), /Roots/i);
  assert.match(text(record), /recorded/i);
  const evidence = JSON.parse(await read("public/checkin-evidence.json"));
  assert.equal(evidence.runtime.version, "0.1.4-alpha.13");
  assert.match(text(record), /alpha\.13 source/i);
  assert.ok(record.includes('datetime="' + evidence.recordedOn + '"'));
  assert.match(record, /href="\/checkin\.html"/);
  assert.match(record, /href="\/checkin-evidence\.json"/);
  assert.doesNotMatch(record, /alpha\.9|demo-roots-|keyboard save|10 of 10/i);
  const archive = section(await read("public/demo.html"), "roots-recording-title");
  assert.match(text(archive), /alpha\.9 candidate/i);
  assert.match(archive, /datetime="2026-11-09"/);
});

test("existing users get an explicit tools bootstrap that preserves the original managed installation", async () => {
  const html = section(
    await read("templates/updates.html"),
    "alpha11-tools-title",
  );
  const copy = text(html);
  assert.match(copy, /alpha\.9 tools[^.]*alpha\.10 runtime/i);
  assert.match(copy, /runtime update[^.]*keeps[^.]*existing tools/i);
  assert.match(copy, /separate bootstrap of the verified alpha\.11 tools/i);
  assert.match(
    copy,
    /safely stop[^.]*old owner[^.]*original tools[^.]*configuration/i,
  );
  assert.match(
    copy,
    /same configuration[^.]*registration[^.]*store[^.]*publisher trust[^.]*signed checkpoint/i,
  );
  assert.match(
    copy,
    /retain[^.]*old tools[^.]*browser[^.]*installation[^.]*reports/i,
  );
  assert.match(copy, /cannot[^.]*retrofit[^.]*running[^.]*older/i);
  assert.match(html, /href="\/install\.html#manual"/);
  assert.match(html, /blob\/v{{VERSION}}\/docs\/native-setup\.md/);
});

test("recovery guidance requires review and independent safety while preserving uncertain evidence", async () => {
  assert.doesNotMatch(
    await read("templates/install.html"),
    /managed-recovery-title/,
    "Recovery for existing installations is kept on the updates page only.",
  );
  for (const file of ["templates/updates.html"]) {
    const html = section(await read(file), "managed-recovery-title");
    const copy = text(html);
    assert.match(copy, /abandon-review[\s\S]*abandon/);
    assert.match(copy, /draft[^.]*pending[^.]*effects/i);
    assert.match(copy, /unknown[^.]*block/i);
    assert.match(copy, /attached[^.]*remain/i);
    assert.match(copy, /original[^.]*uncertain[^.]*report/i);
    assert.match(copy, /later[^.]*verification[^.]*separate[^.]*record/i);
    assert.match(copy, /never[^.]*replay/i);
    assert.match(html, /blob\/v{{VERSION}}\/docs\/managed-abandonment\.md/);
  }
});

test("model migration guidance requires full review and preserves the same store and rollback", async () => {
  const html = section(
    await read("templates/updates.html"),
    "model-migration-title",
  );
  const copy = text(html);
  assert.match(
    copy,
    /migrate-prepare[\s\S]*migrate-review[\s\S]*migrate-activate/,
  );
  assert.match(copy, /complete descriptors/i);
  assert.match(copy, /exact review[^.]*SHA-256/i);
  assert.match(copy, /same store[^.]*history/i);
  assert.match(copy, /accepted runtime[^.]*release/i);
  assert.match(copy, /stop[^.]*old owner[^.]*before[^.]*registration/i);
  assert.match(copy, /ordinary[^.]*refresh[^.]*refuse/i);
  assert.match(copy, /Revert[^.]*authored files[^.]*application writes/i);
  assert.match(html, /blob\/v{{VERSION}}\/docs\/model-migration\.md/);
});

test("the managed-update prompt preserves existing ownership and reads the packaged recovery guides", async () => {
  const html = await read("templates/updates.html");
  const prompt = html.match(
    /id="managed-prompt"[\s\S]*?>\s*([\s\S]*?)<\/pre/,
  )?.[1];
  assert.ok(prompt);
  assert.match(prompt, /docs\/native-setup\.md/);
  assert.match(prompt, /docs\/managed-abandonment\.md/);
  assert.match(prompt, /docs\/model-migration\.md/);
  assert.match(
    prompt,
    /safely stop[^.]*old owner[^.]*original tools[^.]*configuration/i,
  );
  assert.match(
    prompt,
    /same configuration[^.]*registration[^.]*store[^.]*publisher trust[^.]*signed checkpoint/i,
  );
  assert.match(prompt, /runtime update[^.]*does not[^.]*replace[^.]*tools/i);
});

test("alpha12 update guide covers safe tools bootstrap, status diagnostics, recovery measurement and setup", async () => {
  const html = section(
    await read("templates/updates.html"),
    "alpha12-tools-title",
  );
  const copy = text(html);
  assert.match(copy, /original.*tools/i);
  assert.match(copy, /same configuration/i);
  assert.match(copy, /queue/i);
  assert.match(copy, /status reads[^.]*installation receipt/i);
  assert.match(copy, /startup and activation verify[^.]*sealed files/i);
  assert.match(copy, /draftState/);
  assert.match(copy, /permission/i);
  assert.match(copy, /browser cache/i);
  assert.match(html, /blob\/v\{\{VERSION\}\}\/docs\/native-setup\.md/);
});

test("alpha13 tools guide keeps preflight opt-in and separates the three fixture phases", async () => {
  const html = section(
    await read("templates/updates.html"),
    "alpha13-tools-title",
  );
  const copy = text(html);
  assert.match(copy, /alpha\.12 tools/i);
  assert.match(copy, /same configuration, registration, store/);
  assert.match(copy, /acceptance, health and live/);
  assert.match(copy, /preflight --config/);
  assert.match(copy, /Revert update/);
  assert.match(copy, /fixture_preflight/);
  assert.match(html, /#continuing-development-and-future-daedlo-updates/);
  assert.match(
    html,
    /blob\/v\{\{VERSION\}\}\/docs\/native-setup\.md#prepare-a-fresh-fixture/,
  );
  assert.match(
    await read("templates/install.html"),
    /updates\.html#alpha13-tools-title/,
  );
});

test("alpha14 tools guide upgrades from alpha13 and keeps alpha13 as the earlier step", async () => {
  const updates = await read("templates/updates.html");
  const html = section(updates, "alpha14-tools-title");
  const copy = text(html);
  assert.match(copy, /Upgrade from alpha\.13 to alpha\.14/);
  assert.match(copy, /alpha\.13 tools/i);
  assert.match(copy, /same configuration, registration, store/);
  assert.match(copy, /both tools directories/);
  assert.match(copy, /Revert update/);
  assert.match(copy, /fixture_preflight/);
  assert.match(html, /href="\/install\.html#manual"/);
  assert.match(html, /#continuing-development-and-future-daedlo-updates/);
  assert.match(copy, /same Playwright dependencies and manager contract/);
  assert.match(copy, /CommandDescriptor[^.]*struct literal[^.]*writes: None/);
  assert.match(copy, /short excerpt of the page's visible text/);
  assert.match(copy, /Set pageEvidence: false in your project/);
  assert.match(copy, /in a createAdapter project run with the alpha\.14 CLI/);
  assert.match(
    copy,
    /managed installation keeps neither unless its launcher passes pageEvidence: true/,
  );
  assert.ok(
    updates.indexOf('id="alpha14-tools-title"') <
      updates.indexOf('id="alpha13-tools-title"'),
    "Put the current upgrade above the earlier one.",
  );
  const earlier = section(updates, "alpha13-tools-title");
  assert.match(text(earlier), /Earlier upgrade from alpha\.12 to alpha\.13/);
  assert.match(earlier, /releases\/tag\/v0\.1\.4-alpha\.13/);
  assert.doesNotMatch(
    earlier,
    /href="\/install\.html#manual"/,
    "The install page serves the current kit, not alpha.13.",
  );
  const changes = section(
    await read("templates/install.html"),
    "alpha-changes-title",
  );
  assert.match(changes, /updates\.html#alpha14-tools-title/);
  assert.match(text(changes), /Alpha\.14[^.]*Chrome tab/);
  assert.match(text(changes), /short excerpt of the page's visible text/);
  assert.match(text(changes), /set pageEvidence: false in your project/);
  assert.match(text(changes), /does not pass in a createAdapter project/);
  assert.match(
    text(changes),
    /own createSession[^.]*managed launcher keep neither unless they pass pageEvidence: true/,
  );
  assert.match(
    text(changes),
    /first failed check, if your project records one/,
  );
  assert.match(text(changes), /up to 1,000 completed runs/);
});
