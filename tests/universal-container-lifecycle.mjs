// Explicit local Docker acceptance. Retains every named volume and failed run.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
const execute = promisify(execFile);
const [image, project, destination] = process.argv.slice(2);
assert.match(image ?? "", /^[a-z0-9][a-z0-9./:@_-]+$/);
assert.match(project ?? "", /^daedlo-r6-[a-z0-9-]+$/);
assert.ok(destination);
const root = fileURLToPath(new URL("../", import.meta.url)),
  out = resolve(destination);
await fs.mkdir(out);
const env = {
  ...process.env,
  DAEDLO_UNIVERSAL_IMAGE: image,
  DAEDLO_UNIVERSAL_PORT: "43271",
};
const override = join(out, "compose.yaml");
await fs.writeFile(
  override,
  `services:\n  fixture:\n    image: \${DAEDLO_UNIVERSAL_IMAGE}\n    init: true\n    entrypoint: [node, /opt/daedlo/acceptance/acceptance.mjs, fixture]\n    healthcheck:\n      test: [CMD, node, -e, "fetch('http://127.0.0.1:4181/__acceptance/metrics').then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>process.exitCode=1)"]\n      interval: 1s\n      timeout: 3s\n      retries: 10\n    ports: ["127.0.0.1:43272:4181"]\n  universal:\n    environment:\n      DAEDLO_R6_TARGET_ORIGIN: http://fixture:4181\n`,
);
let step = 0;
const evidence = [];
async function command(program, args, options = {}) {
  const name = String(++step).padStart(3, "0");
  try {
    const result = await execute(program, args, {
      cwd: root,
      env,
      encoding: "utf8",
      timeout: 180000,
      maxBuffer: 16 * 1024 * 1024,
      ...options,
    });
    await fs.writeFile(join(out, name + ".log"), result.stdout + result.stderr);
    evidence.push({ step: name, program, args, exitCode: 0 });
    return result.stdout;
  } catch (error) {
    await fs.writeFile(
      join(out, name + ".log"),
      (error.stdout ?? "") + (error.stderr ?? ""),
    );
    evidence.push({ step: name, program, args, exitCode: error.code });
    throw error;
  }
}
const docker = (...args) => command("docker", args);
const compose = (...args) =>
  docker(
    "compose",
    "-p",
    project,
    "-f",
    join(root, "container/universal/compose.yaml"),
    "-f",
    override,
    ...args,
  );
const inspect = async (id) => JSON.parse(await docker("inspect", id))[0];
const helper = "/opt/daedlo/acceptance/acceptance.mjs";
let service, anchor, imageInfo;
let acquired = false;
const checkpoints = [];
const run = (stage, extra = []) =>
  docker("exec", ...extra, service, "node", helper, stage);
