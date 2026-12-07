#!/usr/bin/env node
import {
  runUniversalCli,
  parseUniversalArguments,
} from "../../universal/src/cli.mjs";
import { assertContainerOwnership } from "./ownership-guard.mjs";
import { guardCommandPaths } from "./paths.mjs";
import { spawn } from "node:child_process";
import { isAbsolute } from "node:path";
const ownership = {
  ownershipDirectory: "/ownership",
  workspaceDirectory: "/workspace",
};
async function main() {
  if (process.getuid?.() === 0)
    throw Error("Universal containers require a non-root user.");
  const args = process.argv.slice(2);
  if (args.length === 1 && ["--help", "help"].includes(args[0]))
    return runUniversalCli(args);
  if (args[0] === "initialize-container" && args.length === 1) {
    const identity = await assertContainerOwnership({
      ...ownership,
      initialize: true,
    });
    console.log(
      JSON.stringify({
        status: "initialized",
        generation: identity.generation,
      }),
    );
    return;
  }
  await assertContainerOwnership(ownership);
  if (args[0] === "run-reviewed") {
    if (!isAbsolute(args[1] ?? ""))
      throw Error("run-reviewed requires an explicit reviewed runner path.");
    const child = spawn(process.execPath, args.slice(1), { stdio: "inherit" });
    const forward = (signal) => child.kill(signal);
    const term = () => forward("SIGTERM"),
      interrupt = () => forward("SIGINT");
    process.on("SIGTERM", term);
    process.on("SIGINT", interrupt);
    try {
      process.exitCode = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code) => resolve(code ?? 1));
      });
    } finally {
      process.off("SIGTERM", term);
      process.off("SIGINT", interrupt);
    }
    return;
  }
  const cli = args.length
    ? args
    : [
        "serve",
        "--workspace",
        process.env.DAEDLO_WORKSPACE ?? "/workspace/data",
        "--port",
        process.env.DAEDLO_PORT ?? "43110",
        "--container-origin",
        process.env.DAEDLO_PUBLIC_ORIGIN ?? "http://127.0.0.1:43110",
      ];
  if (cli[0] === "serve") {
    if (!cli.includes("--port"))
      cli.push("--port", process.env.DAEDLO_PORT ?? "43110");
    if (!cli.includes("--container-origin"))
      cli.push(
        "--container-origin",
        process.env.DAEDLO_PUBLIC_ORIGIN ?? "http://127.0.0.1:43110",
      );
  }
  const parsed = parseUniversalArguments(cli);
  await guardCommandPaths(parsed);
  await runUniversalCli(cli);
}
main().catch((error) => {
  console.error(
    JSON.stringify({
      ok: false,
      code: error.code ?? "container_failed",
      message: error.message,
    }),
  );
  process.exitCode = 1;
});
