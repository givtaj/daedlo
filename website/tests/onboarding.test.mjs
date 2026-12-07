import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { renderInstallTemplate } from "../scripts/stage-release.mjs";

const sourceWebsite = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const website = resolve(process.env.DAEDLO_WEBSITE_ROOT ?? sourceWebsite);
const template = () =>
  readFile(resolve(website, "templates/install.html"), "utf8");
const metadata = (version, digest) => ({
  version,
  archive: { bytes: 206234, sha256: digest },
  tools: {
    file: `tools/browser-driver-tools-${version}.tgz`,
    sha256: "b".repeat(64),
  },
  bundle: {
    manifestSha256: "c".repeat(64),
    artifacts: {
      runtime: { name: "@browser-driver/runtime" },
      engine: { name: "browser-driver-engine" },
    },
  },
});
test("first-flow handoff points from recorded proof to a worked repeat run", async () => {
  const html = await template();
  const handoff =
    html.match(/<section\b[^>]*\bid="run"[^>]*>([\s\S]*?)<\/section>/)?.[1] ??
    "";
  assert.ok(
    handoff.includes("/demo.html#roots-recording"),
    "Show the dated Roots evidence beside the handoff.",
  );
  assert.match(handoff, /negative case/i);
  assert.match(handoff, /rerun/i);
  assert.match(handoff, /agent-onboarding\.md#worked-first-flow-handoff/);
});
function promptFrom(html, id = "onboarding-prompt") {
  const matches = [
    ...html.matchAll(
      new RegExp(
        `<pre\\b([^>]*\\bid=["']${id}["'][^>]*)>([\\s\\S]*?)<\\/pre\\s*>`,
        "g",
      ),
    ),
  ];
  assert.equal(
    matches.length,
    1,
    `The page needs exactly one complete, selectable ${id}.`,
  );
  assert.match(
    matches[0][1],
    /\btabindex=["']0["']/,
    "The prompt must be keyboard focusable.",
  );
  return matches[0][2]
    .replace(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .trim();
}

test("install has one accessible prompt, explicit copy control and live feedback", async () => {
  const html = await template();
  promptFrom(html);
  const buttons = [
    ...html.matchAll(
      /<button\b([^>]*\bid=["']copy-onboarding-prompt["'][^>]*)>([\s\S]*?)<\/button>/g,
    ),
  ];
  assert.equal(
    buttons.length,
    1,
    "There must be one copy action for the complete prompt.",
  );
  assert.match(buttons[0][1], /\btype=["']button["']/);
  assert.equal(
    buttons[0][2].replace(/<[^>]*>/g, "").trim(),
    "Copy Codex prompt",
  );
  const status = html.match(/<[^>]+\bid=["']copy-status["'][^>]*>/)?.[0];
  assert.ok(status, "Copy feedback must be present.");
  assert.match(status, /\brole=["']status["']/);
  assert.match(html, /<script\b[^>]*\bsrc=["']\/onboarding\.js["']/);
  assert.match(
    html,
    /<noscript\b[^>]*>[\s\S]*?(?:select|copy)[\s\S]*?<\/noscript\s*>/i,
  );
});

test("rendered prompt carries its selected HTTPS archive and exact digest without path placeholders", async () => {
  const html = await template();
  for (const [version, digest] of [
    [
      "0.1.4-alpha.3",
      "f569bc0c84bf1b7ac5efe59c610916ac8ab0d5bb3322ed520114d8880262b190",
    ],
    ["7.8.9-alpha.1", "d".repeat(64)],
  ]) {
    const rendered = renderInstallTemplate(
      html,
      metadata(version, digest),
    ).toString();
    const prompt = promptFrom(rendered);
    assert.ok(
      prompt.includes(
        `https://daedlo.com/downloads/${version}/daedlo-${version}.zip`,
      ),
      "The copied prompt must contain the complete selected HTTPS download URL.",
    );
    assert.ok(
      prompt.includes(digest),
      "The copied prompt must carry the independently pinned archive digest.",
    );
    assert.doesNotMatch(
      prompt,
      /{{|}}|\/absolute\/path\/to|REPLACE THE KIT PATH/i,
    );
    assert.match(prompt, /verif(?:y|ication)|check/i);
  }
});

test("first-run prompt covers install, one flow and one negative case", async () => {
  const prompt = promptFrom(
    renderInstallTemplate(
      await template(),
      metadata("0.1.4-alpha.3", "a".repeat(64)),
    ).toString(),
  );
  for (const [label, pattern] of [
    ["kit setup", /START_HERE\.md/],
    ["agent handoff", /AGENT_START\.md/],
    ["complete bundled skill", /skills\/browser-driver\/SKILL\.md/],
    ["installation reference", /references\/onboarding\.md/],
    [
      "current application",
      /(?:current|this|open(?:ed)?) (?:application|project|repository)|application project/i,
    ],
    ["preservation", /preserv(?:e|ing|ation)/i],
    ["application data", /data/i],
    ["accepted model", /model/i],
    ["adapter", /adapter/i],
    [
      "existing flow",
      /(?:existing|accepted|agreed)[\s\S]{0,100}flow|flow[\s\S]{0,100}(?:existing|accepted|agreed)/i,
    ],
    ["plain starter reference", /examples\/starter\b/],
    ["plain runtime CLI", /--project[\s\S]{0,40}--report/],
    ["visible browser evidence", /visible[\s\S]{0,50}(?:viewer|browser)/i],
    [
      "independent persistence",
      /independent[\s\S]{0,90}(?:persist|read)|(?:persist|read)[\s\S]{0,90}independent/i,
    ],
    [
      "asynchronous proof before finalization",
      /await[\s\S]{0,100}adapter\.effectStatus\(\)[^.]*before[^.]*finaliz/i,
    ],
    ["negative case", /negative|no-write|zero writes/i],
    ["relaunch proof", /relaunch/i],
    ["final report", /report/i],
    ["separate statuses", /PASS, FAIL, BLOCKED or NOT RUN/],
    ["counted setup attempts", /how many setup attempts/i],
  ])
    assert.match(prompt, pattern, `The first-run prompt is missing ${label}.`);
});

test("first-run prompt stays short and keeps the managed layer out of the first flow", async () => {
  const prompt = promptFrom(
    renderInstallTemplate(
      await template(),
      metadata("0.1.4-alpha.3", "a".repeat(64)),
    ).toString(),
  );
  const words = prompt.split(/\s+/).length;
  assert.ok(
    words <= 400,
    `A first-run prompt should stay under 400 words; this one has ${words}.`,
  );
  assert.deepEqual(
    prompt.match(/\b[a-f0-9]{64}\b/g),
    ["a".repeat(64)],
    "One pinned archive digest is enough; the verified kit carries the rest.",
  );
  assert.match(
    prompt,
    /skip native setup, managed registration[^.]*in this run/i,
    "Say plainly that managed setup is not part of the first flow.",
  );
  for (const [label, pattern] of [
    ["signed update feed", /updates\/preview\.json/],
    ["publisher trust pin", /update-trust/],
    ["managed launcher", /createManagedLaunch/],
    ["managed reference", /examples\/managed-starter/],
    ["registration guide", /docs\/ninja-update\.md/],
    ["upgrade drills", /rollback|revert|rehears/i],
    ["tools upgrade of an older installation", /old owner|signed checkpoint/i],
  ])
    assert.doesNotMatch(
      prompt,
      pattern,
      `The first-run prompt must not carry the ${label}.`,
    );
});

test("canonical agent prompt appears before manual installation and starts from the visitor's application", async () => {
  const html = await template();
  promptFrom(html);
  const position = html.indexOf('id="onboarding-prompt"');
  for (const id of ["verify", "tools", "manual"]) {
    const manual = html.indexOf(`id="${id}"`);
    assert.ok(
      manual >= 0 && position < manual,
      `The prompt must precede ${id} instructions.`,
    );
  }
  assert.match(html, /open your application repository in Codex/i);
  const firstStep = html.match(
    /<ol\b[^>]*class="onboarding-steps"[^>]*>\s*<li>([\s\S]*?)<\/li>/i,
  )?.[1];
  const firstInstruction = firstStep?.match(/<p>([\s\S]*?)<\/p>/i)?.[1];
  assert.equal(
    firstInstruction
      ?.replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
    "Open your application repository in Codex. Choose one existing flow you want to verify.",
    "Public installation must begin with the visitor's own application.",
  );
  assert.doesNotMatch(
    html,
    /<blockquote\b/i,
    "Do not retain a competing legacy onboarding prompt.",
  );
});

const updatesTemplate = () =>
  readFile(resolve(website, "templates/updates.html"), "utf8");

test("the sample save comes before the Codex route on the get-started page", async () => {
  const html = await template();
  const sample = html.match(
    /<section\b[^>]*\bid="sample"[^>]*>([\s\S]*?)<\/section>/,
  )?.[1];
  assert.ok(sample, "Get started needs a sample-save step of its own.");
  assert.match(sample, /href="\/docs#sample-save"/);
  const copy = sample.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  assert.match(copy, /macOS or Linux/);
  assert.match(copy, /no Codex/i);
  assert.match(copy, /three commands/i);
  for (const later of ['class="onboarding-steps"', 'id="onboarding-prompt"'])
    assert.ok(
      html.indexOf('id="sample"') < html.indexOf(later),
      `The sample save must precede ${later}.`,
    );
  assert.match(
    html.replace(/\s+/g, " "),
    /verified on Apple silicon Macs only/i,
    "Tell other testers that the Codex route is not verified for them.",
  );
});

test("get started leaves upgrades, recovery and licence history to the updates page", async () => {
  const html = await template();
  for (const moved of [
    'aria-labelledby="managed-recovery-title"',
    "abandon-review",
    "migrate-",
    "MIT AND Apache-2.0",
  ])
    assert.ok(
      !html.includes(moved),
      `${moved} belongs on the updates page, not in a first setup.`,
    );
  for (const target of [
    "/updates.html#setup-title",
    "/updates.html#license-title",
  ])
    assert.ok(html.includes(`href="${target}"`), `Missing link to ${target}`);
});

test("managed setup has its own later prompt on the updates page", async () => {
  const html = await updatesTemplate();
  const prompt = promptFrom(html, "managed-prompt");
  const buttons = [
    ...html.matchAll(
      /<button\b([^>]*\bid=["']copy-managed-prompt["'][^>]*)>([\s\S]*?)<\/button>/g,
    ),
  ];
  assert.equal(buttons.length, 1);
  assert.match(buttons[0][1], /\btype=["']button["']/);
  const status = html.match(/<[^>]+\bid=["']managed-copy-status["'][^>]*>/)?.[0];
  assert.ok(status, "Copy feedback must be present.");
  assert.match(status, /\brole=["']status["']/);
  assert.match(html, /<script\b[^>]*\bsrc=["']\/onboarding\.js["']/);
  assert.match(
    html,
    /href=["']\/install\.html#agent["']/,
    "Send first-time visitors to the first-run prompt.",
  );
  assert.doesNotMatch(
    html,
    /<blockquote\b|id=["'](?:onboarding-prompt|copy-onboarding-prompt)["']/i,
    "The managed prompt must not be confused with the first-run prompt.",
  );
  for (const [label, pattern] of [
    ["verified first flow as the prerequisite", /first flow[^.]*verified|verified[^.]*first flow/i],
    ["first-run entrypoint", /https:\/\/daedlo\.com\/install/],
    ["native setup guide", /docs\/native-setup\.md/],
    ["registration guide", /docs\/ninja-update\.md/],
    ["managed reference", /examples\/managed-starter/],
    ["managed contract", /docs\/managed-integration\.md/],
    ["evidence contract", /docs\/evidence-reporting\.md/],
    ["exact session", /return the exact session[^.]*injected runtime/i],
    ["managed launcher", /createManagedLaunch/],
    ["signed update feed", /{{FEED_URL}}/],
    ["bundled trust pin", /docs\/update-trust\/production\.json/],
    ["bounded reports", /16 completed reports[^.]*200 events/i],
    ["native immediate archive", /native[^.]*archive[^.]*immediate/i],
    ["archive failure blocks", /archive failure[^.]*block[^.]*retry-evidence/i],
    ["no replay", /without replaying[^.]*action/i],
    ["safe restart", /restart/i],
    ["rollback", /rollback|revert/i],
    ["unsafe draft boundary", /draft/i],
    ["separate statuses", /PASS, FAIL, BLOCKED or NOT RUN/],
  ])
    assert.match(prompt, pattern, `The managed prompt is missing ${label}.`);
  assert.doesNotMatch(
    prompt,
    /(?:complete|unlimited) (?:run |event )?history/i,
  );
});

test("homepage and integration guide retain discoverable installation entrypoints", async () => {
  for (const page of ["index.html", "guide.html"]) {
    const html = await readFile(resolve(website, "public", page), "utf8");
    assert.match(
      html,
      /href=["']\/install(?:\.html)?(?:#agent)?["']/,
      `${page} must lead to the one installation page.`,
    );
  }
});
