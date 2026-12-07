import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";
import { confined, guardCommandPaths } from "../container/universal/paths.mjs";
test("container commands cannot leave the fenced volume through operands, links or source bindings", async (t) => {
  const root = await fs.realpath(
    await fs.mkdtemp(join(os.tmpdir(), "r6-paths-")),
  );
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const data = join(root, "data");
  await fs.mkdir(data);
  assert.equal(await confined(join(data, "new"), root), join(data, "new"));
  for (const path of [
    "relative",
    "/tmp/elsewhere",
    root + "/../other",
    root + "-foreign/data",
  ])
    await assert.rejects(confined(path, root), {
      code: "container_path_escape",
    });
  await fs.symlink(os.tmpdir(), join(root, "link"));
  await assert.rejects(confined(join(root, "link", "elsewhere"), root), {
    code: "container_path_escape",
  });
  for (const key of ["workspace", "output", "preserve"])
    await assert.rejects(
      guardCommandPaths(
        { command: "restore", flags: { [key]: "/tmp/foreign" } },
        root,
      ),
      { code: "container_path_escape" },
    );
  const config = join(root, "config.json");
  await fs.writeFile(
    config,
    JSON.stringify({ workspace: { root: data }, store: join(root, "manager") }),
  );
  await guardCommandPaths({ command: "register", flags: { config } }, root);
  await fs.writeFile(
    config,
    JSON.stringify({
      workspace: { root: "/tmp/foreign" },
      store: join(root, "manager"),
    }),
  );
  await assert.rejects(
    guardCommandPaths({ command: "register", flags: { config } }, root),
    { code: "container_path_escape" },
  );
  await fs.writeFile(
    config,
    JSON.stringify({ workspace: { root: data }, store: "/tmp/foreign" }),
  );
  await assert.rejects(
    guardCommandPaths({ command: "register", flags: { config } }, root),
    { code: "container_path_escape" },
  );
  const backup = join(root, "backup");
  await fs.mkdir(backup);
  await fs.writeFile(
    join(backup, "intent.json"),
    JSON.stringify({ sourceRoot: "/tmp/foreign" }),
  );
  for (const command of ["backup-recovery", "recover-backup"])
    await assert.rejects(
      guardCommandPaths({ command, flags: { backup } }, root),
      { code: "container_path_escape" },
    );
  await fs.writeFile(
    join(backup, "intent.json"),
    JSON.stringify({ sourceRoot: data }),
  );
  await guardCommandPaths(
    { command: "recover-backup", flags: { backup } },
    root,
  );
});
