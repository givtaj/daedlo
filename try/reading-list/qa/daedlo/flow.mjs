// Runs one flow through the viewer: node flow.mjs VIEWER_URL add_book|refuse_duplicate
const expected = {
  add_book: { outcome: "success", effect: "saved" },
  refuse_duplicate: { outcome: "validation", effect: "rejected" },
};
const [viewer, id] = process.argv.slice(2);
if (!viewer || !expected[id]) throw Error("Usage: node flow.mjs VIEWER_URL add_book|refuse_duplicate");

const { driver } = await (await fetch(new URL("/status", viewer))).json();
const response = await fetch(new URL("/command", viewer), {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ id, params: {}, revision: driver.revision, recipe: true }),
});
const { execution, outcome, effect, error, runId } = await response.json();
console.log(JSON.stringify({ id, execution, outcome, effect, error, runId }, null, 2));

const pass =
  execution === "completed" &&
  outcome?.kind === expected[id].outcome &&
  effect?.status === expected[id].effect;
console.log(pass ? "PASS" : "FAIL");
process.exitCode = pass ? 0 : 1;
