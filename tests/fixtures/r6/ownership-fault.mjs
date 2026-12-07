// Actual coordinator-loss cuts. Included only in the conformance image.
import { publishOwnership } from "/opt/daedlo/container/universal/ownership-guard.mjs";
const phase = process.argv[2];
if (!["before-publish", "after-publish"].includes(phase))
  throw Error("Unknown ownership fault phase");
if (phase === "after-publish") await publishOwnership("/ownership");
console.log(JSON.stringify({ status: "READY", phase, pid: process.pid }));
setInterval(() => {}, 60000);
