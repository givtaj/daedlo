import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import net from "node:net";
import { join } from "node:path";
import {
  publishOwnership,
  startOwnership,
  assertContainerOwnership,
} from "../container/universal/ownership-guard.mjs";

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp("/tmp/dco-"));
  const liveOwners = [];
  t.after(async () => {
    for (const handle of liveOwners.reverse()) await handle.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  const ownershipDirectory = join(root, "ownership");
  const workspaceDirectory = join(root, "workspace");
  await fs.mkdir(ownershipDirectory);
  await fs.mkdir(workspaceDirectory);
  const opts = { ownershipDirectory, workspaceDirectory };
  return {
    root,
    liveOwners,
    ...opts,
    opts,
    binding: join(workspaceDirectory, ".daedlo-container-owner.json"),
  };
}
async function liveOwnership(f) {
  const handle = await startOwnership(f.ownershipDirectory);
  f.liveOwners.push(handle);
  return handle.identity;
}
async function snapshot(path) {
  const entries = await fs.readdir(path, { withFileTypes: true });
  return Object.fromEntries(
    await Promise.all(
      entries.map(async (e) => [
        e.name,
        e.isSymbolicLink()
          ? { symlink: await fs.readlink(join(path, e.name)) }
          : e.isSocket()
            ? { socket: true }
            : e.isDirectory()
              ? await snapshot(join(path, e.name))
              : (await fs.readFile(join(path, e.name))).toString("hex"),
      ]),
    ),
  );
}
const unproven = { code: "container_ownership_unproven" };
const changed = { code: "container_ownership_changed" };

test("ownership lifetime binds an empty workspace once and ordinary reads never change customer data", async (t) => {
  const f = await fixture(t);
  const identity = await liveOwnership(f);
  await assert.rejects(assertContainerOwnership(f.opts), unproven);
  assert.deepEqual(await fs.readdir(f.workspaceDirectory), []);
  assert.deepEqual(
    await assertContainerOwnership({ ...f.opts, initialize: true }),
    identity,
  );
  await fs.writeFile(
    join(f.workspaceDirectory, "customer-history"),
    "never replay or rewrite",
  );
  const before = await snapshot(f.workspaceDirectory);
  assert.deepEqual(await assertContainerOwnership(f.opts), identity);
  assert.deepEqual(
    await assertContainerOwnership({ ...f.opts, initialize: true }),
    identity,
  );
  assert.deepEqual(await snapshot(f.workspaceDirectory), before);
});

test("new coordinator lifetime refuses the old binding even in the identical process and namespace", async (t) => {
  const f = await fixture(t);
  const namespace =
    process.platform === "linux"
      ? await fs.readlink("/proc/self/ns/pid")
      : `pid:${process.pid}`;
  const first = await liveOwnership(f);
  await assertContainerOwnership({ ...f.opts, initialize: true });
  await fs.writeFile(join(f.workspaceDirectory, "history"), "retained");
  const before = await snapshot(f.workspaceDirectory);
  const oldGeneration = await fs.readFile(
    join(f.ownershipDirectory, `generation-${first.generation}.json`),
  );
  const second = await liveOwnership(f);
  assert.notEqual(second.generation, first.generation);
  assert.equal(
    process.platform === "linux"
      ? await fs.readlink("/proc/self/ns/pid")
      : `pid:${process.pid}`,
    namespace,
  );
  await assert.rejects(assertContainerOwnership(f.opts), changed);
  await assert.rejects(
    assertContainerOwnership({ ...f.opts, initialize: true }),
    changed,
  );
  assert.deepEqual(await snapshot(f.workspaceDirectory), before);
  assert.deepEqual(
    await fs.readFile(
      join(f.ownershipDirectory, `generation-${first.generation}.json`),
    ),
    oldGeneration,
  );
  assert.equal(
    (await fs.readdir(f.ownershipDirectory)).filter(
      (x) => x.startsWith("generation-") && x.endsWith(".json"),
    ).length,
    2,
  );
});

test("missing binding never adopts an existing workspace, even with initialize explicitly requested", async (t) => {
  for (const entry of ["file", "directory"]) {
    const f = await fixture(t);
    await liveOwnership(f);
    if (entry === "file")
      await fs.writeFile(join(f.workspaceDirectory, "history"), "keep");
    else await fs.mkdir(join(f.workspaceDirectory, "data"));
    const before = await snapshot(f.workspaceDirectory);
    await assert.rejects(
      assertContainerOwnership({ ...f.opts, initialize: true }),
      unproven,
    );
    assert.deepEqual(await snapshot(f.workspaceDirectory), before);
  }
});

test("absent, oversized, corrupt and symlinked coordinator proofs refuse before binding or effects", async (t) => {
  const modes = [
    "missing-current",
    "missing-generation",
    "oversized",
    "bad-hash",
    "symlink-current",
    "symlink-generation",
  ];
  for (const mode of modes) {
    const f = await fixture(t);
    const identity = await liveOwnership(f);
    const current = join(f.ownershipDirectory, "current.json");
    const generation = join(
      f.ownershipDirectory,
      `generation-${identity.generation}.json`,
    );
    if (mode === "missing-current") await fs.unlink(current);
    if (mode === "missing-generation") await fs.unlink(generation);
    if (mode === "oversized") await fs.writeFile(current, "x".repeat(1025));
    if (mode === "bad-hash")
      await fs.writeFile(
        generation,
        JSON.stringify({
          schemaVersion: 1,
          generation: identity.generation,
          createdAt: "2020-01-01T00:00:00.000Z",
        }) + "\n",
      );
    if (mode.startsWith("symlink-")) {
      const file = mode === "symlink-current" ? current : generation;
      const foreign = join(f.root, "foreign");
      await fs.rename(file, foreign);
      await fs.symlink(foreign, file);
    }
    const ownerBefore = await snapshot(f.ownershipDirectory);
    let effects = 0;
    await assert.rejects(
      (async () => {
        await assertContainerOwnership({ ...f.opts, initialize: true });
        effects++;
      })(),
      unproven,
      mode,
    );
    assert.equal(effects, 0);
    assert.deepEqual(await fs.readdir(f.workspaceDirectory), []);
    assert.deepEqual(await snapshot(f.ownershipDirectory), ownerBefore);
  }
});

test("changed, corrupt and symlinked workspace bindings remain retained and are never overwritten", async (t) => {
  for (const mode of ["different", "corrupt", "symlink"]) {
    const f = await fixture(t);
    await liveOwnership(f);
    await assertContainerOwnership({ ...f.opts, initialize: true });
    if (mode === "different") await liveOwnership(f);
    if (mode === "corrupt") await fs.writeFile(f.binding, "{bad-json");
    if (mode === "symlink") {
      const foreign = join(f.root, "foreign-binding");
      await fs.rename(f.binding, foreign);
      await fs.symlink(foreign, f.binding);
    }
    const before = await snapshot(f.workspaceDirectory);
    await assert.rejects(
      assertContainerOwnership({ ...f.opts, initialize: true }),
      mode === "different" ? changed : unproven,
    );
    assert.deepEqual(await snapshot(f.workspaceDirectory), before);
  }
});

test("symlinked directories and malformed options never create a binding", async (t) => {
  const f = await fixture(t);
  await liveOwnership(f);
  const link = join(f.root, "linked");
  await fs.symlink(f.workspaceDirectory, link);
  for (const opts of [
    { ...f.opts, workspaceDirectory: link, initialize: true },
    { ...f.opts, ownershipDirectory: link, initialize: true },
    { ...f.opts, initialize: "true" },
    {
      ...f.opts,
      workspaceDirectory: f.workspaceDirectory + "/../workspace",
      initialize: true,
    },
  ])
    await assert.rejects(assertContainerOwnership(opts), unproven);
  assert.deepEqual(await fs.readdir(f.workspaceDirectory), []);
});

test("concurrent first claims either verify the exact same lifetime or refuse without rebinding", async (t) => {
  const f = await fixture(t);
  const identity = await liveOwnership(f);
  const results = await Promise.allSettled(
    Array.from({ length: 4 }, () =>
      assertContainerOwnership({ ...f.opts, initialize: true }),
    ),
  );
  for (const result of results) {
    if (result.status === "fulfilled") assert.deepEqual(result.value, identity);
    else assert.equal(result.reason.code, "container_ownership_unproven");
  }
  const names = await fs.readdir(f.workspaceDirectory);
  // Contending staged proofs are retained for explicit inspection, never adopted.
  if (names.includes(".daedlo-container-owner.json"))
    assert.deepEqual(await assertContainerOwnership(f.opts), identity);
  else await assert.rejects(assertContainerOwnership(f.opts), unproven);
});

test("publisher refuses corrupt current proof without replacing or deleting retained generation records", async (t) => {
  const f = await fixture(t);
  await liveOwnership(f);
  await fs.writeFile(join(f.ownershipDirectory, "current.json"), "broken");
  const before = await snapshot(f.ownershipDirectory);
  await assert.rejects(publishOwnership(f.ownershipDirectory), unproven);
  assert.deepEqual(await snapshot(f.ownershipDirectory), before);
});

test("published but non-listening owner cannot bind a fresh workspace", async (t) => {
  const f = await fixture(t);
  await publishOwnership(f.ownershipDirectory);
  await assert.rejects(
    assertContainerOwnership({ ...f.opts, initialize: true }),
    unproven,
  );
  assert.deepEqual(await fs.readdir(f.workspaceDirectory), []);
});

test("a stopped owner and a restored stale pointer cannot authorize fresh binding", async (t) => {
  const f = await fixture(t);
  await liveOwnership(f);
  const oldPointer = await fs.readFile(
    join(f.ownershipDirectory, "current.json"),
  );
  await f.liveOwners[0].close();
  await assert.rejects(
    assertContainerOwnership({ ...f.opts, initialize: true }),
    unproven,
  );
  assert.deepEqual(await fs.readdir(f.workspaceDirectory), []);
  await liveOwnership(f);
  await fs.writeFile(join(f.ownershipDirectory, "current.json"), oldPointer);
  await assert.rejects(
    assertContainerOwnership({ ...f.opts, initialize: true }),
    unproven,
  );
  assert.deepEqual(await fs.readdir(f.workspaceDirectory), []);
});

test("fake, oversized and silent nonce responses refuse without workspace writes", async (t) => {
  for (const mode of ["wrong-nonce", "oversized", "silent"]) {
    const f = await fixture(t);
    const identity = await publishOwnership(f.ownershipDirectory);
    const connections = new Set();
    const server = net.createServer((socket) => {
      connections.add(socket);
      socket.on("close", () => connections.delete(socket));
      socket.on("error", () => {});
      socket.on("data", () => {
        if (mode === "wrong-nonce")
          socket.end(
            JSON.stringify({
              generation: identity.generation,
              nonce: "0".repeat(48),
            }) + "\n",
          );
        if (mode === "oversized") socket.end("x".repeat(257));
      });
    });
    const path = join(
      f.ownershipDirectory,
      `generation-${identity.generation}.sock`,
    );
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(path, resolve);
    });
    try {
      await assert.rejects(
        assertContainerOwnership({ ...f.opts, initialize: true }),
        unproven,
      );
      assert.deepEqual(await fs.readdir(f.workspaceDirectory), []);
    } finally {
      for (const socket of connections) socket.destroy();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }
});

test("ownership close preserves a substituted socket path and permits explicit corrected retry", async (t) => {
  const f = await fixture(t);
  const identity = await liveOwnership(f);
  const socketPath = join(
    f.ownershipDirectory,
    `generation-${identity.generation}.sock`,
  );
  const retained = join(f.ownershipDirectory, "retained-socket");
  await fs.rename(socketPath, retained);
  await fs.writeFile(socketPath, "foreign content");
  await assert.rejects(f.liveOwners[0].close(), unproven);
  assert.equal(await fs.readFile(socketPath, "utf8"), "foreign content");
  await fs.unlink(socketPath);
  await fs.rename(retained, socketPath);
  await f.liveOwners[0].close();
  await assert.rejects(
    assertContainerOwnership({ ...f.opts, initialize: true }),
    unproven,
  );
  assert.deepEqual(await fs.readdir(f.workspaceDirectory), []);
});
