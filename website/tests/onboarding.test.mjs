import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { renderInstallTemplate } from "../scripts/stage-release.mjs";

const sourceWebsite = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const plain = (html) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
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
  assert.match(handoff, /\(1 means nothing had to be rerun\)/);
  assert.match(
    handoff,
    /href="\/updates\.html#setup-title">Managed updates and rollback/,
  );
});

test("the three steps ask for the flow, its result and one refused case", async () => {
  const html = await template();
  const steps = html
    .match(/<ol\b[^>]*class="onboarding-steps"[^>]*>([\s\S]*?)<\/ol>/)?.[1]
    ?.replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
  assert.ok(steps, "Get started needs its three steps.");
  assert.ok(
    steps.includes(
      "Copy the prompt below and paste it there. Add one line naming the flow, the result you expect, one case the app should refuse and where test writes are safe. If the app needs a sign-in, say where a throwaway test login is kept. Your agent handles installation and the project integration.",
    ),
  );
  assert.ok(
    steps.includes(
      "Your agent gives you the viewer’s local address and waits until you say you are watching; a run can be over in seconds. Then check the result yourself where it points you, and keep the commands to run it again.",
    ),
  );
  const agent = html.match(
    /<section\b[^>]*\bid="agent"[^>]*>[\s\S]*?<p class="prompt-intro">([\s\S]*?)<\/p>/,
  )?.[1];
  assert.ok(agent, "The agent card needs its requirements line.");
  assert.match(agent, /^Assisted alpha for Apple silicon Macs with a coding agent such as Codex, Claude Code or Gemini CLI\./);
  assert.match(agent, /<code class="nowrap">cargo \+1\.96\.0<\/code>/);
  assert.equal(
    plain(agent),
    "Assisted alpha for Apple silicon Macs with a coding agent such as Codex, Claude Code or Gemini CLI. Run the agent on the Mac itself, not as a cloud task or a chat in a browser. Have Node.js 22 or 24 with npm, and Rust and Cargo 1.96+ through rustup, because the kit builds with cargo +1.96.0. Playwright fetches its matching Chromium separately, and that build needs macOS 14 or later.",
  );
  assert.match(
    agent,
    /Playwright fetches its matching Chromium separately, and that build needs macOS 14 or later\.$/,
  );
});

test("the note under the prompt says the prompt is new and where to report problems", async () => {
  const html = await template();
  const note = html.match(
    /<\/pre\s*>\s*<\/details>\s*<p class="install-note">([\s\S]*?)<\/p>/,
  )?.[1];
  assert.ok(
    note,
    "The note belongs directly below the prompt's disclosure, where it stays visible.",
  );
  const copy = plain(note);
  assert.ok(
    copy.includes(
      "This first run uses the plain daedlo CLI and skips managed setup.",
    ),
  );
  assert.ok(
    copy.includes(
      "The prompt is new. Claude Code rehearsed an earlier wording end to end on small test apps with no one watching. Codex ran an earlier wording once on a small test app, also with no one watching: it built a working integration, but its sandbox kept Chromium from starting. When Codex asks to run the launch outside its sandbox, approve it. Gemini CLI has not run it yet.",
    ),
    "Update this sentence together with docs/verification.md once Gemini CLI has run the prompt, or an agent has run it with a person watching.",
  );
  assert.ok(
    copy.includes(
      "If your agent stalls or goes wrong, write to support@daedlo.com and say which agent and where.",
    ),
    "Tell a tester where to report a run that stalled.",
  );
  const links = [...note.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/g)];
  const support = links.find(
    (match) => plain(match[2]) === "support@daedlo.com",
  );
  assert.ok(support, "The note needs its support address.");
  assert.match(
    support[1],
    /\bhref="mailto:support@daedlo\.com\?subject=Daedlo%20first-run%20prompt"/,
  );
  const managed = links.find(
    (match) => plain(match[2]) === "Add managed updates",
  );
  assert.ok(managed, "The note needs its Add managed updates link.");
  assert.match(managed[1], /\bhref="\/updates\.html#setup-title"/);
});

