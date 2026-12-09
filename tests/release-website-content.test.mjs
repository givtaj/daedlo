import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const websiteTests = join(root, "website", "tests");

// These website tests need a staged release: release files downloaded by the
// publisher, or the version-specific tools block rendered into the install page.
// The committed tree has neither, so they are skipped here and run by the
// publisher on the staged site. Tests that only need the install and updates
// pages read their templates when nothing is staged, so they run here.
export const STAGED_RELEASE_TESTS = [
  "homepage release label matches the publisher's pinned kit",
  "archived demo and prior preview retain their original copied bytes",
  "retained alpha.2 metadata supports its explicitly historical release claims",
  "published tools block matches the version-specific verified setup instructions",
];

// Every website test expected to pass on the committed tree, one name per line,
// sorted. When a website test is added, renamed or removed on purpose,
// regenerate the list from a green run with UPDATE_COMMAND.
const EXPECTED_TESTS = join(
  root,
  "tests",
  "fixtures",
  "website-content-tests.txt",
);
const UPDATE_LIST = process.env.DAEDLO_UPDATE_WEBSITE_TEST_LIST === "1";
const UPDATE_COMMAND =
  "DAEDLO_UPDATE_WEBSITE_TEST_LIST=1 node --test tests/release-website-content.test.mjs";
const UPDATE_HINT = `If a website test was added, renamed or removed on purpose, regenerate tests/fixtures/website-content-tests.txt from a green run:\n${UPDATE_COMMAND}`;
const TIMEOUT_MS = 120_000;

// Renders written by staging. They are ignored by Git, so a checkout that has
// been staged must not lend them to this test.
const STAGED_OUTPUTS = new Set([
  "public/install.html",
  "public/updates.html",
  "public/downloads",
  "public/updates",
]);

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The TAP reporter escapes backslashes and "#" in test names.
const passingTests = (output) =>
  new Set(
    [...output.matchAll(/^ok \d+ - (.*)$/gm)].map((match) =>
      match[1].replace(/\\(.)/g, "$1"),
    ),
  );

const listWebsiteFiles = () => {
  try {
    const output = execFileSync(
      "git",
      [
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "-z",
        "website",
      ],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    return [...new Set(output.split("\0").filter(Boolean))];
  } catch {
    return undefined;
  }
};

const copyCommittedWebsite = async (destination) => {
  const files = listWebsiteFiles();
  if (files === undefined) {
    const source = join(root, "website");
    await cp(source, destination, {
      recursive: true,
      filter: (path) => {
        const relative = path
          .slice(source.length + 1)
          .split("\\")
          .join("/");
        return !STAGED_OUTPUTS.has(relative);
      },
    });
    return;
  }
  for (const file of files) {
    const source = join(root, file);
    // A tracked file deleted in the working tree is not part of the tree.
    const info = await stat(source).catch(() => undefined);
    if (!info?.isFile()) continue;
    const target = join(destination, file.slice("website/".length));
    await mkdir(dirname(target), { recursive: true });
    await cp(source, target);
  }
};

const runChild = (args, env) =>
  new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let timedOut = false;
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, TIMEOUT_MS);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolvePromise({ code, signal, output, timedOut });
    });
  });

test("website content tests pass on the committed tree", async () => {
  const files = (await readdir(websiteTests))
    .filter((name) => name.endsWith(".test.mjs"))
    .sort();
  assert.ok(files.length > 0, "Expected website content tests to run.");

  // Node does not count tests excluded by --test-skip-pattern as skipped, so
  // check the names in the sources: a renamed or removed target is noticed.
  const sources = await Promise.all(
    files.map((name) => readFile(join(websiteTests, name), "utf8")),
  );
  assert.ok(
    !(UPDATE_LIST && process.env.CI),
    "The list of website tests cannot be regenerated in CI.",
  );
  const expected = UPDATE_LIST
    ? []
    : (await readFile(EXPECTED_TESTS, "utf8")).split("\n").filter(Boolean);
  if (!UPDATE_LIST) {
    assert.ok(
      expected.length > 0,
      "Expected a committed list of website tests.",
    );
    assert.deepEqual(
      expected,
      [...expected].sort(),
      "Keep the committed list of website tests sorted.",
    );
    for (const name of STAGED_RELEASE_TESTS)
      assert.ok(
        !expected.includes(name),
        `The staged-release test ${JSON.stringify(name)} cannot be expected to pass here.`,
      );
  }
  for (const name of STAGED_RELEASE_TESTS) {
    const declarations =
      sources.join("\n").split(`test(${JSON.stringify(name)},`).length - 1;
    assert.equal(
      declarations,
      1,
      `Expected exactly one website test named ${JSON.stringify(name)}.`,
    );
  }

  const site = await mkdtemp(join(tmpdir(), "daedlo-website-content-"));
  try {
    await copyCommittedWebsite(site);

    const env = { ...process.env, DAEDLO_WEBSITE_ROOT: site };
    delete env.NODE_TEST_CONTEXT;

    const args = [
      "--test",
      "--test-reporter=tap",
      ...STAGED_RELEASE_TESTS.map(
        (name) => `--test-skip-pattern=^${escapeRegExp(name)}$`,
      ),
      ...files.map((name) => join("website", "tests", name)),
    ];
    const { code, signal, output, timedOut } = await runChild(args, env);
    // The TAP reporter prints results in completion order, so a failure can
    // sit above the last 200 lines. Name the failures first.
    const failures = output.match(/^not ok .*\n(?:[ ].*\n)*?  \.\.\.$/gm) ?? [];
    const tail = [
      ...failures,
      "Last 200 lines:",
      ...output.split("\n").slice(-200),
    ].join("\n");

    assert.ok(
      !timedOut,
      `The website content tests did not finish within ${TIMEOUT_MS / 1000} s.\n${tail}`,
    );
    assert.equal(
      code,
      0,
      `The website content tests failed (exit ${code}, signal ${signal}).\n${tail}`,
    );
    assert.match(output, /^# fail 0$/m, `Some website tests failed.\n${tail}`);
    for (const name of STAGED_RELEASE_TESTS)
      assert.doesNotMatch(
        output,
        new RegExp(`^# Subtest: ${escapeRegExp(name)}$`, "m"),
        `The staged-release test ${JSON.stringify(name)} must be skipped here.`,
      );
    const passing = passingTests(output);
    if (UPDATE_LIST) {
      // Every test that ran has passed at this point, and the staged-release
      // tests were skipped, so the passing names are the new list.
      await writeFile(EXPECTED_TESTS, `${[...passing].sort().join("\n")}\n`);
      return;
    }
    const missing = expected.filter((name) => !passing.has(name));
    assert.deepEqual(
      missing,
      [],
      `Every website test that ran passed, but these listed tests did not run to a pass (renamed, removed or skipped):\n${missing.join("\n")}\n${UPDATE_HINT}`,
    );
    const passed = Number(output.match(/^# pass (\d+)$/m)?.[1] ?? -1);
    assert.ok(
      passed >= expected.length,
      `Expected at least ${expected.length} passing website tests, got ${passed}.\n${tail}`,
    );
  } finally {
    await rm(site, { recursive: true, force: true });
  }
});

test("the website README names the command that regenerates the list", async () => {
  const readme = await readFile(join(root, "website", "README.md"), "utf8");
  assert.ok(
    readme.includes(`\n${UPDATE_COMMAND}\n`),
    "website/README.md must carry the regeneration command on a line of its own.",
  );
});
