import fs from "node:fs/promises";
import { startOwnership } from "./ownership-guard.mjs";
if (process.getuid?.() === 0)
  throw Error("Ownership service must be non-root.");
const owner = await startOwnership("/ownership");
// /tmp is a fresh per-container tmpfs, so this cannot be a stale readiness flag.
await fs.writeFile("/tmp/ownership-ready", JSON.stringify(owner.identity), {
  flag: "wx",
  mode: 0o600,
});
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    void owner
      .close()
      .catch((error) =>
        console.error(
          JSON.stringify({ code: error.code, message: error.message }),
        ),
      );
  });