test("the outcome list and the closing callout say what a tester can rely on", async () => {
  const html = await template();
  const outcomes = [
    ...(
      html.match(/<ul class="onboarding-outcomes">([\s\S]*?)<\/ul>/)?.[1] ?? ""
    ).matchAll(/<li>([\s\S]*?)<\/li>/g),
  ].map((match) => match[1]);
  assert.equal(outcomes.length, 3);
  assert.match(outcomes[1], /^<strong>What was refused\?<\/strong>/);
  assert.equal(
    plain(outcomes[1]),
    "What was refused? Try a relevant negative case. If the app should reject a write, check that its write count stayed the same. In the viewer a refused case shows as Rejected, or stops early with its last step marked Needs attention. Either is the expected result when nothing was written.",
  );
  assert.match(outcomes[2], /^<strong>Can you repeat it\?<\/strong>/);
  assert.equal(
    plain(outcomes[2]),
    "Can you repeat it? Keep the launch command, the steps that reset your test data and the saved reports. Rerun the flow and compare the evidence.",
  );
  const license = html.match(
    /<section\b[^>]*aria-labelledby="license-title"[^>]*>([\s\S]*?)<\/section>/,
  )?.[1];
  const callout = license?.match(
    /<div class="guide-callout">([\s\S]*?)<\/div>/,
  )?.[1];
  assert.ok(callout, "Get started needs its closing callout.");
  assert.equal(
    plain(callout),
    "Start small. Linux, Intel Macs and Windows remain unverified, and no coding agent has run the first-run prompt with a person watching yet. Fresh OS/toolchain installation and unfamiliar-framework coverage are outside this alpha. Onboarding without help from the Daedlo team has not been observed yet. An installed kit begins your application’s acceptance work.",
  );
});

