#!/usr/bin/env node
// Stand-in model: two commands that are always allowed; the text must be in the notes afterwards.
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
const command = (id) => ({ id, label: id, params: {}, writes: false });
const descriptor = { id: "cursor_try", version: "1", label: "Cursor try",
  states: [{ id: "entry", label: "entry", parent: null, support: "supported" }],
  commands: [command("open_entry"), command("type_text")], recipes: [] };
for await (const line of createInterface({ input: process.stdin })) {
  const q = JSON.parse(line), o = q.observation;
  const fp = o && createHash("sha256").update(JSON.stringify(o)).digest("hex");
  let r = { protocol: 1, id: q.id, ok: true };
  if (q.op === "hello") r.descriptor = descriptor;
  else if (q.op === "observe") Object.assign(r, { state: { id: "entry" }, fingerprint: fp, recipes: [], display: [],
    commands: descriptor.commands.map((c) => ({ id: c.id, enabled: true })) });
  else if (q.op === "verify") r.outcome = o.facts.notes === "internationalization"
    ? { kind: "success", label: "The text is in the notes" }
    : { kind: "unknown", label: "The text is not in the notes" };
  else if (q.fingerprint !== fp) Object.assign(r, { ok: false, error_code: "stale_observation", error: "Changed" });
  else r.action = { id: q.command, params: q.params };
  process.stdout.write(JSON.stringify(r) + "\n");
}
