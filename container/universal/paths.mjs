import fs from "node:fs/promises";
import { constants } from "node:fs";
import { isAbsolute, resolve, relative, join, sep } from "node:path";
const fail = () =>
  Object.assign(
    Error(
      "Container workspace operations must remain inside the fenced /workspace volume.",
    ),
    { code: "container_path_escape" },
  );
export async function confined(path, root = "/workspace") {
  if (typeof path !== "string" || !isAbsolute(path) || resolve(path) !== path)
    throw fail();
  const suffix = relative(root, path);
  if (suffix === ".." || suffix.startsWith(".." + sep) || isAbsolute(suffix))
    throw fail();
  let current = root;
  for (const part of ["", ...suffix.split(sep).filter(Boolean)]) {
    current = part ? join(current, part) : current;
    const stat = await fs.lstat(current).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (stat?.isSymbolicLink()) throw fail();
  }
  return path;
}
async function json(path) {
  const fd = await fs.open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || stat.size > 256 * 1024) throw fail();
    return JSON.parse(await fd.readFile("utf8"));
  } finally {
    await fd.close();
  }
}
export async function guardCommandPaths(
  { command, flags },
  root = "/workspace",
) {
  for (const key of ["workspace", "output", "preserve"])
    if (flags[key]) await confined(flags[key], root);
  if (command === "register") {
    await confined(resolve(flags.config), root);
    const config = await json(resolve(flags.config));
    await confined(config.workspace?.root, root);
    await confined(config.store, root);
  }
  if (["backup-recovery", "recover-backup"].includes(command)) {
    await confined(resolve(flags.backup), root);
    const intent = await json(join(resolve(flags.backup), "intent.json"));
    await confined(intent.sourceRoot, root);
  }
}
