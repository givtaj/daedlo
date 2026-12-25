import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "../scripts/release/manifest.mjs";
import { nativeCommand } from "../scripts/release/native.mjs";
const nativeUrl = new URL("../scripts/release/native.mjs", import.meta.url)
  .href;
const managerUrl = new URL(
  "../scripts/release/ninja-manager.mjs",
  import.meta.url,
).href;
const terminalScript = fileURLToPath(
  new URL("../packages/runtime/tests/terminal.py", import.meta.url),
);
const supervisorUrl = new URL(
  "../scripts/release/ninja-supervisor.mjs",
  import.meta.url,
).href;
const resourcesUrl = new URL(
  "../packages/runtime/src/resources.mjs",
  import.meta.url,
).href;
async function until(fn, timeout = 4000) {
  const end = Date.now() + timeout;
  for (;;) {
    const result = await fn();
    if (result) return result;
    if (Date.now() > end)
      throw Error("Owned startup did not acknowledge cancellation or cleanup");
    await new Promise((done) => setTimeout(done, 20));
  }
}
async function read(path) {
  try {
    return await fs.readFile(path, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
async function fixture(t, mode) {
  const root = await fs.realpath(
      await fs.mkdtemp(join(tmpdir(), "native-cancel-")),
    ),
    store = join(root, "store");
  await fs.mkdir(store);
  await fs.writeFile(
    join(root, "runtime.mjs"),
    `export {createResourceScope} from ${JSON.stringify(resourcesUrl)};`,
  );
  await fs.writeFile(
    join(root, "launcher.mjs"),
    `import fs from 'node:fs/promises';import {join} from 'node:path';export async function createManagedLaunch({resources,sourceRoot,signal}) {resources.own({}, {label:'owned startup fixture',close:()=>fs.writeFile(join(sourceRoot,'closed'),'closed')});await fs.writeFile(join(sourceRoot,'entered'),'entered');await new Promise((_,reject)=>{if(signal?.aborted)reject(Error('cancelled'));else signal?.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});});}`,
  );
  const receipt = {
    id: "pending",
    version: "1",
    model: { id: "fixture", version: "1" },
    runtimePath: join(root, "runtime.mjs"),
    launcherPath: join(root, "launcher.mjs"),
    sourcePath: root,
  };
  const code = `import fs from 'node:fs/promises';import {join} from 'node:path';import {nativeCommand,runNativeCli} from ${JSON.stringify(nativeUrl)};import {createNinjaSupervisor} from ${JSON.stringify(supervisorUrl)};
 const root=${JSON.stringify(root)},store=join(root,'store');const supervisor=await createNinjaSupervisor({root:join(store,'supervisor'),timeoutMs:10000});
 const config={schemaVersion:1,store,registration:{projectId:'fixture',model:{id:'fixture',version:'1'}}};
 const state=()=>({project:{id:'fixture'},phase:'idle',selected:{id:'pending',version:'1'},running:null,blockers:[]});
 const manager={status:async()=>state(),start:()=>supervisor.start(${JSON.stringify(receipt)}),close:()=>supervisor.close(),check:async()=>{},prepare:async()=>{},activate:async()=>{},rollback:async()=>{}};
 const deps={readConfig:async()=>({config,keys:[]}),open:async()=>({manager,supervisor}),toolsSha256:'c'.repeat(64)};
 ${mode === "cli" ? `await runNativeCli(['start','--config',join(root,'config.json')],{command:(cmd,path,options)=>nativeCommand(cmd,path,{...deps,...options})});` : `await supervisor.start(${JSON.stringify(receipt)});`}`;
  await fs.writeFile(join(root, "worker.mjs"), code);
  const owner = spawn(process.execPath, [join(root, "worker.mjs")], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "",
    stderr = "";
  owner.stdout.on("data", (x) => (stdout += x));
  owner.stderr.on("data", (x) => (stderr += x));
  const exited = new Promise((done) =>
    owner.once("exit", (code, signal) => done({ code, signal })),
  );
  t.after(async () => {
    if (owner.exitCode === null && owner.signalCode === null)
      owner.kill("SIGKILL");
    await exited;
    const marker = await read(join(store, "supervisor/child.json"));
    if (marker) {
      const child = JSON.parse(marker);
      if (child.status !== "closed")
        try {
          process.kill(child.pid, "SIGKILL");
        } catch (e) {
          if (e.code !== "ESRCH") throw e;
        }
      // The closed receipt proves resource drainage, not process exit. The
      // orphan can still finish its final atomic receipt write. Preserve its
      // directory until the exact owned child has actually terminated.
      await until(() => {
        try {
          process.kill(child.pid, 0);
          return false;
        } catch (error) {
          if (error.code === "ESRCH") return true;
          throw error;
        }
      });
    }
    await fs.rm(root, { recursive: true, force: true });
  });
  await until(() => read(join(root, "entered"))).catch((e) => {
    throw Error(e.message + " " + stderr + " " + stdout, { cause: e });
  });
  return {
    root,
    store,
    owner,
    exited,
    stdout: () => stdout,
    stderr: () => stderr,
  };
}
for (const signal of ["SIGINT", "SIGTERM"])
  test(
    `native CLI ${signal} during startup aborts before readiness and waits for owned cleanup`,
    { timeout: 15000 },
    async (t) => {
      const f = await fixture(t, "cli");
      f.owner.kill(signal);
      await f.exited;
      await until(() => read(join(f.root, "closed")), 1500);
      assert.equal(
        JSON.parse(await read(join(f.store, "supervisor/child.json"))).status,
        "closed",
      );
      assert.equal(
        await read(join(f.store, "native-session.json")),
        null,
        "CLI waits for owner receipt removal",
      );
      assert.equal(f.stdout().includes('"status": "running"'), false);
    },
  );
test(
  "owner IPC disconnect aborts a blocked startup immediately so the child can drain owned resources",
  { timeout: 15000 },
  async (t) => {
    const f = await fixture(t, "supervisor");
    f.owner.kill("SIGKILL");
    await f.exited;
    await until(() => read(join(f.root, "closed")), 1500);
    await until(
      async () =>
        JSON.parse(await read(join(f.store, "supervisor/child.json")))
          .status === "closed",
    );
  },
);

test("a native command stops with an error when its output cannot be written", async (t) => {
  const file = await fs.open(fileURLToPath(import.meta.url), "r");
  t.after(() => file.close());
  const { status, stderr } = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import {runNativeCli} from ${JSON.stringify(nativeUrl)};
      await runNativeCli(['status','--config','/any.json'],{command:async()=>({result:{ok:true}})});`,
    ],
    { encoding: "utf8", stdio: ["ignore", file.fd, "pipe"] },
  );
  assert.equal(status, 1);
  assert.match(stderr, /EBADF/);
});

// A managed session in a terminal of its own, with the real manager, supervisor
// and child process. Only the browser, session and installation are stand-ins.
async function managedSession(t, shell) {
  const root = await fs.realpath(
      await fs.mkdtemp(join(tmpdir(), "native-terminal-")),
    ),
    store = join(root, "store"),
    draft = join(root, "draft"),
    asked = join(root, "asked"),
    closed = join(root, "closed"),
    runner = join(root, "runner"),
    executablePath = await fs.realpath(process.execPath);
  await fs.writeFile(draft, "true");
  await fs.writeFile(
    join(root, "runtime.mjs"),
    `import fs from 'node:fs/promises';
    export {createResourceScope} from ${JSON.stringify(resourcesUrl)};
    export async function createDriverSession({resources}){let paused=false;return {
      snapshot:async()=>({busy:false,paused,connected:true,descriptor:{id:'fixture',version:'1'},identity:{runtime:'@daedlo/runtime@1.0.0'}}),
      observe:async()=>({}),pause(){paused=true},resume(){paused=false},
      report:()=>({format:'browser-driver-report/1',runId:null,lastResult:null,events:[]}),
      close:async()=>{await resources.close();await fs.writeFile(${JSON.stringify(closed)},'closed')}}}`,
  );
  await fs.writeFile(
    join(root, "launcher.mjs"),
    `import fs from 'node:fs/promises';
    export async function createManagedLaunch({runtime}){
      await runtime.registerBrowser({browser:{version:()=>process.version},executablePath:${JSON.stringify(executablePath)}});
      return {session:await runtime.createDriverSession({}),draftState:async()=>{await fs.appendFile(${JSON.stringify(asked)},'.');return (await fs.readFile(${JSON.stringify(draft)},'utf8'))==='true'}}}`,
  );
  const receipt = {
    version: "1.0.0",
    runtimePackage: "@daedlo/runtime",
    sourceSha256: "a".repeat(64),
    runtimePath: join(root, "runtime.mjs"),
    launcherPath: join(root, "launcher.mjs"),
    enginePath: join(root, "engine"),
    sourcePath: root,
    model: { id: "fixture", version: "1" },
    browser: {
      executablePath,
      version: process.version,
      sha256: sha256(await fs.readFile(executablePath)),
    },
  };
  await fs.writeFile(
    join(root, "worker.mjs"),
    `import fs from 'node:fs/promises';import {basename,join} from 'node:path';
    import {nativeCommand,runNativeCli} from ${JSON.stringify(nativeUrl)};
    import {createNinjaManager} from ${JSON.stringify(managerUrl)};
    import {createNinjaSupervisor} from ${JSON.stringify(supervisorUrl)};
    const root=${JSON.stringify(store)},registration={projectId:'fixture',model:{id:'fixture',version:'1'}};
    await fs.writeFile(${JSON.stringify(runner)},String(process.pid));
    const supervisor=await createNinjaSupervisor({root:join(root,'supervisor'),timeoutMs:10000});
    const manager=await createNinjaManager({root,registration,supervisor,
      provider:{check:async()=>({checkpoint:{generation:1,sha256:'a'.repeat(64)},available:{id:'1.0.0',version:'1.0.0'}}),download:async(release)=>release},
      installer:{prepare:async({destination})=>{const receipt={...${JSON.stringify(receipt)},id:basename(destination)};await fs.mkdir(destination);await fs.writeFile(join(destination,'receipt.json'),JSON.stringify(receipt));return receipt},
        verify:async(path)=>JSON.parse(await fs.readFile(join(path,'receipt.json'),'utf8'))}});
    await manager.check();await manager.prepare('1.0.0');
    const readConfig=async()=>({config:{schemaVersion:1,store:root,registration},keys:[]});
    await runNativeCli(['start','--config',${JSON.stringify(join(root, "config.json"))}],{command:(name,path,options)=>nativeCommand(name,path,{readConfig,open:async()=>({manager,supervisor}),toolsSha256:'c'.repeat(64),...options})});`,
  );
  const terminal = spawn(
    "python3",
    ["-I", terminalScript]
      .concat(shell)
      .concat(process.execPath, join(root, "worker.mjs")),
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  let shown = "";
  terminal.stdout.on("data", (x) => (shown += x));
  const exited = once(terminal, "exit").then(([code]) => code);
  const child = async () =>
    JSON.parse((await read(join(store, "supervisor/child.json"))) ?? "{}");
  const alive = (pid) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  t.after(async () => {
    for (const pid of [Number(await read(runner)), (await child()).pid])
      if (pid && alive(pid)) process.kill(pid, "SIGKILL");
    await exited;
    await fs.rm(root, { recursive: true, force: true });
  });
  await until(() => /"status": "running"/.test(shown), 10000).catch((e) => {
    throw Error(`${e.message} ${shown}`, { cause: e });
  });
  return {
    store,
    draft,
    closed,
    terminal,
    shown: () => shown,
    exited,
    child,
    // The documented command, from outside the session's terminal.
    stop: () =>
      nativeCommand("stop", join(root, "config.json"), {
        readConfig: async () => ({
          config: {
            schemaVersion: 1,
            store,
            registration: {
              projectId: "fixture",
              model: { id: "fixture", version: "1" },
            },
          },
          keys: [],
        }),
        toolsSha256: "c".repeat(64),
      }),
    childAlive: async () => alive((await child()).pid),
    asked: async () => (await read(asked))?.length ?? 0,
  };
}
for (const [name, stop, shell] of [
  ["Ctrl+C", (terminal) => terminal.stdin.write("\x03"), []],
  // A real window runs a shell. When it closes, the hangup ends the shell and
  // then reaches every process of the job that the shell started.
  [
    "a closed terminal window",
    (terminal) => terminal.stdin.end(),
    ["/bin/sh", "-c", '"$0" "$@"; true'],
  ],
])
  test(
    `${name} keeps a managed session while its draft is unsaved, then stops it with its report`,
    { timeout: 30000 },
    async (t) => {
      const f = await managedSession(t, shell);
      const before = await f.asked();
      stop(f.terminal);
      // Wait until the guard has asked about the draft or the session has ended.
      await until(
        async () =>
          (await f.asked()) > before ||
          (await read(f.closed)) ||
          !(await f.childAlive()),
      );
      await new Promise((done) => setTimeout(done, 300));
      assert.equal(await read(f.closed), null, "The draft is still open");
      assert.equal(await f.childAlive(), true);
      assert.notEqual(await read(join(f.store, "native-session.json")), null);
      if (!shell.length)
        assert.match(f.shown(), /discard the draft, then press Ctrl\+C again/);
      await fs.writeFile(f.draft, "false");
      await f.stop();
      await until(
        async () => !(await read(join(f.store, "native-session.json"))),
      );
      const code = await f.exited;
      if (!shell.length) assert.equal(code, 0);
      assert.equal(await read(f.closed), "closed");
      assert.equal((await f.child()).status, "closed");
      const reports = await fs.readdir(join(f.store, "reports"));
      assert.equal(reports.length, 1, "The final report is kept");
    },
  );