async function identity() {
  const info = await inspect(service);
  assert.equal(info.Image, imageInfo.Id);
  assert.equal((await inspect(anchor)).Image, imageInfo.Id);
  assert.equal(info.Config.User, "1000:1000");
  assert.equal(info.HostConfig.Privileged, false);
  assert.equal(info.HostConfig.PidMode, `container:${anchor}`);
  assert.equal(info.Mounts.length, 2);
  const workspaceMount = info.Mounts.find(
    (m) => m.Destination === "/workspace",
  );
  const ownershipMount = info.Mounts.find(
    (m) => m.Destination === "/ownership",
  );
  assert.equal(workspaceMount.Type, "volume");
  assert.equal(ownershipMount.Type, "volume");
  assert.equal(ownershipMount.RW, false);
  const anchorInfo = await inspect(anchor);
  assert.equal(anchorInfo.Mounts.filter((m) => m.Type === "volume").length, 1);
  assert.equal(
    anchorInfo.Mounts.find((m) => m.Type === "volume").Destination,
    "/ownership",
  );
  assert.equal(anchorInfo.HostConfig.NetworkMode, "none");
  assert.equal(
    info.HostConfig.PortBindings["43110/tcp"][0].HostIp,
    "127.0.0.1",
  );
  assert.ok(!info.Mounts.some((m) => m.Source.includes("docker.sock")));
  return {
    id: info.Id,
    volume: workspaceMount.Name,
    ownershipVolume: ownershipMount.Name,
    anchor,
    namespace: await docker(
      "exec",
      service,
      "node",
      "--input-type=module",
      "-e",
      "import fs from 'node:fs';console.log(fs.readlinkSync('/proc/self/ns/pid'))",
    ),
  };
}
async function ui(label) {
  const logs = await docker("logs", service);
  const match = logs.match(/"url":\s*"([^"]+)"/);
  assert.ok(match, "Service must print its explicit local URL");
  const url = join(out, label + "-url.json");
  await fs.writeFile(url, JSON.stringify({ url: match[1] }));
  await command(process.execPath, [
    "tests/universal-container-acceptance.mjs",
    url,
    join(out, "baseline.json"),
    join(out, label),
    label,
  ]);
  await run("check");
}
async function cleanBrowser() {
  const text = await docker(
    "exec",
    service,
    "node",
    "--input-type=module",
    "-e",
    `import fs from 'node:fs';const bad=[];for(const p of fs.readdirSync('/proc').filter(p=>/^\\d+$/.test(p))){try{const c=fs.readFileSync('/proc/'+p+'/comm','utf8').trim();if(/^(chrome|chromium|headless_shell|notebook-engine)/.test(c))bad.push({pid:p,comm:c});}catch{}}if(bad.length)throw Error(JSON.stringify(bad));console.log('PASS no browser/model processes');`,
  );
  assert.match(text, /PASS/);
}
async function crashWriter(name) {
  await docker(
    "exec",
    "-d",
    "-e",
    `DAEDLO_R6_CRASH_RUN=${name}`,
    service,
    "sh",
    "-c",
    `exec node ${helper} crash-writer > /workspace/acceptance/${name}.log 2>&1`,
  );
  for (let i = 0; i < 60; i++) {
    const text = await docker(
      "exec",
      service,
      "node",
      "--input-type=module",
      "-e",
      `import fs from 'node:fs';try{console.log(fs.readFileSync('/workspace/acceptance/${name}.log','utf8'))}catch{}`,
    );
    const line = text
      .split("\n")
      .find((s) => s.startsWith('{"status":"READY"'));
    if (line) return JSON.parse(line);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Crash writer did not reach a durable intent");
}
let failure;
try {
  for (const args of [
    ["ps", "-aq"],
    ["network", "ls", "-q"],
    ["volume", "ls", "-q"],
  ]) {
    assert.equal(
      (
        await docker(
          ...args,
          "--filter",
          `label=com.docker.compose.project=${project}`,
        )
      ).trim(),
      "",
      "Refuse an existing Compose project before any mutation or cleanup",
    );
  }
  const reservedContainers = new Set([
    `${project}-ownership-1`,
    `${project}-fixture-1`,
    `${project}-universal-1`,
    `${project}-seed`,
  ]);
  const namedContainers = (
    await docker(
      "ps",
      "-a",
      "--format",
      "{{.Names}}",
      "--filter",
      `name=${project}`,
    )
  )
    .trim()
    .split("\n");
  assert.ok(
    !namedContainers.some((name) => reservedContainers.has(name)),
    "Refuse reserved container names even without Compose labels",
  );
  for (const [kind, name] of [
    ["volume", `${project}_workspace`],
    ["volume", `${project}_ownership`],
    ["network", `${project}_default`],
  ]) {
    const names = (
      await docker(
        kind,
        "ls",
        "--format",
        "{{.Name}}",
        "--filter",
        `name=${name}`,
      )
    )
      .trim()
      .split("\n");
    assert.ok(
      !names.includes(name),
      "Refuse existing reserved resource name before mutation",
    );
  }
  imageInfo = JSON.parse(await docker("image", "inspect", image))[0];
  env.DAEDLO_UNIVERSAL_IMAGE = imageInfo.Id;
  assert.equal(imageInfo.Os, "linux");
  assert.equal(imageInfo.Architecture, "arm64");
  acquired = true;
  await compose("up", "-d", "--wait", "ownership", "fixture");
  anchor = (await inspect(`${project}-ownership-1`)).Id;
  await compose(
    "run",
    "--name",
    `${project}-seed`,
    "--no-deps",
    "--entrypoint",
    "node",
    "universal",
    helper,
    "seed",
  );
  await compose("up", "-d", "--no-deps", "--wait", "universal");
  service = (await inspect(`${project}-universal-1`)).Id;
  const initial = await identity();
  for (const name of [`${project}-fixture-1`, `${project}-seed`])
    assert.equal((await inspect(name)).Image, imageInfo.Id);
  await docker(
    "cp",
    `${service}:/workspace/acceptance/baseline.json`,
    join(out, "baseline.json"),
  );
  await ui("first");
  await cleanBrowser();
  await docker(
    "exec",
    service,
    "node",
    "--input-type=module",
    "-e",
    `import assert from 'node:assert/strict';assert.equal((await fetch('http://fixture:4181/__acceptance/metrics')).status,200);await assert.rejects(fetch('http://127.0.0.1:4181/__acceptance/metrics'));assert.equal((await fetch('http://host.docker.internal:43272/__acceptance/metrics')).status,200);console.log('PASS service DNS, container localhost refusal, host gateway');`,
  );
  checkpoints.push(
    "fresh-linux-two-target-history-security-browser-cleanup-addressing",
  );
  await compose("stop", "universal");
  assert.equal((await inspect(service)).State.ExitCode, 0);
  await compose(
    "up",
    "-d",
    "--no-deps",
    "--force-recreate",
    "--wait",
    "universal",
  );
  service = (await inspect(`${project}-universal-1`)).Id;
  const replaced = await identity();
  assert.notEqual(replaced.id, initial.id);
  assert.equal(replaced.volume, initial.volume);
  assert.equal(replaced.anchor, initial.anchor);
  assert.equal(replaced.namespace, initial.namespace);
  await ui("replaced");
  await cleanBrowser();
  checkpoints.push("graceful-replacement-identical-data-no-replay");
  const writer = await crashWriter("runner-killed");
  await docker(
    "exec",
    service,
    "node",
    "-e",
    `process.kill(${writer.pid},'SIGKILL')`,
  );
  await run("recover", ["-e", "DAEDLO_R6_CRASH_RUN=runner-killed"]);
  await run("check");
  checkpoints.push("killed-runner-recovery-no-replay");
  await crashWriter("service-killed");
  await docker("kill", "--signal", "KILL", service);
  await compose(
    "up",
    "-d",
    "--no-deps",
    "--force-recreate",
    "--wait",
    "universal",
  );
  service = (await inspect(`${project}-universal-1`)).Id;
  const recoveredIdentity = await identity();
  assert.equal(recoveredIdentity.namespace, initial.namespace);
  assert.equal(recoveredIdentity.volume, initial.volume);
  assert.equal(recoveredIdentity.anchor, initial.anchor);
  await run("recover", ["-e", "DAEDLO_R6_CRASH_RUN=service-killed"]);
  await run("check");
  await cleanBrowser();
  checkpoints.push("killed-container-replacement-recovery-no-replay");
  await run("backup-restore");
  checkpoints.push(
    "linux-full-backup-restore-preserved-compression-evidence-knowledge",
  );
  await crashWriter("foreign-anchor");
  await docker("kill", "--signal", "KILL", service);
  await compose("stop", "ownership");
  for (const phase of ["before-publish", "after-publish"]) {
    const fault = join(out, `fault-${phase}.yaml`);
    await fs.writeFile(
      fault,
      `services:\n  ownership:\n    entrypoint: [node, /opt/daedlo/acceptance/ownership-fault.mjs, ${phase}]\n`,
    );
    await compose(
      "-f",
      fault,
      "up",
      "-d",
      "--no-deps",
      "--force-recreate",
      "ownership",
    );
    const faultId = (await inspect(`${project}-ownership-1`)).Id;
    let ready = false;
    for (let i = 0; i < 30; i++) {
      if ((await docker("logs", faultId)).includes('"status":"READY"')) {
        ready = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(ready, "Anchor reached explicit publication cut");
    let refused = false;
    try {
      await compose(
        "run",
        "--no-deps",
        "universal",
        "journal-recovery",
        "--workspace",
        "/workspace/data",
        "--target",
        "target-a",
      );
    } catch (error) {
      assert.match(error.stdout + error.stderr, /container_ownership_unproven/);
      refused = true;
    }
    assert.ok(refused);
    await compose(
      "run",
      "--no-deps",
      "-e",
      "DAEDLO_R6_CRASH_RUN=foreign-anchor",
      "--entrypoint",
      "node",
      "universal",
      helper,
      "refuse-unready",
    );
    await docker("kill", "--signal", "KILL", faultId);
    checkpoints.push(`anchor-SIGKILL-${phase}-refused-without-mutation`);
  }
  await compose(
    "up",
    "-d",
    "--no-deps",
    "--force-recreate",
    "--wait",
    "ownership",
  );
  anchor = (await inspect(`${project}-ownership-1`)).Id;
  assert.notEqual(anchor, initial.anchor);
  let startupRefused = false;
  try {
    await compose(
      "up",
      "-d",
      "--no-deps",
      "--force-recreate",
      "--wait",
      "universal",
    );
  } catch (error) {
    startupRefused = true;
  }
  assert.ok(
    startupRefused,
    "Changed coordinator lifetime must refuse normal startup",
  );
  service = (await inspect(`${project}-universal-1`)).Id;
  await docker("logs", service);
  assert.match(
    await fs.readFile(
      join(out, String(step).padStart(3, "0") + ".log"),
      "utf8",
    ),
    /container_ownership_changed/,
  );
  assert.equal((await inspect(service)).State.Running, false);
  await compose(
    "run",
    "--no-deps",
    "-e",
    "DAEDLO_R6_CRASH_RUN=foreign-anchor",
    "--entrypoint",
    "node",
    "universal",
    helper,
    "refuse-foreign",
  );
  const finalIdentity = {
    id: service,
    anchor,
    volume: initial.volume,
    ownershipVolume: initial.ownershipVolume,
    status: "startup_refused_new_lifetime",
  };
  checkpoints.push("lost-anchor-refusal-retains-uncertain-journal");
  await fs.writeFile(
    join(out, "receipt.json"),
    JSON.stringify(
      {
        status: "checks_passed_cleanup_pending",
        image: {
          id: imageInfo.Id,
          repoDigests: imageInfo.RepoDigests,
          os: imageInfo.Os,
          architecture: imageInfo.Architecture,
        },
        initial,
        final: finalIdentity,
        checkpoints,
      },
      null,
      2,
    ),
  );
} catch (error) {
  failure = error;
} finally {
  if (acquired) {
    let preserved = false;
    try {
      const snapshot = await docker(
        "exec",
        `${project}-fixture-1`,
        "node",
        "--input-type=module",
        "-e",
        "const r=await fetch('http://127.0.0.1:4181/__acceptance/snapshot');if(!r.ok)throw Error('Fixture preservation failed');console.log(await r.text());",
      );
      JSON.parse(snapshot);
      await fs.writeFile(join(out, "fixture-final-state.json"), snapshot);
      preserved = true;
    } catch (error) {
      failure ??= error;
    }
    if (preserved) {
      try {
        await compose("stop", "universal", "fixture", "ownership");
      } catch (error) {
        failure ??= error;
      }
    } else {
      await fs.writeFile(
        join(out, "cleanup-incomplete.json"),
        JSON.stringify({
          project,
          reason:
            "Fixture preservation failed; owned services retained for inspection",
        }),
      );
    }
  }
  await fs.writeFile(
    join(out, "commands.json"),
    JSON.stringify(evidence, null, 2),
  );
}
if (failure) throw failure;
for (const name of [
  `${project}-universal-1`,
  `${project}-ownership-1`,
  `${project}-fixture-1`,
  `${project}-seed`,
])
  assert.equal((await inspect(name)).State.Running, false);
const receipt = JSON.parse(await fs.readFile(join(out, "receipt.json")));
receipt.status = "PASS";
receipt.cleanup =
  "owned containers stopped; all containers and named volume retained";
await fs.writeFile(join(out, "receipt.json"), JSON.stringify(receipt, null, 2));
console.log(JSON.stringify(receipt));
