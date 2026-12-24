#!/usr/bin/env node
// Stands between the runtime and the starter's engine while
// `npm run test:starter -- --record` records a run: it passes every line on and
// appends each question with its answer to a file. That file holds everything
// the run reads and types, so use it for this made-up example only.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const { DAEDLO_RECORDED_ENGINE, DAEDLO_RECORDED_RUN } = process.env;
const engine = spawn(DAEDLO_RECORDED_ENGINE, [], {
  stdio: ["pipe", "pipe", "inherit"],
});
const questions = new Map();
createInterface({ input: engine.stdout }).on("line", (line) => {
  const { protocol, id, fingerprint, ...answered } = JSON.parse(line);
  const asked = questions.get(id);
  // The client adds protocol and id itself, and each model version has its own
  // fingerprints. Only an outdated one stays: it is why the engine refused.
  if (answered.error_code !== "stale_observation") delete asked.fingerprint;
  appendFileSync(
    DAEDLO_RECORDED_RUN,
    JSON.stringify({ asked, answered }) + "\n",
  );
  process.stdout.write(line + "\n");
});
for await (const line of createInterface({ input: process.stdin })) {
  const { protocol, id, ...asked } = JSON.parse(line);
  questions.set(id, asked);
  engine.stdin.write(line + "\n");
}
engine.stdin.end();
