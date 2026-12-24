import { readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildStarterModel } from "../examples/starter/build-model.mjs";
const output = resolve(
  process.env.DAEDLO_STARTER_OUTPUT ??
    `artifacts/alpha4-starter/check-${Date.now()}-${process.pid}`,
);
if (
  !process.env.DAEDLO_STARTER_ENGINE &&
  !process.env.DAEDLO_STARTER_INVALID_ENGINE
) {
  const build = await buildStarterModel({
    output: resolve(output, "build"),
    offline: true,
  });
  process.env.DAEDLO_STARTER_ENGINE = build.enginePath;
  process.env.DAEDLO_STARTER_INVALID_ENGINE = build.invalidEnginePath;
}
process.env.DAEDLO_STARTER_OUTPUT = output;
const record = process.argv.includes("--record");
const recording = resolve(output, "starter-run.jsonl");
if (record) {
  await rm(recording, { force: true });
  process.env.DAEDLO_RECORDED_ENGINE = process.env.DAEDLO_STARTER_ENGINE;
  process.env.DAEDLO_RECORDED_RUN = recording;
  process.env.DAEDLO_STARTER_ENGINE = fileURLToPath(
    new URL("./starter-run-recorder.mjs", import.meta.url),
  );
}
// Runs the same acceptance shipped with the portable starter.
await import("../examples/starter/acceptance.mjs");
if (record) {
  // Only a run that passed gets here. The engine keeps nothing between two
  // questions, so a repeated one adds nothing.
  const lines = new Set((await readFile(recording, "utf8")).split("\n"));
  await writeFile(
    new URL("./fixtures/starter-run.jsonl", import.meta.url),
    [...lines].join("\n"),
  );
}
