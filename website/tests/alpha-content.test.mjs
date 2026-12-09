import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { compareNinjaVersions } from "../../scripts/release/ninja-catalog.mjs";
import { PRODUCTION_RENEWAL_POLICY } from "../../scripts/release/ninja-renew.mjs";
const sourceWebsite = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const website = resolve(process.env.DAEDLO_WEBSITE_ROOT ?? sourceWebsite);
const read = (path) => readFile(resolve(website, path), "utf8");
const flat = (html) => html.replace(/\s+/g, " ");

test("homepage release label matches the publisher's pinned kit", async () => {
  const current = Object.keys(PRODUCTION_RENEWAL_POLICY.assets)
    .sort(compareNinjaVersions)
    .at(-1);
  const home = flat(await read("public/index.html"));
  const release = home.match(
    /<section\b[^>]*\bid="latest-release"[^>]*>(.*?)<\/section>/i,
  )?.[1];
  assert.ok(release, "Visitors must be able to identify the current release.");
  const advertisedVersion = release.match(/Available now\s*·\s*([^\s<]+)/)?.[1];
  assert.equal(
    advertisedVersion,
    current,
    "The public release label must match the latest kit pinned for publication.",
  );
  assert.ok(
    release.includes(
      `href="https://github.com/givtaj/daedlo/releases/tag/v${current}"`,
    ),
    "The current release must point to its matching tag.",
  );
  if (process.env.DAEDLO_WEBSITE_ROOT) {
    const install = await read("public/install.html");
    const zip = `daedlo-${current}.zip`;
    assert.ok(
      install.includes(`href="/downloads/${current}/${zip}"`),
      "The staged installer must offer the advertised kit.",
    );
    assert.ok(
      install.includes(PRODUCTION_RENEWAL_POLICY.assets[current][zip].sha256),
      "The staged installer must identify the pinned archive bytes.",
    );
  }
});

test("alpha home and install state the supported assisted release scope", async () => {
  for (const file of ["public/index.html", "templates/install.html"]) {
    const html = flat(await read(file));
    const setup =
      file === "public/index.html"
        ? html.match(
            /<section\b[^>]*\bid="preview"[^>]*>(.*?)<\/section>/i,
          )?.[1]
        : html;
    assert.ok(setup, "The homepage must identify the supported setup.");
    assert.match(
      setup,
      /assisted[^<]*macOS arm64[^<]*coding agent such as Codex, Claude Code or Gemini CLI/i,
      `${file}: visitors need the supported assisted alpha path`,
    );
    assert.doesNotMatch(
      html,
      /publication pending|alpha candidate/i,
      `${file}: release copy must not retain stale candidate status`,
    );
    assert.doesNotMatch(html, /In Codex or Claude Code|this unchanged kit/i);
  }
});

test("alpha install explains concrete changes and remaining onboarding limits", async () => {
  const html = flat(await read("templates/install.html"));
  for (const text of [
    /cleared text stays empty/i,
    /Pause and Stop[^<]*final evidence/i,
    /negative case/i,
    /relaunch/i,
    /no coding agent has run the first-run prompt with a person watching yet/i,
    /cannot undo a request already sent/i,
  ])
    assert.match(html, text);
  assert.match(html, /0\.1\.2-rc\.1[^<]*11 October 2026/i);
  assert.doesNotMatch(html, /Verified on macOS arm64/);
  assert.match(html, /Previous alpha\.2 release checks on 21 October 2026/i);
  assert.doesNotMatch(
    html,
    /publication pending|will include a dated verification/i,
  );
  assert.match(html, /Release &amp; verification metadata/);
  assert.match(html, /dated verification record/i);
});

test("native supervisor fixes require a separate tools bootstrap and current safety proof", async () => {
  const updates = flat(await read("templates/updates.html"));
  assert.match(updates, /observation failure/i);
  assert.match(updates, /runtime update[^.]*keeps[^.]*tools/i);
  assert.match(updates, /safely stop[^.]*authenticated[^.]*owner/i);
  assert.match(
    updates,
    /same configuration[^.]*store[^.]*trust[^.]*checkpoint/i,
  );
  assert.match(updates, /cannot[^.]*hot-reload[^.]*adapter/i);
  const install = flat(await read("templates/install.html"));
  assert.match(install, /failed observation[^.]*stopped ownership/i);
});

test("archived demo and prior preview retain their original copied bytes", async () => {
  const baseline = JSON.parse(
    await readFile(
      resolve(sourceWebsite, "tests/fixtures/historical-public-files.json"),
      "utf8",
    ),
  );
  const retained = baseline.files;
  assert.equal(retained.length, 11);
  // The public-launch update makes demo.html an index of recordings. Retain the
  // exact original page at its dated archive URL; never replace its old digest.
  for (const f of retained)
    assert.equal(
      createHash("sha256")
        .update(await readFile(resolve(website, f.archivedPath ?? f.path)))
        .digest("hex"),
      f.sha256,
      `${f.archivedPath ?? f.path}: historic evidence/download must be immutable`,
    );
});

test("alpha tools installation stays inside the extracted kit even inside an npm workspace", async () => {
  const html = flat(await read("templates/install.html"));
  assert.ok(
    html.includes(
      'npm install --prefix "$driver_kit/installed-tools" --workspaces=false',
    ),
    "The public install command must explicitly isolate npm prefix and disable workspaces",
  );
});

test("retained alpha.2 metadata supports its explicitly historical release claims", async () => {
  const metadata = JSON.parse(
    await read("public/downloads/0.1.4-alpha.2/release.json"),
  );
  assert.equal(metadata.version, "0.1.4-alpha.2");
  assert.equal(metadata.source.dirty, false);
  assert.equal(
    metadata.archive.sha256,
    "b9555b6b237ac437f62b984f6994e3ef12ba4e8f95b730f52c9aa9313a375ee1",
  );
  const v = metadata.verification;
  assert.equal(v.date, "2026-10-21");
  assert.equal(v.sourceCi.status, "PASS");
  assert.equal(v.sourceCi.commit, metadata.source.commit);
  assert.deepEqual(v.sourceCi.nodeVersions, [22, 24]);
  assert.equal(v.exactInstalledPackage.status, "PASS");
  assert.equal(v.exactInstalledPackage.cleanup, "PASS");
  assert.deepEqual(
    [
      v.exactInstalledPackage.browserApiGroups,
      v.exactInstalledPackage.cliCases,
      v.exactInstalledPackage.finalizationCases,
      v.exactInstalledPackage.browserControlCases,
    ],
    [8, 10, 25, 9],
  );
  assert.equal(v.realApplication.status, "PASS");
  assert.deepEqual(
    [
      v.realApplication.acceptanceCheckpoints,
      v.realApplication.rustTests,
      v.realApplication.nodeTests,
    ],
    [7, 13, 7],
  );
  assert.equal(v.realApplication.postRunIntegrity, "PASS");
  assert.equal(v.installer.status, "PASS");
  assert.equal(v.installer.nestedWorkspacePreserved, true);
  assert.ok(v.limits.some((limit) => /not the application server/.test(limit)));
});
