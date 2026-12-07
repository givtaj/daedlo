import fs from "node:fs/promises";
import net from "node:net";
import { constants } from "node:fs";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { isAbsolute, join, resolve } from "node:path";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const MAX_BYTES = 1024;
const CURRENT = "current.json";
const BINDING = ".daedlo-container-owner.json";
const bytes = (value) => Buffer.from(JSON.stringify(value) + "\n");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino;
const exact = (value, keys) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...keys].sort().join(",");
function unproven() {
  return Object.assign(
    Error(
      "Container ownership is missing, changed during inspection or unproven; preserve the workspace and ownership volume.",
    ),
    { code: "container_ownership_unproven" },
  );
}
function changed() {
  return Object.assign(
    Error(
      "The container ownership service has a different lifetime; preserve the workspace and use an explicitly verified backup or recovery path.",
    ),
    { code: "container_ownership_changed" },
  );
}
async function directory(path) {
  if (typeof path !== "string" || !isAbsolute(path) || resolve(path) !== path)
    throw unproven();
  const stat = await fs.lstat(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (await fs.realpath(path)) !== path
  )
    throw unproven();
  return { path, stat };
}
async function assertDirectory(dir) {
  const stat = await fs.lstat(dir.path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    !sameFile(stat, dir.stat) ||
    (await fs.realpath(dir.path)) !== dir.path
  )
    throw unproven();
}
async function syncDirectory(dir) {
  await assertDirectory(dir);
  const fd = await fs.open(
    dir.path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY,
  );
  try {
    if (!sameFile(await fd.stat(), dir.stat)) throw unproven();
    await fd.sync();
  } finally {
    await fd.close();
  }
  await assertDirectory(dir);
}
async function readRecord(path, keys) {
  const fd = await fs.open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const before = await fd.stat();
    if (!before.isFile() || before.size < 1 || before.size > MAX_BYTES)
      throw unproven();
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    const { bytesRead } = await fd.read(buffer, 0, buffer.length, 0);
    const after = await fd.stat();
    const named = await fs.lstat(path);
    if (
      bytesRead !== before.size ||
      before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs ||
      before.ctimeMs !== after.ctimeMs ||
      !sameFile(after, named) ||
      named.isSymbolicLink()
    )
      throw unproven();
    const raw = buffer.subarray(0, bytesRead);
    const value = JSON.parse(raw.toString("utf8"));
    if (!exact(value, keys) || !bytes(value).equals(raw)) throw unproven();
    return { value, raw, stat: after };
  } finally {
    await fd.close();
  }
}
function validPointer(value) {
  return (
    value.schemaVersion === 1 &&
    typeof value.generation === "string" &&
    UUID.test(value.generation) &&
    typeof value.sha256 === "string" &&
    HASH.test(value.sha256)
  );
}
async function readCurrent(dir) {
  await assertDirectory(dir);
  const pointer = await readRecord(join(dir.path, CURRENT), [
    "schemaVersion",
    "generation",
    "sha256",
  ]);
  if (!validPointer(pointer.value)) throw unproven();
  const record = await readRecord(
    join(dir.path, `generation-${pointer.value.generation}.json`),
    ["schemaVersion", "generation", "createdAt"],
  );
  if (
    record.value.schemaVersion !== 1 ||
    record.value.generation !== pointer.value.generation ||
    typeof record.value.createdAt !== "string" ||
    new Date(record.value.createdAt).toISOString() !== record.value.createdAt ||
    hash(record.raw) !== pointer.value.sha256
  )
    throw unproven();
  const again = await readRecord(join(dir.path, CURRENT), [
    "schemaVersion",
    "generation",
    "sha256",
  ]);
  if (!again.raw.equals(pointer.raw) || !sameFile(again.stat, pointer.stat))
    throw unproven();
  await assertDirectory(dir);
  return pointer;
}
async function emptyExcept(dir, allowed = []) {
  await assertDirectory(dir);
  const handle = await fs.opendir(dir.path);
  for await (const entry of handle) {
    if (!allowed.includes(entry.name)) throw unproven();
  }
  await assertDirectory(dir);
}
async function writeExclusive(path, data) {
  const fd = await fs.open(
    path,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    0o600,
  );
  try {
    await fd.writeFile(data);
    await fd.sync();
    return await fd.stat();
  } finally {
    await fd.close();
  }
}
async function removeOwnedTemporary(path, stat, dir) {
  const named = await fs.lstat(path);
  if (!named.isFile() || named.isSymbolicLink() || !sameFile(named, stat))
    throw unproven();
  await fs.unlink(path);
  await syncDirectory(dir);
}
function translate(error) {
  return error?.code?.startsWith("container_ownership_") ? error : unproven();
}

