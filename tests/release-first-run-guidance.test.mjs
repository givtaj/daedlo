import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const position = (text, needle, message) => {
  const index = text.indexOf(needle);
  assert.notEqual(index, -1, message);
  return index;
};

test("a new reader meets the sample save before the Codex route", async () => {
  const readme = await read("README.md");
  const commands = position(
    readme,
    "npm ci\nnpx playwright install chromium\nnpm run sample:save",
    "The README must show the three sample commands themselves.",
  );
  const codexRoute = position(
    readme,
    "https://daedlo.com/install",
    "The README must still link the assisted route for a reader's own app.",
  );
  assert.ok(
    commands < codexRoute,
    "Show the sample that needs no Codex before the Codex route.",
  );

  const sample = readme.slice(
    readme.lastIndexOf("\n## ", commands),
    codexRoute,
  );
  assert.match(sample, /macOS or Linux/);
  assert.match(sample, /Node\.js 22 or 24/);
  assert.match(sample, /No Codex/i);
  assert.doesNotMatch(
    sample,
    /\d+\.\d+\.\d+/,
    "Do not turn testers away with exact patch pins that CI does not need.",
  );
  assert.match(
    readme,
    /verified on Apple silicon Macs only/i,
    "Tell other readers that the Codex route is not verified for them.",
  );

  const scripts = JSON.parse(await read("package.json")).scripts;
  assert.equal(
    typeof scripts["sample:save"],
    "string",
    "The documented sample command must exist.",
  );

  const index = await read("docs/README.md");
  assert.ok(
    position(index, "https://daedlo.com/docs#sample-save") <
      position(index, "https://daedlo.com/install#agent"),
    "The docs index should offer the sample before the assisted route.",
  );
});

test("the first flow starts without the managed layer", async () => {
  const guide = await read("docs/agent-onboarding.md");
  assert.match(
    guide,
    /Start a new QA integration with the plain\s+runtime CLI/,
    "The first flow should need no registration.",
  );
  assert.doesNotMatch(
    guide,
    /managed\s+contract\s+from\s+the\s+outset/,
    "Do not send a first run through managed registration and updates.",
  );
  assert.match(
    await read("README.md"),
    /first run uses the plain `daedlo` CLI/,
    "The README should say the first run needs no managed setup.",
  );
});

test("the tester guide times each step and records every request for help", async () => {
  assert.match(await read("README.md"), /\]\(docs\/tester-guide\.md\)/);
  assert.match(await read("docs/README.md"), /\]\(tester-guide\.md\)/);

  const guide = await read("docs/tester-guide.md");
  assert.match(guide, /Start a timer/);
  assert.match(guide, /every time\s+help was needed/i);
  assert.match(guide, /Would you use this again\?/);
  assert.match(
    guide,
    /Leave out\s+passwords, private URLs, customer data and raw traces/,
    "Returned notes must stay free of private material.",
  );
  assert.ok(
    position(guide, "https://daedlo.com/docs#sample-save") <
      position(guide, "https://daedlo.com/install#agent"),
    "Every tester starts with the sample save.",
  );
  assert.match(
    guide,
    /Only on an Apple silicon Mac with Codex/,
    "Say who the own-app step is verified for.",
  );
  const words = guide.split(/\s+/).filter(Boolean).length;
  assert.ok(
    words <= 600,
    `The tester guide should stay short; this one has ${words} words.`,
  );
});