test("the get-started introductions do not call the agent route verified", async () => {
  const html = await template();
  const paragraphs = [
    ...html.matchAll(
      /<p class="(?:guide-intro|prompt-intro)">([\s\S]*?)<\/p>/g,
    ),
  ].map((match) => plain(match[1]));
  assert.equal(
    paragraphs.length,
    3,
    "Check the guide introduction and both card introductions.",
  );
  for (const paragraph of paragraphs)
    assert.doesNotMatch(paragraph, /(?<!un)verified/i);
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

test("both prompts match their reviewed text", async () => {
  const fixtures = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "fixtures",
  );
  for (const [html, id, fixture] of [
    [await template(), "onboarding-prompt", "first-run-prompt.txt"],
    [await updatesTemplate(), "managed-prompt", "managed-update-prompt.txt"],
  ])
    assert.equal(
      promptFrom(html, id),
      (await readFile(resolve(fixtures, fixture), "utf8")).trim(),
      "Changing a prompt changes what an agent does on a tester's machine. Update the fixture deliberately, rehearse the prompt again, and check the sentences under the prompt and in README.md that say which agent ran which wording.",
    );
});

test("both prompts address whichever agent runs them", async () => {
  const first = promptFrom(await template());
  const managed = promptFrom(await updatesTemplate(), "managed-prompt");
  for (const prompt of [first, managed]) {
    assert.doesNotMatch(
      prompt,
      /this Codex chat/,
      "The prompts are pasted into other agents too.",
    );
    assert.match(prompt, /application repository open in this session/);
  }
  // The published kit's files were written for Codex. Each prompt carries one
  // sentence that tells another agent how to read them.
  assert.ok(
    first.includes(
      "These files name Codex; follow them as whichever agent you are, and install the skill where you load project skills, or skip that and say so.",
    ),
    "Tell another agent how to read the kit's Codex wording.",
  );
  assert.ok(
    managed.includes(
      "Those docs name Codex: if you are another agent, follow them as yourself and, where they say Codex Browser, give me the address to open in my own browser.",
    ),
    "Tell another agent how to read the managed guide's Codex wording.",
  );
});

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
    "Copy agent prompt",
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
  // The prompt grew because two rehearsals showed that a run was over before anyone could watch it, and one rehearsal rebuilt its model twice over typed input. Later audits showed that a tester could watch only the first of three launches, that the commands left behind did not always rerun when pasted, and that two agents counted setup attempts differently.
  // Opening the prompt to agents other than Codex added one sentence about the kit's Codex wording: 602 words became 627.
  // A second look at a save, the open viewer after the refused case and the browser option took the place of a longer opening and of what the install block says about itself: 630 words.
  assert.ok(
    words <= 630,
    `A first-run prompt may have at most 630 words; this one has ${words}.`,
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
  const skip =
    "Skip native setup, managed registration, the update feed and Ninja-Update in this run, even where the installed files recommend them.";
  assert.ok(
    prompt.includes(skip),
    "Keep the whole skip sentence, including where the installed files disagree.",
  );
  assert.doesNotMatch(
    prompt.replace(skip, ""),
    /regist|Ninja-Update|update feed|native setup|managed/i,
    "Outside the skip sentence, the first-run prompt must not bring the managed layer back.",
  );
  for (const sentence of [
    "Use disposable test data; this setup does not authorize new application features or production writes.",
    "If I have not named the flow, its expected result and one case the app should refuse, propose the missing ones and wait for my answer before downloading anything.",
    "Use a durable fresh directory outside the application and any npm workspace.",
    "before extraction or execution; stop on mismatch.",
    "For every scoped npm install use both --prefix and --workspaces=false.",
    "Run the agreed flow yourself through the viewer's POST /command (see the installed docs/contracts.md).",
    "Relaunch, run the negative case and check independently that nothing was written, also a few seconds later.",
    "Keep that viewer open until I say I have seen the refusal.",
    // The guides inside the alpha.14 kit still install Chromium without it.
    "Install Chromium with --no-remove, or other projects can lose their browsers.",
    "Stop with Ctrl+C: only then is the report written, with every completed run of that launch.",
    "close only owned resources.",
    "The flow passes only with outcome success and, for a save, effect saved and read back; the negative case passes only when refused with nothing written.",
    "Say how many setup attempts you needed: 1 plus each install, build, launch or flow run repeated after a failure; name each failed command.",
    "Inspect this repository's instructions, tooling and any accepted Daedlo models and flows.",
    "Already set up here? Verify and reuse that integration and its own launcher instead of steps 2 and 3; never replace it.",
    "Give each launch a new report file in a git-ignored directory you create first.",
    "List what you created, changed or installed, inside and outside this repository.",
    "Do not call this project ready from a download or an example fixture alone.",
    "Preserve unrelated dirty work, dependencies, services, live browser sessions and application data.",
    "Keep any test login out of tracked files and reports.",
    "That digest is the website's release receipt.",
    "Build a separate QA integration inside this repository for the plain runtime CLI, using examples/starter as the reference.",
    "Model checks rerun before each typed character: keep command_available state-only (it gets no parameters) and let authorize accept a partly typed field.",
    "At every launch, tell me the printed URL of its visible local viewer and wait until I say I am watching before running anything: a stopped viewer's tab never reconnects.",
    "For a save, independently read back the persisted record for that exact operation; await that proof in adapter.evidence() and report it from adapter.effectStatus() before finalizing the run, then check it again after a few seconds, then after reload.",
    "Tell me where to check the result myself and wait for my reply.",
    "In the integration's README, leave launch and flow commands that work when pasted again (new report file, fresh fixture data), fixture steps, kit path and report paths, free of credentials.",
    "Confirm the application's own manifests and lockfiles are unchanged.",
  ])
    assert.ok(
      prompt.includes(sentence),
      `The first-run prompt is missing the sentence: ${sentence}`,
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

test("the website README states the same prompt word cap and entrypoints", async () => {
  const readme = (
    await readFile(resolve(sourceWebsite, "README.md"), "utf8")
  ).replace(/\s+/g, " ");
  assert.ok(readme.includes("It has at most 630 words"));
  assert.ok(
    readme.includes(
      "The browser-app setup links to the first-run prompt on the get-started page. Managed setup has its own prompt on the updates page.",
    ),
  );
  assert.ok(
    readme.includes(
      "The website tests check these on a staged site; `tests/release-website-content.test.mjs` runs the ones that need no staged release in the full pull-request CI job, which runs for every change outside `docs/plan.md` and `docs/verification.md`.",
    ),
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
  assert.match(html, /open your application repository in your coding agent/i);
  const firstStep = html.match(
    /<ol\b[^>]*class="onboarding-steps"[^>]*>\s*<li>([\s\S]*?)<\/li>/i,
  )?.[1];
  const firstInstruction = firstStep?.match(/<p>([\s\S]*?)<\/p>/i)?.[1];
  assert.equal(
    firstInstruction
      ?.replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
    "Open your application repository in your coding agent on your own Mac, not in a cloud task. Choose one existing flow you want to verify.",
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

test("the sample save comes before the agent route on the get-started page", async () => {
  const html = await template();
  const sample = html.match(
    /<section\b[^>]*\bid="sample"[^>]*>([\s\S]*?)<\/section>/,
  )?.[1];
  assert.ok(sample, "Get started needs a sample-save step of its own.");
  assert.match(
    sample,
    /href="\/docs#sample-save"/,
    "Link the docs for the reports and troubleshooting.",
  );
  const copy = sample.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  assert.match(copy, /macOS or Linux/);
  const intro = sample.match(/<p class="prompt-intro">([\s\S]*?)<\/p>/)?.[1];
  assert.ok(intro, "The sample card needs its introduction.");
  assert.equal(
    plain(intro),
    "Three commands run a disposable note editor on macOS or Linux, with no coding agent, account or Docker. One save succeeds and a second is refused. You open the viewer on the result and read both reports.",
  );
  const steps = [
    ...(
      sample.match(/<ol class="run-steps">([\s\S]*?)<\/ol>/)?.[1] ?? ""
    ).matchAll(/<li>([\s\S]*?)<\/li>/g),
  ].map((match) => match[1]);
  assert.deepEqual(
    steps.map((step) => plain(step.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? "")),
    ["Download the sample", "Run three commands", "Open the viewer it prints"],
  );
  assert.ok(
    plain(steps[0]).includes(
      "You need Node.js 22 or 24 with npm, rustup and a C linker (Xcode Command Line Tools on a Mac). The sample does not run on macOS 13, Ubuntu 20.04, Debian 11 or anything older.",
    ),
    "State the requirements in the download step.",
  );
  assert.equal(
    plain(
      sample.match(/<span class="section-number">([\s\S]*?)<\/span>/)?.[1] ??
        "",
    ),
    "START HERE / NO AGENT NEEDED",
  );
  assert.match(copy, /three commands/i);
  for (const later of ['class="onboarding-steps"', 'id="onboarding-prompt"'])
    assert.ok(
      html.indexOf('id="sample"') < html.indexOf(later),
      `The sample save must precede ${later}.`,
    );
  assert.doesNotMatch(
    copy,
    /\bwatch\b/i,
    "Both sample checks finish before the viewer starts, so nobody watches them.",
  );
  assert.doesNotMatch(
    copy,
    /(?:Node(?:\.js)?|npm)[^.]{0,20}\d+\.\d+\.\d+/,
    "Name supported major versions, not the contributor's exact pins.",
  );
  const guideIntro = html
    .match(/<p\b[^>]*class="guide-intro"[^>]*>([\s\S]*?)<\/p>/)?.[1]
    ?.replace(/\s+/g, " ");
  assert.ok(guideIntro, "Get started needs its introduction paragraph.");
  assert.match(
    guideIntro,
    /assisted alpha for macOS arm64 \(Apple silicon Macs\) with a coding agent such as Codex, Claude Code or Gemini CLI/,
  );
  assert.match(
    guideIntro,
    /Linux, Intel Macs and Windows are unverified/,
    "Tell other testers that the agent route is unverified for them.",
  );
  assert.doesNotMatch(
    html,
    /\bverified on Apple silicon/i,
    "No tester has run the first-run prompt, so do not call it verified.",
  );
});

test("get started shows the sample's commands, its result and the tester invitation", async () => {
  const html = await template();
  const sample = html.match(
    /<section\b[^>]*\bid="sample"[^>]*>([\s\S]*?)<\/section>/,
  )?.[1];
  assert.ok(sample, "Get started needs its sample section.");
  const commands = [
    "npm ci",
    "npx playwright install --no-remove chromium",
    "npm run sample:save",
  ].join("\n");
  assert.ok(
    sample.includes(`<pre data-copy><code>${commands}</code></pre>`),
    "Show the three commands on the page, in one block the Copy button reads.",
  );
  assert.match(html, /<script defer src="\/copy\.js"><\/script>/);
  const docs = await readFile(resolve(website, "public/docs.html"), "utf8");
  const zip = docs.match(
    /href="(https:\/\/github\.com\/givtaj\/daedlo\/archive\/([0-9a-f]{40})\.zip)"/,
  );
  assert.ok(zip, "The docs name the reviewed sample ZIP.");
  assert.ok(
    sample.includes(`href="${zip[1]}"`),
    "Get started offers the same sample ZIP as the docs.",
  );
  assert.ok(
    sample.includes(`daedlo-${zip[2].slice(0, 7)}…`),
    "Name the folder the ZIP extracts to.",
  );
  assert.ok(
    sample.indexOf("<pre data-copy>") < sample.indexOf('class="invite"'),
    "The invitation follows the commands.",
  );
  const copy = plain(sample);
  assert.match(copy, /prints a progress line every 10 seconds/);
  assert.match(copy, /the first run took under a minute/);
  assert.match(copy, /Press Ctrl\+C in the terminal before you close it\./);
  assert.match(
    sample,
    /<img\b[^>]*\bsrc="\/sample-rejected\.png"[^>]*\balt="The viewer’s result panel:/,
  );
  // The invitation is the homepage's, repeated word for word.
  const home = await readFile(resolve(website, "public/index.html"), "utf8");
  const invitation = (page) =>
    page
      .match(/<div class="invite" id="testers">([\s\S]*?)<\/div>\s*<\/div>/)?.[0]
      ?.replace(/\s+/g, " ");
  assert.ok(invitation(sample), "Repeat the tester invitation under the commands.");
  assert.equal(invitation(sample), invitation(home));
  assert.match(
    invitation(sample),
    /href="mailto:support@daedlo\.com\?subject=Daedlo%20sample%20save&amp;body=/,
  );
});

test("the agent card summarises the prompt and keeps its full text in a disclosure", async () => {
  const html = await template();
  const agent = html.match(
    /<section\b[^>]*\bid="agent"[^>]*>([\s\S]*?)<\/section>/,
  )?.[1];
  assert.ok(agent, "Get started needs its agent card.");
  const points = [
    ...(
      agent.match(
        /<div class="prompt-summary">[\s\S]*?<ol\b[^>]*>([\s\S]*?)<\/ol>/,
      )?.[1] ?? ""
    ).matchAll(/<li>([\s\S]*?)<\/li>/g),
  ].map((match) => plain(match[1]));
  assert.equal(points.length, 5, "Summarise the prompt in five lines.");
  const prompt = promptFrom(html);
  // Each line names something the prompt itself asks for.
  for (const [index, summary, source] of [
    [0, "before downloading anything", "before downloading anything"],
    [1, "SHA-256", "Verify its SHA-256"],
    [2, "lockfiles unchanged", "manifests and lockfiles are unchanged"],
    [3, "nothing was written", "check independently that nothing was written"],
    [4, "PASS, FAIL, BLOCKED or NOT RUN", "PASS, FAIL, BLOCKED or NOT RUN"],
  ]) {
    assert.ok(points[index].includes(summary), `Summary line ${index + 1}`);
    assert.ok(prompt.includes(source), `The prompt still says: ${source}`);
  }
  const disclosure = agent.match(
    /<details\b([^>]*)>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/,
  );
  assert.ok(disclosure, "Keep the full prompt in a disclosure.");
  assert.doesNotMatch(disclosure[1], /\bopen\b/, "The disclosure starts closed.");
  assert.equal(plain(disclosure[2]), "Read the full prompt");
  assert.match(disclosure[3], /\bid="onboarding-prompt"/);
  const order = [
    'class="prompt-summary"',
    'id="copy-onboarding-prompt"',
    "<noscript",
    "<details",
  ].map((needle) => agent.indexOf(needle));
  assert.ok(
    order.every((at, index) => at >= 0 && (index === 0 || order[index - 1] < at)),
    "Summary, copy button, no-script guidance, then the full prompt.",
  );
  const script = await readFile(resolve(website, "public/onboarding.js"), "utf8");
  assert.match(
    script,
    /closest\("details"\)[\s\S]*?\.open = true[\s\S]*?prompt\.focus\(\)/,
    "A failed copy opens the disclosure before selecting the prompt.",
  );
});

test("copy feedback is specific to each prompt", async () => {
  const script = await readFile(resolve(website, "public/onboarding.js"), "utf8");
  for (const fragment of [
    '"onboarding-prompt"',
    '"copy-onboarding-prompt"',
    '"copy-status"',
    '"managed-prompt"',
    '"copy-managed-prompt"',
    '"managed-copy-status"',
    '"Copied. Paste it into your coding agent with your application project open, then add your flow, the result you expect, one case to refuse and where test writes are safe."',
    '"Copied. Paste this into your coding agent with your application project open."',
  ])
    assert.ok(script.includes(fragment), `onboarding.js is missing ${fragment}`);
  assert.match(
    script,
    /\[\s*"onboarding-prompt",\s*"copy-onboarding-prompt",\s*"copy-status",\s*"Copied\. Paste it into your coding agent with your application project open, then add your flow, the result you expect, one case to refuse and where test writes are safe\.",/,
  );
  assert.match(
    script,
    /\[\s*"managed-prompt",\s*"copy-managed-prompt",\s*"managed-copy-status",\s*"Copied\. Paste this into your coding agent with your application project open\.",/,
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
  const headings = [
    ...html.matchAll(/<(h[1-4]|summary)\b[^>]*>([\s\S]*?)<\/\1>/g),
  ].map((match) => plain(match[2]));
  assert.ok(headings.length > 0, "Get started needs its headings.");
  for (const heading of headings)
    assert.doesNotMatch(
      heading,
      /upgrade from|managed recovery|licen[cs]e history/i,
      `"${heading}" belongs on the updates page, not on get started.`,
    );
  assert.doesNotMatch(html, /MIT\s+and\s+Apache-2\.0/i);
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
  assert.match(
    buttons[0][1],
    /\shidden(?:[\s=>]|$)/,
    "The managed copy button stays hidden until its script runs.",
  );
  assert.equal(
    buttons[0][2].replace(/<[^>]*>/g, "").trim(),
    "Copy managed-update prompt",
  );
  assert.match(
    html,
    /<noscript\b[^>]*>[\s\S]*?(?:select|copy)[\s\S]*?<\/noscript\s*>/i,
  );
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
    ["safe restart", /must block restart/],
    [
      "rollback",
      /Rehearse upgrade, rejected-candidate preservation and rollback only when/,
    ],
    ["unsafe draft boundary", /unsaved or unknown drafts must block restart/],
    ["separate statuses", /PASS, FAIL, BLOCKED or NOT RUN/],
    ["separate later proof", /later proof[^.]*separate[^.]*original report/i],
    ["python preflight", /Preflight the documented Node, Rust, Python/],
    [
      "scope limit",
      /this step does not authorize new application features or production writes/,
    ],
    [
      "kit check",
      /If the kit is missing or is not {{VERSION}}, stop and tell me which release you found\./,
    ],
    ["newest compatible release", /newest compatible release the feed offers/],
    [
      "not ready from a download",
      /Do not call the managed installation ready from a signed download or a registration alone\./,
    ],
    ["key pin", /key {{KEY_ID}} from/],
  ])
    assert.match(prompt, pattern, `The managed prompt is missing ${label}.`);
  for (const sentence of [
    "Preserve unrelated dirty work, dependencies, services, live browser sessions and application data.",
    "Use disposable test data; this step does not authorize new application features or production writes.",
    "Swagger native managed onboarding and updates are unsupported; keep a standalone Swagger profile standalone.",
    "For every scoped npm install use both --prefix and --workspaces=false.",
    "These hooks are trusted code, not an OS sandbox: exclude production endpoints and credentials.",
    "Active/paused runs and unsaved or unknown drafts must block restart; startup only connects and observes, never replays flows.",
    "never replace the key from an unverified feed or bypass signature, expiry or compatibility checks.",
    "Keep its private loopback token local.",
    "If the old owner cannot safely stop, preserve it and follow the installed recovery guide; the new tools cannot retrofit an older running child.",
    "Revert selects the previous verified installation; it does not undo business writes or promise browser login/draft preservation.",
    "In the integration's README, leave the launch and update commands and pinned versions, and say whether the managed runner is still running and how to stop it.",
    "List what you created, changed or installed, inside and outside this repository.",
  ])
    assert.ok(
      prompt.includes(sentence),
      `The managed prompt is missing the sentence: ${sentence}`,
    );
  assert.ok(
    plain(html).includes(
      "First verify one flow with the first-run prompt; it runs through the plain daedlo CLI and needs no registration.",
    ),
  );
  assert.equal(
    plain(
      html.match(
        /<section\b[^>]*\bid="managed-setup"[^>]*>[\s\S]*?<p class="prompt-intro">([\s\S]*?)<\/p>/,
      )?.[1] ?? "",
    ),
    "Assisted alpha for macOS arm64 with a coding agent. Standalone Swagger profiles stay standalone.",
  );
  assert.doesNotMatch(
    prompt,
    /(?:complete|unlimited) (?:run |event )?history/i,
  );
  const intro = html
    .match(/<p\b[^>]*class="guide-intro"[^>]*>([\s\S]*?)<\/p>/)?.[1]
    ?.replace(/\s+/g, " ");
  assert.match(
    intro ?? "",
    /<a href="#setup-title">Set up managed updates<\/a> is a later step, after a first flow is verified\.\s*$/,
  );
  assert.match(
    html.replace(/\s+/g, " "),
    /Besides the first-run tools you also need Python 3, and the kit your first run left\./,
  );
  const note = plain(
    html.match(
      /<section\b[^>]*\bid="managed-setup"[^>]*>[\s\S]*?<\/pre\s*>\s*<p class="install-note">([\s\S]*?)<\/p>/,
    )?.[1] ?? "",
  );
  assert.ok(
    note.startsWith(
      "This prompt is new and no agent has run it yet. The kit’s managed setup guide was written for Codex. If it stalls or goes wrong, write to support@daedlo.com and say where.",
    ),
    "Update this sentence together with docs/verification.md once the managed prompt has been run.",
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
  const guide = await readFile(resolve(website, "public/guide.html"), "utf8");
  const routes = [
    ...(guide.match(/<ul class="guide-routes">([\s\S]*?)<\/ul>/)?.[1] ?? "")
      .matchAll(/<li>([\s\S]*?)<\/li>/g),
  ].map((match) => match[1].replace(/\s+/g, " "));
  assert.match(routes[0] ?? "", /<a href="\/docs#sample-save">/);
  assert.ok(
    (routes[0] ?? "").includes(
      "Start here. Three commands run a disposable note editor on macOS or Linux, with no coding agent or account. One save succeeds and a second is refused, and you read both reports.",
    ),
  );
  assert.match(routes[2] ?? "", /<a href="\/install\.html#agent">/);
  assert.ok(
    (routes[2] ?? "").includes(
      "On an Apple silicon Mac, open your project in your coding agent. Use the first-run prompt to run one existing flow in the local viewer and check its outcome.",
    ),
  );
  const bottom = guide.match(
    /<div class="guide-download">[\s\S]*?<a\b[^>]*>([\s\S]*?)<\/a\s*>/,
  )?.[1];
  assert.equal(
    bottom?.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim(),
    "Get started →",
  );
  const stands = guide.match(
    /<h2>Where this alpha stands<\/h2>\s*<p>[\s\S]*?<\/p>\s*<p>([\s\S]*?)<\/p>/,
  )?.[1];
  assert.equal(
    plain(stands ?? ""),
    "Application-specific integration or a configured Swagger profile is required. Linux, Intel Macs and Windows remain unverified, and no coding agent has run the first-run prompt with a person watching yet. Fresh OS/toolchain installation is outside this alpha, and onboarding without help from the Daedlo team has not been observed yet. Complete the handoff by preserving evidence, closing owned resources, then relaunching and repeating the flow.",
  );
  const result = guide
    .match(/<section\b[^>]*\bid="read-a-result"[^>]*>([\s\S]*?)<\/section>/)?.[1]
    ?.replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ");
  assert.ok(
    result?.includes(
      "On a first run through the plain daedlo CLI, the --report file is written when you press Ctrl+C once and keeps every completed run of that launch. Give each launch a new report file name. After you add managed updates, the managed integration keeps one session for execution, the viewer and run reports.",
    ),
  );
});
