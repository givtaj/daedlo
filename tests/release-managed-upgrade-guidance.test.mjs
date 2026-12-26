import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

for (const path of [
  "docs/public-downloads/START_HERE.md",
  "docs/public-downloads/AGENT_START.md",
]) {
  test(`${path} requires the alpha.14 tools bootstrap and keeps native fixture preflight`, async () => {
    const guide = (
      await fs.readFile(new URL("../" + path, import.meta.url), "utf8")
    ).replace(/\s+/g, " ");
    assert.match(guide, /alpha\.14[\s\S]*tools bootstrap/i);
    assert.match(
      guide,
      /runtime-only update keeps the previous controller and setup tools/i,
    );
    assert.match(guide, /preflight --config/);
    assert.match(guide, /acceptance, health and live/i);
    assert.match(guide, /status poll/i);
    assert.match(guide, /playwrightBrowsersPath/);
    assert.match(guide, /draftState/);
    assert.match(guide, /safely stop the authenticated old owner/i);
    assert.match(
      guide,
      /same configuration, registration, store, publisher trust and checkpoint/i,
    );
    assert.match(guide, /cannot repair an already running older controller/i);
    assert.match(guide, /docs\/managed-abandonment\.md/);
    assert.match(guide, /docs\/model-migration\.md/);
  });

  test(`${path} says the CLI report keeps every completed run`, async () => {
    const guide = (
      await fs.readFile(new URL("../" + path, import.meta.url), "utf8")
    ).replace(/\s+/g, " ");
    assert.match(guide, /final session view and every completed run/);
    assert.match(guide, /private persistence evidence/);
  });

  test(`${path} says how a managed model gains the field the core requires`, async () => {
    const read = (file) =>
      fs.readFile(new URL("../" + file, import.meta.url), "utf8");
    assert.match(
      await read("crates/daedlo-engine/src/lib.rs"),
      /pub struct CommandDescriptor \{[^}]*pub writes: Option<bool>/,
      "Without this field in the core, remove the guides' note about it",
    );
    assert.match(
      (await read(path)).replace(/\s+/g, " "),
      /struct literal adds `writes: None`\. In a managed installation, .*registered model source .*\*\*Install update\*\*/,
    );
  });
}

for (const [path, guide] of [
  ["README.md", "docs/public-downloads/START_HERE.md"],
  ["docs/alpha-release.md", "public-downloads/START_HERE.md"],
  // Ships in the tools package, which does not carry the kit's guides. The
  // alpha.14 kit has no order yet, so the link leads to the current guide.
  [
    "docs/releases.md",
    "https://github.com/givtaj/daedlo/blob/main/docs/public-downloads/START_HERE.md",
  ],
]) {
  test(`${path} sends a managed installation to the order in START_HERE.md`, async () => {
    const root = new URL("../", import.meta.url);
    const text = (await fs.readFile(new URL(path, root), "utf8")).replace(
      /\s+/g,
      " ",
    );
    assert.ok(
      text.includes(
        `A managed installation must follow the order in [\`START_HERE.md\`](${guide}).`,
      ),
      `${path} must not give \`writes: None\` without saying where the order is`,
    );
    const file = guide.replace(/^https:.*\/blob\/main\//, "../");
    await fs.access(new URL(file, new URL(path, root)));
  });
}

test("the shipped install guide names this release for standalone Swagger", async () => {
  const read = (path) =>
    fs.readFile(new URL("../" + path, import.meta.url), "utf8");
  const { version } = JSON.parse(await read("packages/runtime/package.json"));
  const guide = (await read("docs/releases.md")).replace(/\s+/g, " ");
  const release = version.split("-")[1];
  assert.ok(
    guide.includes(
      `standalone Swagger, install the matching ${release} runtime`,
    ),
    `docs/releases.md does not name ${release}`,
  );
});
