import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const sourceSite = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const site = resolve(process.env.DAEDLO_WEBSITE_ROOT ?? sourceSite, "public");
const sampleCommit = "585d09a4beef70dd1eea571d6b82d7680a1b46f6";
const plain = (html) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
const wordCount = (html) => plain(html).split(" ").filter(Boolean).length;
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
  assert.match(sample, /npm ci[\s\S]*playwright install --no-remove chromium[\s\S]*npm run sample:save/);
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
    html.indexOf('href="/docs/universal"') > html.indexOf('id="troubleshooting"'),
    "The separate Universal prerelease belongs below the first-run material.",
  );
  assert.equal(
    html.split('href="/docs/universal"').length,
    2,
    "Offer the separate Universal prerelease once, below the first-run material.",
  );
  const universal = html.match(/<a\b[^>]*href="\/docs\/universal"[^>]*>/)?.[0];
  assert.doesNotMatch(
    universal,
    /aria-label/,
    "The visible text, including that it is a separate prerelease, is the link's name.",
  );
  assert.ok(
    plain(
      html.match(
        /<a\b[^>]*href="\/docs\/universal"[^>]*>([\s\S]*?)<\/a>/,
      )?.[1] ?? "",
    ).includes("A separate prerelease."),
    "The link's own text must say that Universal is a separate prerelease.",
  );
  const main = html.slice(html.indexOf("<main"));
  assert.doesNotMatch(
    main.slice(0, main.indexOf('<section id="sample-save"')),
    /href="\/install(?:\.html)?(?:#[^"]*)?"/,
    "Nothing in the docs should send a reader to the agent route before the sample.",
  );
  const sample = html.match(/<section id="sample-save"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.match(sample, /Node\.js 22 or 24/);
  assert.doesNotMatch(
    sample,
    /24\.22\.2|22\.23\.4|11\.21\.2/,
    "Do not turn testers away with exact patch pins that CI does not need.",
  );
  assert.match(sample, /without a coding agent/i);
  assert.match(sample, /macOS or Linux/);
  assert.match(sample, /rustup\.rs/);
  assert.match(sample, /build-essential/);
  assert.match(sample, /Both checks have already finished/);
  assert.match(sample, /Discard draft/);
  assert.match(sample, /untested/);
  assert.doesNotMatch(sample, /(?:Node(?:\.js)?|npm)[^.]{0,20}\d+\.\d+\.\d+/);
  assert.doesNotMatch(sample, /\bYou watch\b/);
  const copy = sample.replace(/<[^>]*>/g, "").replace(/\s+/g, " ");
  for (const sentence of [
    "The sample has been run on Apple silicon Macs and, in CI, on Ubuntu 24.04. Intel Macs and Windows are untested. Node 26 has not been tried. The pinned Playwright has no Chromium build for macOS 13, Ubuntu 20.04, Debian 11 or anything older.",
    "The third command prints Building the disposable note model… and then a Still building line every 10 seconds while Rust builds the model.",
    "With everything cached, a run took about seven seconds on an Apple silicon Mac.",
    "The sample runs from source, so its reports name the source’s runtime version, which can differ from the released kit.",
    "Rust is not installed means no cargo command was found on this terminal’s PATH: install rustup as the message says and open a new terminal.",
    "If a version manager offers to switch to the Node version in the source’s .nvmrc, either answer works.",
    "Allow network access for the first dependency, toolchain and Chromium downloads. On an Apple silicon Mac they took about 1.2 GB of disk space, most of it outside the folder.",
    "Intel Macs and Windows are untested. Node 26 has not been tried. The pinned Playwright has no Chromium build for macOS 13, Ubuntu 20.04, Debian 11 or anything older.",
    "Press Ctrl+C in the terminal to close the viewer and dispose of the notes. Do this before you close the terminal window: closing the window alone leaves the sample running in the background. If that happened, end it with pkill -f sample-save/project.mjs. Both JSON files stay",
    "To remove the sample afterwards, delete the folder. Chromium (~/Library/Caches/ms-playwright on macOS, ~/.cache/ms-playwright on Linux) and the Rust toolchain stay, because other projects may use them. If nothing else on your computer needs Rust 1.96.0, also run rustup toolchain uninstall 1.96.0.",
    "On Debian or Ubuntu, if the browser reports missing libraries, use npx playwright install --no-remove --with-deps chromium (system packages may require administrator access).",
    "Playwright does not support chromium on mac13, or the same message with another system name, means the operating system is too old for the pinned browser. For a missing Chromium executable,",
    "On macOS or Linux, have Node.js 22 or 24 with npm, rustup and a C linker installed (Xcode Command Line Tools on macOS, build-essential on Debian or Ubuntu). Open a new terminal after installing rustup. The sample does not run on macOS 13, Ubuntu 20.04, Debian 11 or anything older. It runs locally without a coding agent, an account or Docker.",
    "When it is ready it prints a Daedlo monitor: URL. That address is the viewer.",
    "The sample reads back one matching note from its API.",
    "Execution is rejected, the error code is recipe_disabled and the effect is not_attempted.",
    "Both checks have already finished, so the final result should say Rejected, with a Refused label. That refusal is the expected result.",
    "If the command exits, read the first error in the terminal, find it in this list, correct it and run npm run sample:save again.",
    "For a Rust or linker error, check rustup show active-toolchain in the extracted folder and your native build tools.",
    "Follow this page for the sample, not the README inside the ZIP: its install command lacks --no-remove and can delete browsers that other projects use. Its Contribute from source section also names exact Node and npm versions and extra build steps that the sample does not need.",
  ])
    assert.ok(copy.includes(sentence), `The sample section is missing: ${sentence}`);
  assert.doesNotMatch(
    copy,
    /If Linux reports missing browser libraries/,
    "The dependency installer uses apt-get, so name Debian or Ubuntu.",
  );
  const removal =
    "<p>To remove the sample afterwards, delete the folder. Chromium (<code>~/Library/Caches/ms-playwright</code> on macOS, <code>~/.cache/ms-playwright</code> on Linux) and the Rust toolchain stay, because other projects may use them. If nothing else on your computer needs Rust 1.96.0, also run <code>rustup toolchain uninstall 1.96.0</code>.</p>";
  const closing = sample.indexOf("<p>Press Ctrl+C in the terminal");
  const closingEnd = sample.indexOf("</p>", closing) + "</p>".length;
  assert.ok(closing >= 0, "The sample section must say how to close the viewer.");
  assert.equal(
    sample.slice(closingEnd).trimStart().slice(0, removal.length),
    removal,
    "The removal steps follow the closing paragraph directly.",
  );
  assert.ok(
    sample.indexOf(removal) < sample.indexOf("<h3>No viewer URL?</h3>"),
    "The removal steps come before the troubleshooting heading.",
  );
  assert.ok(
    sample.includes(
      `href="https://github.com/givtaj/daedlo/archive/${sampleCommit}.zip"`,
    ),
    "Keep the reviewed sample commit.",
  );
  assert.ok(
    copy.includes(
      `open a terminal in the extracted daedlo-${sampleCommit.slice(0, 7)}… folder`,
    ),
    "Name the folder the reviewed commit's ZIP extracts to.",
  );
  const start = sample.indexOf("<h3>Start the sample</h3>");
  assert.ok(start >= 0, "The sample section needs its Start the sample heading.");
  assert.ok(
    wordCount(
      sample.slice(start + "<h3>Start the sample</h3>".length, sample.indexOf("<pre>", start)),
    ) <= 90,
    "Keep the three commands near the top of the sample section.",
  );
  for (const [, tag, body] of sample.matchAll(
    /<(p|li|dd)\b[^>]*>([\s\S]*?)<\/\1>/g,
  ))
    assert.ok(
      wordCount(body) <= 75,
      `A <${tag}> in the sample section has more than 75 words: ${plain(body)}`,
    );
  const errors = [...sample.matchAll(/<ul class="docs-errors">([\s\S]*?)<\/ul>/g)];
  assert.equal(errors.length, 1, "The sample section needs one list of errors.");
  const items = [...errors[0][1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(
    (match) => plain(match[1]),
  );
  const starts = [
    "Rust is not installed means",
    "Playwright does not support chromium on mac13",
    "For a missing Chromium executable",
    "On Debian or Ubuntu, if the browser reports missing libraries",
    "For a Rust or linker error",
  ];
  assert.equal(items.length, starts.length);
  starts.forEach((beginning, index) =>
    assert.ok(
      items[index].startsWith(beginning),
      `Error ${index + 1} should start with "${beginning}": ${items[index]}`,
    ),
  );
  assert.deepEqual(
    [...sample.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map((match) =>
      plain(match[1]),
    ),
    [
      "Start the sample",
      "Read the two reports",
      "No viewer URL?",
      "What it downloads and where it has run",
    ],
  );
  assert.doesNotMatch(
    sample,
    /watch (?:both|the two) checks/i,
    "Both sample checks finish before the viewer starts, so nobody watches them.",
  );
});

test("the setup routes state what is assisted and what is unverified", async () => {
  const html = await docs();
  assert.doesNotMatch(html, /verified on Apple silicon/i);
  const setup = html
    .match(/<section id="setup"[^>]*>([\s\S]*?)<\/section>/)?.[1]
    ?.replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ");
  assert.ok(setup, "The docs need their setup section.");
  assert.match(setup, /assisted alpha for Apple silicon Macs/);
  assert.ok(
    setup.includes(
      "Browser app with your coding agent Open your application repository in your coding agent (Codex, Claude Code, Gemini CLI or a similar one) on an Apple silicon Mac with macOS 14 or later. Run the agent on that Mac, not as a cloud task: the viewer opens at a local address.",
    ),
    "The browser route must name the macOS floor and rule out cloud tasks.",
  );
  assert.ok(
    setup.includes(
      "Codex’s sandbox cannot start Chromium, so approve Codex’s request to run the Daedlo launch outside it.",
    ),
    "On 12 December 2026 Codex built a working integration but its sandbox kept Chromium from starting.",
  );
  assert.match(setup, /unverified on Linux and Intel Macs/);
  assert.match(setup, /one case the app should refuse/);
  assert.match(
    setup,
    /writes its report when you press Ctrl\+C once, and the file keeps every completed run of that launch, so give each launch a new report file name/,
  );
  for (const sentence of [
    "They need a POSIX shell, so Windows is out for now, and they are unverified on Linux and Intel Macs. On Linux or an Intel Mac, the sample save is the only step for now.",
    "Have Node.js 22 or 24 with npm, and Rust and Cargo 1.96+ through rustup.",
    "add one line naming your flow, the result you expect, one case the app should refuse and where test writes are safe.",
    "During the first run, your agent starts Daedlo three times: for the flow, for the negative case and for a repeat. Each time it gives you the viewer’s local address and waits until you say you are watching. Open the address again each time, because an earlier viewer tab does not reconnect. After the flow, your agent tells you where to check the result yourself.",
    "In the viewer a refused case shows as Rejected, or stops early with its last step marked Needs attention. Either is the expected result when nothing was written. Your agent keeps that viewer open until you say you have seen it.",
    "A write also requires explicit permission. The standalone project leaves a write’s effect uncertain; to have it read back, use a custom project with verifyEffect, as the installed README describes.",
  ])
    assert.ok(setup.includes(sentence), `The setup section is missing: ${sentence}`);
});

test("a missing first-run report is explained before managed recovery", async () => {
  const html = await docs();
  const jumps =
    html.match(/<ul class="docs-jumps" aria-label="Troubleshooting topics">([\s\S]*?)<\/ul>/)?.[1] ?? "";
  assert.deepEqual(
    [...jumps.matchAll(/>([^<]+)<\/a>/g)].map((match) => match[1]),
    ["Uncertain save", "Lost observation (managed)", "Missing report"],
  );
  const missing = html.slice(
    html.indexOf('<h3 id="missing-report">'),
    html.indexOf("</section>", html.indexOf('<h3 id="missing-report">')),
  );
  assert.match(missing, /<h3 id="missing-report">A report is missing<\/h3>/);
  const paragraphs = [...missing.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((match) =>
    match[1].replace(/<[^>]*>/g, ""),
  );
  assert.match(paragraphs[0], /^On a first run with the plain daedlo CLI, the file named by --report is written once, when you press Ctrl\+C/);
  assert.ok(
    paragraphs[0].includes(
      "On a first run with the plain daedlo CLI, the file named by --report is written once, when you press Ctrl+C in the CLI’s terminal, and it keeps every completed run of that launch.",
    ),
  );
  const uncertain = html.slice(
    html.indexOf('<h3 id="uncertain-save">'),
    html.indexOf('<h3 id="lost-observation">'),
  );
  assert.ok(
    plain(uncertain).includes(
      "For future runs, the adapter can await that proof in evidence() and report it from effectStatus() before finalization.",
    ),
  );
  assert.match(paragraphs[1], /^After you add managed updates, use the same alpha\.12 owner to check status for an incomplete archive\./);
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