/** Each coordinator process publishes a fresh lifetime, even if Linux reuses its namespace inode. */
export async function publishOwnership(path) {
  try {
    const dir = await directory(path);
    let previous;
    try {
      previous = await readCurrent(dir);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      // Missing generation bytes are not a fresh directory.
      try {
        await fs.lstat(join(dir.path, CURRENT));
        throw unproven();
      } catch (cause) {
        if (cause.code !== "ENOENT") throw cause;
      }
    }
    const generation = randomUUID();
    const record = bytes({
      schemaVersion: 1,
      generation,
      createdAt: new Date().toISOString(),
    });
    const identity = { schemaVersion: 1, generation, sha256: hash(record) };
    await writeExclusive(
      join(dir.path, `generation-${generation}.json`),
      record,
    );
    await syncDirectory(dir);
    const temporary = join(dir.path, `.current-${generation}.tmp`);
    await writeExclusive(temporary, bytes(identity));
    await syncDirectory(dir);
    if (previous) {
      const now = await readCurrent(dir);
      if (!now.raw.equals(previous.raw) || !sameFile(now.stat, previous.stat))
        throw changed();
    } else {
      try {
        await fs.lstat(join(dir.path, CURRENT));
        throw changed();
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    await assertDirectory(dir);
    // Only this mutable pointer is replaced. Every immutable generation remains.
    await fs.rename(temporary, join(dir.path, CURRENT));
    await syncDirectory(dir);
    const verified = await readCurrent(dir);
    if (!verified.raw.equals(bytes(identity))) throw changed();
    return identity;
  } catch (error) {
    throw translate(error);
  }
}

const HANDSHAKE_BYTES = 256;
const HANDSHAKE_TIMEOUT_MS = 1500;
const socketPath = (dir, identity) =>
  join(dir.path, `generation-${identity.generation}.sock`);

async function challengeOwner(dir, identity) {
  await assertDirectory(dir);
  const path = socketPath(dir, identity);
  const before = await fs.lstat(path);
  if (!before.isSocket() || before.isSymbolicLink()) throw unproven();
  const request = bytes({
    generation: identity.generation,
    nonce: randomBytes(24).toString("hex"),
  });
  await new Promise((resolve, reject) => {
    const connection = net.createConnection(path);
    let response = Buffer.alloc(0);
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      connection.destroy();
      if (error) reject(unproven());
      else resolve();
    };
    connection.setTimeout(HANDSHAKE_TIMEOUT_MS, () => finish(unproven()));
    connection.on("error", finish);
    connection.on("connect", () => connection.write(request));
    connection.on("data", (chunk) => {
      if (response.length + chunk.length > HANDSHAKE_BYTES)
        return finish(unproven());
      response = Buffer.concat([response, chunk]);
    });
    connection.on("end", () =>
      finish(response.equals(request) ? undefined : unproven()),
    );
    connection.on("close", () => {
      if (!finished) finish(unproven());
    });
  });
  const after = await fs.lstat(path);
  if (!after.isSocket() || after.isSymbolicLink() || !sameFile(before, after))
    throw unproven();
  await assertDirectory(dir);
}

/** The owner answers fresh challenges; durable pointer bytes alone cannot prove a live lifetime. */
export async function startOwnership(path) {
  const identity = await publishOwnership(path);
  const dir = await directory(path);
  const name = socketPath(dir, identity);
  const connections = new Set();
  const server = net.createServer((connection) => {
    connections.add(connection);
    connection.once("close", () => connections.delete(connection));
    connection.on("error", () => connection.destroy());
    connection.setTimeout(HANDSHAKE_TIMEOUT_MS, () => connection.destroy());
    let request = Buffer.alloc(0),
      answered = false;
    connection.on("data", (chunk) => {
      if (answered || request.length + chunk.length > HANDSHAKE_BYTES)
        return connection.destroy();
      request = Buffer.concat([request, chunk]);
      if (!request.includes(10)) return;
      try {
        const value = JSON.parse(request.toString("utf8"));
        if (
          !exact(value, ["generation", "nonce"]) ||
          value.generation !== identity.generation ||
          typeof value.nonce !== "string" ||
          !/^[a-f0-9]{48}$/.test(value.nonce) ||
          !bytes(value).equals(request)
        )
          return connection.destroy();
        answered = true;
        connection.end(request);
      } catch {
        connection.destroy();
      }
    });
  });
  let stat,
    closed = false,
    closing;
  const handle = {
    identity,
    close() {
      if (closed) return Promise.resolve();
      if (closing) return closing;
      closing = (async () => {
        // Node unlinks this path when closing a Unix listener. Refuse before
        // close if another actor substituted the path; retain the live handle.
        await assertDirectory(dir);
        const now = await fs.lstat(name);
        if (
          !stat ||
          !now.isSocket() ||
          now.isSymbolicLink() ||
          !sameFile(now, stat)
        )
          throw unproven();
        for (const connection of connections) connection.destroy();
        await new Promise((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
        await syncDirectory(dir);
        closed = true;
      })()
        .catch((error) => {
          throw translate(error);
        })
        .finally(() => {
          closing = undefined;
        });
      return closing;
    },
  };
  try {
    try {
      await fs.lstat(name);
      throw unproven();
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(name, resolve);
    });
    stat = await fs.lstat(name);
    if (!stat.isSocket() || stat.isSymbolicLink()) throw unproven();
    await fs.chmod(name, 0o600);
    await syncDirectory(dir);
    const current = await readCurrent(dir);
    if (!current.raw.equals(bytes(identity))) throw changed();
    await challengeOwner(dir, identity);
    return handle;
  } catch (cause) {
    const error = translate(cause);
    if (server.listening) {
      try {
        await handle.close();
      } catch {
        error.ownershipHandle = handle;
        error.cleanupFailed = true;
      }
    }
    throw error;
  }
}

/** Bind once. Never adopt a new lifetime or mutate the customer's data on mismatch. */
export async function assertContainerOwnership({
  ownershipDirectory,
  workspaceDirectory,
  initialize = false,
} = {}) {
  try {
    if (typeof initialize !== "boolean") throw unproven();
    const owner = await directory(ownershipDirectory);
    const workspace = await directory(workspaceDirectory);
    if (owner.path === workspace.path) throw unproven();
    const current = await readCurrent(owner);
    await challengeOwner(owner, current.value);
    const bindingPath = join(workspace.path, BINDING);
    let binding;
    try {
      binding = await readRecord(bindingPath, [
        "schemaVersion",
        "generation",
        "sha256",
      ]);
    } catch (error) {
      if (error.code !== "ENOENT" || !initialize) throw error;
      await emptyExcept(workspace);
      const temporaryName = `.daedlo-container-owner-${randomUUID()}.tmp`;
      const temporary = join(workspace.path, temporaryName);
      const stat = await writeExclusive(temporary, current.raw);
      await syncDirectory(workspace);
      const stillCurrent = await readCurrent(owner);
      if (!stillCurrent.raw.equals(current.raw)) throw changed();
      await challengeOwner(owner, stillCurrent.value);
      await emptyExcept(workspace, [temporaryName]);
      try {
        await fs.link(temporary, bindingPath);
      } catch (cause) {
        if (cause.code !== "EEXIST") throw cause;
      }
      await syncDirectory(workspace);
      binding = await readRecord(bindingPath, [
        "schemaVersion",
        "generation",
        "sha256",
      ]);
      // Only remove this invocation's temporary. Never touch the published binding.
      await removeOwnedTemporary(temporary, stat, workspace);
    }
    if (!validPointer(binding.value)) throw unproven();
    if (!binding.raw.equals(current.raw)) throw changed();
    const final = await readCurrent(owner);
    if (!final.raw.equals(current.raw) || !sameFile(final.stat, current.stat))
      throw changed();
    await challengeOwner(owner, final.value);
    await assertDirectory(workspace);
    const finalBinding = await readRecord(bindingPath, [
      "schemaVersion",
      "generation",
      "sha256",
    ]);
    if (
      !finalBinding.raw.equals(binding.raw) ||
      !sameFile(finalBinding.stat, binding.stat)
    )
      throw unproven();
    return current.value;
  } catch (error) {
    throw translate(error);
  }
}
