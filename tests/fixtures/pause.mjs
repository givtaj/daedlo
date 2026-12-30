import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

setFlagsFromString("--expose-gc");
const collect = runInNewContext("gc");

// Pauses a child process until its test kills it. Nobody calls `resume`, but it
// holds the pause: a promise that nothing refers to is garbage, together with
// everything that waits for it, so the collector would close a paused upgrade's
// database and its lock would be gone. The collection before READY makes a pause
// that isn't held fail every time, not only now and then.
export const pause = () =>
  new Promise((resume) => {
    globalThis.resume = resume;
    setInterval(() => {}, 1000);
    setImmediate(() => {
      collect();
      process.stdout.write("READY\n");
    });
  });
