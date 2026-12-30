// Prints each failed test of a TAP file: name, time, error and the first places in our code, without the runner's paths.
import { readFileSync } from "node:fs";
const lines = readFileSync(process.argv[2], "utf8").split("\n"), clean = (s) => s.replaceAll(process.cwd() + "/", "").replaceAll("file://", "").replace(/\/(tmp|home|private|var)\/[^\s'")]*/g, "PATH");
for (let i = 0; i < lines.length; i++) {
  const hit = /^(\s*)not ok \d+ - (.*)$/.exec(lines[i]); if (!hit) continue;
  const block = []; for (let j = i + 2; j < lines.length && lines[j].trim() !== "..." && block.length < 60; j++) block.push(lines[j]);
  console.log(`TRY   not ok: ${clean(hit[2])}`);
  for (const line of block.filter((l) => /duration_ms|failureType|error:|code:|expected:|actual:|operator:/.test(l) || (/\.mjs:\d+/.test(l) && !/node:internal/.test(l)) || /^\s{4,}\S/.test(l)).slice(0, 24)) console.log(`TRY      ${clean(line).slice(0, 220)}`);
}
