import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { classifyDiff, selectCi } from "../scripts/ci-select.mjs";

const workflow = readFileSync(
  new URL("../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

test("Node-independent Rust checks execute once while both lanes build their fixture", () => {
  assert.match(
    workflow,
    /- name: Check Rust format, lints and contracts once\n\s+if: .*matrix\.node == 24[^\n]*\n\s+run: \|\n\s+cargo fmt --all -- --check\n\s+cargo clippy --workspace --all-targets --locked -- -D warnings\n\s+cargo test --workspace --locked/,
  );
  assert.match(workflow, /node: \[22, 24\]/);
  assert.match(
    workflow,
    /- name: Build the independent Rust fixture\n\s+if: needs\.public-metadata\.outputs\.full == 'true'\n\s+run: cargo build --workspace --locked/,
  );
});

test("required Node statuses fail on classification failure instead of silently skipping", () => {
  assert.match(
    workflow,
    /needs: public-metadata\n\s+if: \$\{\{ !cancelled\(\) \}\}/,
  );
  assert.match(workflow, /test "\$METADATA_RESULT" = success/);
  assert.match(
    workflow,
    /case "\$FULL_VERIFICATION\/\$WEBSITE_VERIFICATION" in/,
  );
  assert.match(workflow, /node scripts\/ci-select\.mjs/);
  const gate = workflow.match(
    /      - name: Require a successful verification decision\n[\s\S]*?        run: \|\n([\s\S]*?)(?=      - name:)/,
  )?.[1];
  assert.ok(gate);
  const script = gate
    .split("\n")
    .map((line) => line.replace(/^          /, ""))
    .join("\n");
  const gateRun = (METADATA_RESULT, FULL_VERIFICATION, WEBSITE_VERIFICATION) =>
    spawnSync("bash", ["-e", "-c", script], {
      env: {
        ...process.env,
        METADATA_RESULT,
        FULL_VERIFICATION,
        WEBSITE_VERIFICATION,
      },
      encoding: "utf8",
    });
  for (const result of ["failure", "cancelled", "skipped", ""])
    for (const [full, website] of [
      ["false", "false"],
      ["false", "true"],
    ])
      assert.notEqual(gateRun(result, full, website).status, 0, result);
  for (const [full, website] of [
    ["", ""],
    ["yes", "false"],
    ["False", "false"],
    ["true", ""],
    ["false", ""],
    ["true", "true"],
    ["false", "True"],
  ])
    assert.notEqual(
      gateRun("success", full, website).status,
      0,
      `${full}/${website}`,
    );
  for (const [full, website] of [
    ["true", "false"],
    ["false", "true"],
    ["false", "false"],
  ]) {
    const child = gateRun("success", full, website);
    assert.equal(child.status, 0, child.stderr);
    if (full === "false") assert.match(child.stdout, /checks NOT RUN/);
    if (website === "true")
      assert.match(child.stdout, /Website and publication checks run/);
  }
});

const ninjaRenewWorkflow = readFileSync(
  new URL("../.github/workflows/ninja-renew.yml", import.meta.url),
  "utf8",
);
const websiteCondition =
  "needs.public-metadata.outputs.website == 'true' && matrix.node == 24";
const sharedSetupCondition = `needs.public-metadata.outputs.full == 'true' || (${websiteCondition})`;
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("website PRs run the publisher's pre-credential checks and website tests in the Node 24 lane", () => {
  assert.match(
    workflow,
    /outputs:\n\s+full: \$\{\{ steps\.selection\.outputs\.full \}\}\n\s+website: \$\{\{ steps\.selection\.outputs\.website \}\}\n/,
  );
  const step = workflow.match(
    /      - name: Check the website and its publication from source\n([\s\S]*?)(?=\n      - name:)/,
  )?.[1];
  assert.ok(step, "Inspect the website step if its structure changes");
  assert.equal(step.match(/^        if: (.*)$/m)?.[1], websiteCondition);
  const commands = step
    .split("\n")
    .filter((line) => line.startsWith("          "))
    .map((line) => line.trim());
  const publisherChecks = ninjaRenewWorkflow
    .match(
      /- name: Check renewal and publication safety before credential scope\n\s+run: \|\n\s+(node --test [^\n]+)\n/,
    )?.[1]
    .trim();
  assert.ok(publisherChecks, "Inspect the publisher's pre-credential checks");
  assert.deepEqual(commands, [
    "npm run check",
    "node --test tests/release-website-content.test.mjs",
    publisherChecks,
  ]);
  for (const name of [
    "Check out source",
    "Set up Node",
    "Install the verified npm version",
    "Install locked Node dependencies",
  ])
    assert.match(
      workflow,
      new RegExp(
        `      - name: ${name}\\n        if: ${escapeRegExp(sharedSetupCondition)}\\n`,
      ),
      name,
    );
  // Nothing else in the verify or Compose jobs runs on the website path.
  assert.equal((workflow.match(/outputs\.website == 'true'/g) ?? []).length, 5);
});

const blob = "a".repeat(40);
const edit = (path, status = "M", oldMode = "100644", newMode = "100644") =>
  `:${oldMode} ${newMode} ${blob} ${blob} ${status}\0${path}\0`;

test("only ordinary modifications of the two non-shipped records take the light path", () => {
  for (const path of ["docs/plan.md", "docs/verification.md"])
    assert.equal(classifyDiff(edit(path)).full, false, path);
  assert.equal(
    classifyDiff(edit("docs/plan.md") + edit("docs/verification.md")).full,
    false,
  );
  for (const path of [
    "docs/contracts.md",
    "docs/rename.md",
    "docs/development-workflow.md",
    "docs/public-downloads/AGENT_START.md",
    "README.md",
    "skills/daedlo/SKILL.md",
    "packages/runtime/src/session.mjs",
    "container/Dockerfile",
    "container/compose.notebook.yaml",
    "scripts/compose-ci.mjs",
    "tests/compose-acceptance.mjs",
    ".github/workflows/ci.yml",
    "new-guide.md",
    "docs/verification/new-record.md",
  ])
    assert.equal(classifyDiff(edit(path)).full, true, path);
  assert.equal(
    classifyDiff(
      edit("docs/plan.md") + edit("packages/runtime/src/session.mjs"),
    ).full,
    true,
  );
});

test("missing, malformed, added, deleted, renamed or non-regular records require full checks", () => {
  for (const raw of [
    undefined,
    "",
    "M\tdocs/plan.md\n",
    edit("docs/plan.md").slice(0, -1),
    "\0",
    edit("docs/plan.md") + "truncated\0",
  ])
    assert.equal(classifyDiff(raw).full, true, String(raw));
  for (const status of ["A", "D", "T", "R100", "C100", "U"])
    assert.equal(classifyDiff(edit("docs/plan.md", status)).full, true, status);
  for (const mode of ["120000", "160000", "100755", "000000"])
    assert.equal(
      classifyDiff(edit("docs/plan.md", "M", mode, mode)).full,
      true,
      mode,
    );
  assert.equal(
    classifyDiff(edit("docs/plan.md", "M", "100644", "100755")).full,
    true,
  );
});

const add = (path, mode = "100644") =>
  `:000000 ${mode} ${"0".repeat(40)} ${blob} A\0${path}\0`;
const remove = (path, mode = "100644") =>
  `:${mode} 000000 ${blob} ${"0".repeat(40)} D\0${path}\0`;

test("website and agent-settings files take the website path, alone or with the records", () => {
  const website = {
    full: false,
    website: true,
    reason: "website-or-agent-settings-only",
  };
  for (const raw of [
    edit("website/public/index.html"),
    edit("website/templates/install.html"),
    edit("website/scripts/manifest.mjs"),
    edit("website/tests/onboarding.test.mjs"),
    add("website/public/demo-roots-result-crop.png"),
    remove("website/public/old-capture.png"),
    edit(".claude/settings.json"),
    add(".claude/commands/review.md"),
    edit("website/public/.assetsignore") + edit("docs/verification.md"),
    edit(".claude/settings.json") + edit("website/public/index.html"),
  ])
    assert.deepEqual(classifyDiff(raw), website, raw);
  assert.deepEqual(classifyDiff(edit("docs/plan.md")), {
    full: false,
    website: false,
    reason: "planning-records-only",
  });
});

test("website paths mixed with product files, or not ordinary regular files, require full checks", () => {
  for (const raw of [
    edit("website/public/index.html") + edit("packages/runtime/src/cli.mjs"),
    edit("website/public/index.html") + edit("README.md"),
    edit("website/public/index.html") + edit(".github/workflows/ci.yml"),
    edit("website/public/index.html") + add("docs/plan.md"),
    edit("websites/index.html"),
    edit("docs/website/index.html"),
    edit(".claude-settings.json"),
    edit(".github/CODEOWNERS"),
    add("website/scripts/hook.sh", "100755"),
    add("website/public/link", "120000"),
    add("website/vendor", "160000"),
    edit("website/scripts/serve.mjs", "M", "100644", "100755"),
    edit("website/public/index.html", "T"),
    edit("website/public/index.html", "R100"),
    edit("website/public/index.html", "C100"),
    edit("website/public/index.html", "U"),
    remove("website/public/link", "120000"),
  ]) {
    const result = classifyDiff(raw);
    assert.equal(result.full, true, raw);
    assert.equal(result.website, false, raw);
  }
});

test("main, manual, unknown events and missing revisions never skip full verification", () => {
  const git = () => {
    throw Error("Must not inspect an unsupported event");
  };
  for (const eventName of [
    "push",
    "workflow_dispatch",
    "schedule",
    "unknown",
    undefined,
  ])
    assert.equal(selectCi({ eventName, git }).full, true);
  for (const event of [
    undefined,
    {},
    { pull_request: { base: { sha: "--output=bad" }, head: { sha: blob } } },
  ])
    assert.equal(
      selectCi({ eventName: "pull_request", event, checkoutSha: blob, git })
        .full,
      true,
    );
});

function mergedFixture(
  t,
  { sourceOnBase = false, renameSource = false, website = false } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "daedlo-ci-policy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (args) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  git(["init", "--initial-branch=main"]);
  git(["config", "user.name", "CI policy fixture"]);
  git(["config", "user.email", "ci-policy@example.invalid"]);
  git(["config", "core.hooksPath", "/dev/null"]);
  git(["config", "commit.gpgSign", "false"]);
  const put = (path, text) => writeFileSync(join(root, path), text);
  mkdirSync(join(root, "docs"));
  put("docs/plan.md", "Original plan\n");
  put("docs/verification.md", "Original evidence\n");
  put("runtime.mjs", "export const version = 1;\n");
  mkdirSync(join(root, "website"));
  put("website/index.html", "<p>Original page</p>\n");
  git(["add", "."]);
  git(["commit", "-m", "base"]);
  git(["checkout", "-b", "records"]);
  if (renameSource) {
    git(["rm", "docs/plan.md"]);
    git(["mv", "runtime.mjs", "docs/plan.md"]);
  } else put("docs/plan.md", "Updated plan\n");
  if (website) {
    put("website/index.html", "<p>Updated page</p>\n");
    put("website/capture.png", "new capture\n");
  }
  git(["add", "."]);
  git(["commit", "-m", "record update"]);
  const head = git(["rev-parse", "HEAD"]).trim();
  git(["checkout", "main"]);
  if (sourceOnBase) {
    put("runtime.mjs", "export const version = 2;\n");
    git(["add", "."]);
    git(["commit", "-m", "base-side runtime change"]);
  }
  const base = git(["rev-parse", "HEAD"]).trim();
  git(["merge", "--no-ff", "records", "-m", "PR merge"]);
  const checkoutSha = git(["rev-parse", "HEAD"]).trim();
  const event = { pull_request: { base: { sha: base }, head: { sha: head } } };
  return { root, eventName: "pull_request", event, checkoutSha, git };
}

test("real PR merge selection includes base-side changes and deleted source paths", (t) => {
  assert.deepEqual(selectCi(mergedFixture(t)), {
    full: false,
    website: false,
    reason: "planning-records-only",
  });
  assert.deepEqual(selectCi(mergedFixture(t, { website: true })), {
    full: false,
    website: true,
    reason: "website-or-agent-settings-only",
  });
  assert.equal(selectCi(mergedFixture(t, { sourceOnBase: true })).full, true);
  assert.deepEqual(
    selectCi(mergedFixture(t, { website: true, sourceOnBase: true })),
    { full: true, website: false, reason: "product-or-unknown-change" },
  );
  assert.equal(selectCi(mergedFixture(t, { renameSource: true })).full, true);
});

test("unverified checkouts and unavailable Git history fall back to full verification", (t) => {
  const fixture = mergedFixture(t);
  assert.equal(selectCi({ ...fixture, checkoutSha: blob }).full, true);
  assert.equal(
    selectCi({
      ...fixture,
      event: {
        pull_request: {
          base: fixture.event.pull_request.head,
          head: fixture.event.pull_request.base,
        },
      },
    }).full,
    true,
  );
  assert.equal(
    selectCi({
      ...fixture,
      git: () => {
        throw Error("missing object");
      },
    }).full,
    true,
  );
  fixture.git(["checkout", "records"]);
  assert.equal(
    selectCi({ ...fixture, checkoutSha: fixture.event.pull_request.head.sha })
      .full,
    true,
  );
});

test("CLI writes an explicit decision, including full verification for malformed events", (t) => {
  const fixture = mergedFixture(t);
  const eventPath = join(fixture.root, "event.json");
  const outputPath = join(fixture.root, "output.txt");
  const script = new URL("../scripts/ci-select.mjs", import.meta.url);
  const run = (overrides = {}) =>
    execFileSync(process.execPath, [fileURLToPath(script)], {
      cwd: fixture.root,
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: fixture.eventName,
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_SHA: fixture.checkoutSha,
        GITHUB_WORKSPACE: fixture.root,
        GITHUB_OUTPUT: outputPath,
        ...overrides,
      },
      encoding: "utf8",
    });
  writeFileSync(eventPath, JSON.stringify(fixture.event));
  assert.equal(JSON.parse(run()).full, false);
  assert.equal(
    readFileSync(outputPath, "utf8"),
    "full=false\nwebsite=false\nreason=planning-records-only\n",
  );
  writeFileSync(eventPath, "invalid JSON");
  assert.equal(JSON.parse(run()).full, true);
  assert.match(
    readFileSync(outputPath, "utf8"),
    /full=true\nwebsite=false\nreason=unavailable-revisions\n$/,
  );
  assert.equal(
    JSON.parse(run({ GITHUB_EVENT_PATH: join(fixture.root, "missing.json") }))
      .full,
    true,
  );
  assert.throws(
    () => run({ GITHUB_OUTPUT: join(fixture.root, "missing", "output.txt") }),
    /Command failed/,
  );
});

test("shipped tools documents retain full verification and exclude the two record paths", () => {
  const tools = readFileSync(
    new URL("../scripts/release/tools.mjs", import.meta.url),
    "utf8",
  );
  const documents = tools.match(/const documents = \[([\s\S]*?)\];/)?.[1];
  assert.ok(
    documents,
    "Inspect the tools document inventory when its format changes",
  );
  const names = [...documents.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(names.length > 0);
  for (const name of names)
    assert.equal(classifyDiff(edit(`docs/${name}.md`)).full, true, name);
  assert.ok(!names.includes("plan") && !names.includes("verification"));
});

test("Cargo caches exclude independent installed outputs and never bypass cargo checks", () => {
  assert.match(workflow, /actions\/cache\/restore@[a-f0-9]{40}/);
  assert.match(workflow, /actions\/cache\/save@[a-f0-9]{40}/);
  assert.match(
    workflow,
    /runner\.os.*runner\.arch.*rust-toolchain\.toml.*\*\*\/Cargo\.lock.*\*\*\/Cargo\.toml/,
  );
  const cachePaths = [
    ...workflow.matchAll(/path: \|\n((?:            [^\n]+\n)+)\s+key:/g),
  ];
  assert.equal(cachePaths.length, 2);
  for (const [, paths] of cachePaths) {
    assert.match(paths, /target\//);
    assert.doesNotMatch(
      paths,
      /artifacts|RUNNER_TEMP|credentials|config|\.cargo\/$/m,
    );
  }
  assert.equal(
    (workflow.match(/cargo test --workspace --locked/g) ?? []).length,
    1,
  );
  assert.equal(
    (workflow.match(/cargo clippy --workspace --all-targets --locked/g) ?? [])
      .length,
    1,
  );
  assert.doesNotMatch(workflow, /cache-hit[^\n]*\n\s+run: cargo/);
});

const packageScripts = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).scripts;

// Inspect the actual commands scheduled in each full-verification lane. Expand
// the two npm entrypoints that can dispatch Swagger units/Rust/browser checks,
// so invoking an aggregate script cannot hide duplicate work from the counts.
function verificationCommands(node, expandScripts = true) {
  const job = workflow.match(
    /  verify:\n([\s\S]*?)(?=\n  [a-z][\w-]*:\n)/,
  )?.[1];
  assert.ok(job, "Inspect the verify job if its structure changes");
  return job
    .split(/^      - name: /m)
    .slice(1)
    .flatMap((step) => {
      const run = step.match(/^        run: (.*)$/m);
      if (!run) return [];
      const condition = step.match(/^        if: (.*)$/m)?.[1];
      if (condition) {
        assert.ok(
          [
            "needs.public-metadata.outputs.full == 'true'",
            "needs.public-metadata.outputs.full == 'true' && matrix.node == 24",
            sharedSetupCondition,
            websiteCondition,
          ].includes(condition),
          `Inspect changed run condition: ${condition}`,
        );
        // The website step never runs in a full verification lane.
        if (condition === websiteCondition) return [];
        if (
          condition ===
            "needs.public-metadata.outputs.full == 'true' && matrix.node == 24" &&
          node !== 24
        )
          return [];
      }
      const lines =
        run[1] === "|"
          ? step
              .slice(run.index + run[0].length + 1)
              .split("\n")
              .filter((line) => line.startsWith("          "))
              .map((line) => line.trim())
          : [run[1]];
      return lines.flatMap((line) => {
        const script =
          line === "npm test"
            ? "test"
            : line === "npm run test:swagger"
              ? "test:swagger"
              : null;
        return expandScripts && script
          ? packageScripts[script].split(" && ")
          : [line];
      });
    });
}

test("Swagger Node units run once through npm test in each supported Node lane", () => {
  assert.match(workflow, /node: \[22, 24\]/);
  assert.match(workflow, /version: "22\.23\.4"/);
  assert.match(workflow, /version: "24\.22\.2"/);
  assert.match(workflow, /node-version: \$\{\{ matrix\.version \}\}/);
  assert.equal(
    packageScripts.test,
    "node --test packages/runtime/tests/*.test.mjs tests/container-health.test.mjs tests/compose-ci*.test.mjs",
  );
  for (const node of [22, 24]) {
    assert.equal(
      verificationCommands(node, false).filter((line) => line === "npm test")
        .length,
      1,
    );
    assert.equal(
      verificationCommands(node)
        .filter((line) => line.startsWith("node --test "))
        .flatMap((line) => line.slice("node --test ".length).split(/\s+/))
        .filter((path) =>
          /^packages\/runtime\/tests\/(?:\*|swagger-\*)\.test\.mjs$/.test(path),
        ).length,
      1,
      `Node ${node} must dispatch Swagger unit tests exactly once`,
    );
  }
});

test("Swagger Rust checks run only once in the Node 24 lane", () => {
  for (const node of [22, 24]) {
    const commands = verificationCommands(node);
    for (const command of [
      "cargo fmt --manifest-path integrations/swagger/engine/Cargo.toml -- --check",
      "cargo clippy --manifest-path integrations/swagger/engine/Cargo.toml --all-targets --locked -- -D warnings",
      "cargo test --locked --manifest-path integrations/swagger/engine/Cargo.toml",
    ]) {
      assert.equal(
        commands.filter((line) => line === command).length,
        node === 24 ? 1 : 0,
        `Node ${node}: ${command}`,
      );
    }
  }
});

test("both lanes retain Swagger source build/browser and exact-installed checks, with the full local command unchanged", () => {
  assert.deepEqual(packageScripts["test:swagger"].split(" && "), [
    "node --test packages/runtime/tests/swagger-*.test.mjs",
    "cargo test --locked --manifest-path integrations/swagger/engine/Cargo.toml",
    "cargo build --locked --manifest-path integrations/swagger/engine/Cargo.toml",
    "node --test packages/runtime/tests/swagger-browser.mjs",
  ]);
  for (const node of [22, 24]) {
    const commands = verificationCommands(node);
    for (const command of [
      "cargo build --locked --manifest-path integrations/swagger/engine/Cargo.toml",
      "node --test packages/runtime/tests/swagger-browser.mjs",
    ]) {
      assert.equal(
        commands.filter((line) => line === command).length,
        1,
        `Node ${node}: ${command}`,
      );
    }
    assert.equal(
      commands.filter((line) =>
        /^execFileSync\(process\.execPath, \['tests\/swagger-installed-acceptance\.mjs', options\.bundle, tools\.archive, tools\.sha256, options\.expectedManifestSha256/.test(
          line,
        ),
      ).length,
      1,
      `Node ${node} must retain exact installed Swagger acceptance`,
    );
  }
});
