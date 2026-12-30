import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const position = (text, needle, message) => {
  const index = text.indexOf(needle);
  assert.notEqual(index, -1, message);
  return index;
};
const section = (text, heading) => {
  const start = position(text, heading, `Missing heading ${heading}.`);
  const end = text.indexOf("\n## ", start + heading.length);
  return text.slice(start, end === -1 ? undefined : end);
};

test("no public text can delete another project's browsers", async () => {
  // Playwright removes the builds it thinks unused, other projects' included,
  // unless install is told not to. Nothing stops uninstall.
  const texts = execFileSync("git", ["ls-files", "*.md", "*.html", "*.txt"], {
    cwd: root,
    encoding: "utf8",
  });
  // Dated records say what was run. Universal carries a fixed older copy.
  const fixed =
    /^(docs\/(plan|verification)\.md|packages\/universal\/vendor\/)/;
  const found = [];
  for (const path of texts.trim().split("\n"))
    if (!fixed.test(path))
      for (const [index, line] of (await read(path)).split("\n").entries())
        for (const [command] of line.matchAll(
          /(?:playwright|cli\.js)["']? +(?:install\b(?! +--no-remove)|uninstall\b)/g,
        ))
          found.push(`${path}:${index + 1} ${command}`);
  assert.deepEqual(found, []);
});

test("a new reader meets the sample save before the agent route", async () => {
  const readme = await read("README.md");
  const commands = position(
    readme,
    "npm ci\nnpx playwright install --no-remove chromium\nnpm run sample:save",
    "The README must show the three sample commands themselves.",
  );
  const agentRoute = position(
    readme,
    "https://daedlo.com/install",
    "The README must still link the assisted route for a reader's own app.",
  );
  assert.ok(
    commands < agentRoute,
    "Show the sample that needs no coding agent before the agent route.",
  );

  const sample = readme.slice(
    readme.lastIndexOf("\n## ", commands),
    agentRoute,
  );
  assert.match(sample, /macOS or Linux/);
  assert.match(sample, /Node\.js 22 or 24/);
  assert.match(sample, /No coding agent/i);
  assert.doesNotMatch(
    sample,
    /\d+\.\d+\.\d+/,
    "Do not turn testers away with exact patch pins that CI does not need.",
  );
  assert.match(sample, /rustup/);
  assert.match(sample, /C linker/);
  assert.match(
    sample,
    /Both checks finish\s+before the viewer opens/,
    "Say that the viewer opens on the finished result.",
  );
  assert.match(
    sample,
    /Intel\s+Macs and Windows are untested/,
    "Say where the sample has not been run.",
  );
  assert.match(
    sample,
    /Intel\s+Macs and Windows are untested\.\s+Node\s+26\s+has\s+not\s+been\s+tried\.\s*\n?\[Sample walkthrough\]/,
    "Say that the newest Node line has not been tried.",
  );
  const flatSample = sample.replace(/\s+/g, " ");
  for (const sentence of [
    "The sample does not run on macOS 13, Ubuntu 20.04, Debian 11 or anything older.",
    "Stop it with Ctrl+C before you close the terminal.",
  ])
    assert.ok(
      flatSample.includes(sentence),
      `The README sample section is missing: ${sentence}`,
    );
  const verify = section(readme, "## Verify your first flow").replace(
    /\s+/g,
    " ",
  );
  assert.ok(
    verify.includes(
      "This route is an assisted alpha for Apple silicon Macs with a coding agent.",
    ),
    "Name the agent route as an assisted alpha where the route starts.",
  );
  assert.ok(verify.includes("Run the agent on that Mac, not as a cloud task."));
  assert.ok(
    verify.includes("Gemini CLI has not yet run it"),
    "Update this sentence together with docs/verification.md once Gemini CLI has run the prompt.",
  );
  assert.ok(
    verify.includes(
      "approve Codex's request to run the launch outside its sandbox",
    ),
    "Codex's sandbox kept Chromium from starting on 12 December 2026.",
  );
  assert.ok(verify.includes("have Node 22 or 24, npm"));
  for (const link of [
    "[Get started page](https://daedlo.com/install)",
    "[setup guide](https://daedlo.com/updates#setup-title)",
  ])
    assert.ok(
      readme.replace(/\s+/g, " ").includes(link),
      `The README version notes need ${link}`,
    );
  assert.match(
    readme,
    /assisted alpha for Apple silicon Macs with a coding agent/,
    "Name the agent route as an assisted alpha.",
  );
  assert.match(
    readme,
    /Linux, Intel\s+Macs and Windows are unverified/,
    "Tell other readers that the agent route is not verified for them.",
  );
  assert.doesNotMatch(
    readme,
    /\bverified on Apple silicon/i,
    "No tester has run the first-run prompt; do not call the route verified.",
  );
  assert.match(
    readme,
    /does not need\s+these exact versions/,
    "Keep the contributor pins from reading as sample requirements.",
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
  assert.match(index, /Ubuntu 24\.04; Intel Macs and Windows are untested/);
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
  assert.match(
    guide,
    /deliberately leaves out native\s+setup/,
    "The guide should keep native setup out of the first-run prompt.",
  );

  const complete = section(guide, "## Complete the first onboarding");
  assert.ok(
    complete.startsWith(
      "## Complete the first onboarding\n\nA first flow uses the plain CLI and report procedure below.",
    ),
    "The first onboarding should lead with the plain CLI procedure.",
  );
  assert.doesNotMatch(
    complete,
    /For tools that include `daedlo-native`/,
    "Do not send a first run to native setup because the tools ship it.",
  );

  const flatComplete = complete.replace(/\s+/g, " ");
  assert.ok(
    flatComplete.includes(
      "pointing to a fresh file in a git-ignored report directory that you create before launch",
    ),
    "Create the git-ignored report directory before launch.",
  );
  assert.ok(
    guide
      .replace(/\s+/g, " ")
      .includes("The plain CLI navigates before constructing its adapter"),
    "Call the first-run CLI the plain CLI.",
  );

  const handoff = section(guide, "## Worked first-flow handoff");
  for (const cell of [
    "The sample read back one matching note from its API.",
    "error code `recipe_disabled`",
  ])
    assert.ok(
      handoff.includes(cell),
      `The worked handoff table needs: ${cell}`,
    );
  for (const needle of [
    "node_modules/.bin/daedlo",
    "--report",
    "npm run sample:save",
  ])
    assert.ok(
      handoff.includes(needle),
      `The worked handoff should show the plain first flow: ${needle}`,
    );
  assert.ok(
    position(handoff, "node_modules/.bin/daedlo") <
      position(handoff, "native.mjs start"),
    "Show the plain CLI launch before the managed launch.",
  );

  const row = (await read("README.md"))
    .split("\n")
    .find((line) => line.startsWith("| A journey through your app"));
  assert.ok(row, "The README table should keep the browser journey row.");
  assert.ok(
    row.includes("The `daedlo` CLI command for your project."),
    "The first result to run again is the plain CLI command.",
  );
  assert.match(row, /later/, "The managed viewer comes later.");

  const skill = await read("skills/daedlo/SKILL.md");
  assert.ok(
    skill.replace(/\s+/g, " ").includes("it needs no registration"),
    "The shipped skill should say the first flow needs no registration.",
  );
  assert.match(
    skill,
    /For a first flow, launch with the plain runtime CLI/,
    "The shipped skill should start a first flow on the plain CLI.",
  );
  assert.doesNotMatch(
    skill,
    /If the selected tools include `lib\/native\.mjs`/,
    "Do not send a first run to native setup because the tools ship it.",
  );
});

test("the plain CLI report is written on Ctrl+C and keeps the launch's runs", async () => {
  const readme = await read("README.md");
  assert.match(
    readme,
    /The plain CLI writes its report when you stop it with Ctrl\+C/,
  );
  assert.match(
    readme,
    /each\s+report keeps up to 1,000 completed runs of that launch/,
  );
  assert.doesNotMatch(readme, /holds only the last run/);
  assert.match(readme, /use a new report file for every launch/);
  assert.match(
    readme,
    /Keep\s+the\s+reports,\s+the\s+steps\s+that\s+reset\s+your\s+test\s+data\s+and\s+the\s+launch\s+command/,
  );

  const index = await read("docs/README.md");
  const trouble = section(
    index,
    "## What do I check when something goes wrong?",
  );
  assert.ok(
    position(trouble, "**A first-run report is missing.**") <
      position(trouble, "**The save finished with an uncertain effect.**"),
    "Put the first-run report problem first.",
  );
  assert.match(
    trouble,
    /writes the `--report` file once, when you stop it with Ctrl\+C/,
  );
  assert.match(trouble, /report directory existed before launch/);
  assert.ok(
    trouble.includes("and it keeps up to 1,000 completed runs of that launch."),
    "Say how many runs of that launch the report keeps.",
  );
  assert.match(
    trouble,
    /\*\*After you add managed updates: the managed viewer lost observation\.\*\*/,
  );
  assert.match(
    trouble,
    /\*\*After you add managed updates: a managed report failed to archive\.\*\*/,
  );
  assert.match(index, /Keep the tested launch command and the reports/);

  const guide = await read("docs/agent-onboarding.md");
  assert.ok(
    guide.includes("[Get started](https://daedlo.com/install)"),
    "Link Get started at the top of the page, where the sample comes first.",
  );
  assert.ok(!guide.includes("[Get started](https://daedlo.com/install#agent)"));
  assert.match(
    section(guide, "## Complete the first onboarding"),
    /The report file keeps up to\s+1,000 completed runs in `runs`, so the flow and the negative case can share one\s+report file/,
  );
});

test("the support page says anyone can open an issue", async () => {
  const support = await read("SUPPORT.md");
  assert.match(support, /Anyone can open an\s+issue\./);
  assert.doesNotMatch(support, /available only to people with access/);
  assert.match(support, /support@daedlo\.com/);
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
    /Only on an Apple silicon Mac with a coding agent/,
    "Say who the own-app step is verified for.",
  );
  assert.ok(
    position(guide, "## Before you start") <
      position(guide, "## Keep two records"),
    "Ask about the tester's setup before the records start.",
  );
  assert.match(guide, /wait for their reply before you begin/);
  assert.match(guide, /Each time you get stuck/);
  assert.match(
    guide,
    /answering its questions\s+and approving its requests do not count, but correcting it or telling it to\s+try again does/,
  );
  assert.match(
    guide,
    /add one\s+line naming the flow/,
    "Tell the tester to give the agent the flow.",
  );
  assert.match(
    guide.slice(0, guide.indexOf("## If you are running the session")),
    /paste it into your agent with your app's repository open\.\s+Run\s+the\s+agent\s+on\s+that\s+Mac,\s+not\s+as\s+a\s+cloud\s+task\./,
    "Tell the tester to run the agent on their Mac, because the viewer is local.",
  );
  for (const line of [
    "Minutes from opening the site to typing the first command:",
    "Minutes from the first command to both reports open:",
    "Result: worked / worked with help / stopped / not started",
    "Minutes from pasting the prompt to the first flow you checked yourself:",
    "Minutes from pasting the prompt to the agent's final report:",
    "Setup attempts the agent reported (1 means nothing was rerun):",
    "How you checked the result yourself:",
    "If skipped, the flow you would have checked:",
    "step | expected | what happened | what got it moving",
    "Every time help was needed, one line each:",
    "Release named in the prompt (for example 0.1.4-alpha.13):",
    "Minutes from pasting the prompt to the first viewer address:",
    "Result: worked / worked with help / finished but not passed / stopped / skipped",
    "Repeat, a few days later",
  ])
    assert.ok(guide.includes(line), `The return form needs: ${line}`);
  const flat = guide.replace(/\s+/g, " ");
  for (const sentence of [
    "Set aside up to an hour and use disposable test data.",
    "On Windows, wait for their reply before you begin.",
    "Without a coding agent that runs commands on your own Mac, such as Codex, Claude Code or Gemini CLI, do step 1 only.",
    "For step 2, prepare before the session: one existing flow, the result you expect, one case the app should refuse and a test environment.",
    "This step is for macOS 14 or later, or Linux, and needs no coding agent and no account.",
    "You are done when the viewer shows **Rejected**, the editor shows `Pending draft` and you have opened `saved.json` and `rejected.json`.",
    "To watch a save run, click **Discard draft** in the viewer, then **Save an example note**.",
    "Press Ctrl+C before you close the terminal.",
    "If the app needs a sign-in, use a throwaway test account and keep its login in a git-ignored file or in environment variables.",
    "Each time your agent starts Daedlo (for the flow, the refused case and the repeat) it should give you the viewer's address and wait until you say you are watching; a run can be over in a few seconds.",
    "Open the new address each time: an earlier viewer tab does not reconnect.",
    "After the flow and the refusal it should wait again. Check the result yourself where it says.",
    "In the viewer a refused case shows as Rejected, or stops early with its last step marked Needs attention. Either is the expected result.",
    "You are done when you watched the flow run, checked the result yourself, read your agent's check that the refused case wrote nothing and got its final report.",
    "If you stop early, ask your agent to stop Daedlo and anything else it started.",
    "Keep the sample folder and what your agent created, which its final report lists: in a few days you will be asked to run both once more.",
  ])
    assert.ok(
      flat.includes(sentence),
      `The tester guide is missing: ${sentence}`,
    );
  assert.ok(
    section(guide, "## Step 2").includes(
      "Only on an Apple silicon Mac with a coding agent.",
    ),
    "The Apple silicon condition belongs to step 2.",
  );
  assert.ok(
    position(guide, "For step 2, prepare before the session") <
      position(guide, "## Keep two records"),
    "Preparation for step 2 happens before the timer starts.",
  );
  const facilitator = position(guide, "## If you are running the session");
  const running = guide.slice(facilitator);
  assert.ok(
    running
      .replace(/\s+/g, " ")
      .includes(
        "Before the first session, run the Get started prompt yourself once on a throwaway app, with the agent your first tester will use.",
      ),
    "The host runs the prompt once, with the first tester's agent, before any tester does.",
  );
  assert.match(running, /stop at the same time limit/);
  assert.match(running, /Later|later/);
  assert.ok(
    running
      .replace(/\s+/g, " ")
      .includes(
        "A few days later, ask them to repeat the sample and, if they did step 2, their flow with the commands the agent left in the integration's README, and to add the date, minutes and result to the form.",
      ),
    "Say where the commands for the later repeat are.",
  );
  // In the last rehearsal two of four READMEs failed when a block was pasted
  // whole into a stock macOS zsh, or pasted twice in one terminal. All four
  // ran this way.
  assert.ok(
    running
      .replace(/\s+/g, " ")
      .includes(
        "For the flow, ask them to open a new terminal in the app's repository and to paste one command at a time, leaving out lines that start with `#`.",
      ),
    "Say how to paste the commands for the later repeat.",
  );
  assert.match(
    running,
    /On macOS 13, Ubuntu 20\.04,\s+Debian 11 or anything older, the browser download fails, because the pinned\s+Playwright has no Chromium build for them\./,
    "Name the systems the pinned browser does not support.",
  );

  const count = (text) => text.split(/\s+/).filter(Boolean).length;
  const words = count(guide);
  // The guide gained the moments where the agent waits (now at each of its three launches), the sign-in note, what counts as help in step 2, the later repeat and how to paste its commands.
  // Naming a coding agent instead of Codex, and asking the host to run the prompt once per agent, added 39 words.
  assert.ok(
    words <= 1240,
    `The tester guide should stay short; this one has ${words} words.`,
  );
  const testerWords = count(guide.slice(0, facilitator));
  assert.ok(
    testerWords <= 880,
    `The tester's part should stay short; it has ${testerWords} words.`,
  );
});

test("the README says who Daedlo is for, that it is free, and what to expect", async () => {
  const readme = (await read("README.md")).replace(/\s+/g, " ").trim();
  assert.match(
    readme,
    /you can show\.\*\* Free and open source\. Daedlo is a local browser QA workbench for developers who build a web app with a coding agent\. /,
  );
  assert.match(
    readme,
    / ## Questions and problems \[Open an issue on GitHub\]\(https:\/\/github\.com\/givtaj\/daedlo\/issues\/new\)\. Everyone can read it, so leave out passwords and private data\. We read every message, but we can't promise an answer or a date\.$/,
  );
});

test("the README, the pages and the tester guide tell the same story", async () => {
  const install = await read("website/templates/install.html");
  const guide = await read("docs/tester-guide.md");

  const prompt = install.match(
    /<pre\b[^>]*\bid="onboarding-prompt"[^>]*>([\s\S]*?)<\/pre/,
  )?.[1];
  assert.ok(prompt, "The install template must carry the first-run prompt.");
  assert.match(
    prompt,
    /how many setup attempts/i,
    "The prompt must ask the agent for the number the tester guide records.",
  );
  assert.match(guide, /Setup attempts the agent reported/);

  for (const path of [
    "README.md",
    "docs/README.md",
    "docs/tester-guide.md",
    "docs/agent-onboarding.md",
    "website/templates/install.html",
    "website/templates/updates.html",
    "website/public/index.html",
    "website/public/docs.html",
    "website/public/guide.html",
  ])
    assert.doesNotMatch(
      await read(path),
      /\bverified on Apple silicon/i,
      `${path} must not call the first-run route verified.`,
    );

  const commands = [
    "npm ci",
    "npx playwright install --no-remove chromium",
    "npm run sample:save",
  ].join("\n");
  assert.ok(
    (await read("website/public/docs.html")).includes(
      "Managed registration and updates are not available for Swagger.",
    ),
    "The docs must keep Swagger out of managed registration and updates.",
  );
  for (const path of [
    "README.md",
    "website/public/docs.html",
    "website/public/index.html",
    "website/templates/install.html",
  ])
    assert.ok(
      (await read(path)).includes(commands),
      `${path} must show the three sample commands in order.`,
    );

  const stepTwo = install
    .match(/<ol\b[^>]*class="onboarding-steps"[^>]*>([\s\S]*?)<\/ol>/)?.[1]
    ?.match(/<li>[\s\S]*?<\/li>\s*<li>([\s\S]*?)<\/li>/)?.[1];
  assert.ok(stepTwo, "Get started needs its step 02.");
  for (const [name, text] of [
    ["docs/tester-guide.md", guide],
    ["Get started step 02", stepTwo],
    [
      "website/public/onboarding.js",
      await read("website/public/onboarding.js"),
    ],
  ])
    assert.ok(
      text.replace(/\s+/g, " ").includes("where test writes are safe"),
      `${name} must ask where test writes are safe.`,
    );

  const label = guide.match(/press \*\*([^*]+)\*\*/)?.[1];
  assert.equal(label, "Copy agent prompt");
  const button = install.match(
    /<button\b[^>]*\bid="copy-onboarding-prompt"[^>]*>([\s\S]*?)<\/button>/,
  )?.[1];
  assert.equal(
    button?.replace(/\s+/g, " ").trim(),
    label,
    "The tester guide must name the copy button as the page labels it.",
  );
});
