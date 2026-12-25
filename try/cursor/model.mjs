#!/usr/bin/env node
// Stand-in model: two ways of typing, both always allowed once the entry is open.
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
const command = (id, writes) => ({ id, label: id, params: {}, writes });
const descriptor = { id: "cursor_try", version: "1", label: "Cursor try",
  states: ["entry"].map((id) => ({ id, label: id, parent: null, support: "supported" })),
  commands: [command("type_with_fill", false), command("type_like_a_person", false), command("type_without_waiting", false)], recipes: [] };
for await (const line of createInterface({ input: process.stdin })) {
  const q = JSON.parse(line), o = q.observation;
  const fp = o && createHash("sha256").update(JSON.stringify(o)).digest("hex");
  let r = { protocol: 1, id: q.id, ok: true };
  if (q.op === "hello") r.descriptor = descriptor;
  else if (q.op === "observe") Object.assign(r, { state: { id: "entry" }, fingerprint: fp, recipes: [], display: [],
    commands: descriptor.commands.map((c) => ({ id: c.id, enabled: true })) });
  else if (q.op === "verify") r.outcome = o.facts.notes === "ripe and sweet"
    ? { kind: "success", label: "The text is in the notes" }
    : { kind: "unknown", label: "The text is not in the notes" };
  else if (q.fingerprint !== fp) Object.assign(r, { ok: false, error_code: "stale_observation", error: "Changed" });
  else r.action = { id: q.command, params: q.params };
  process.stdout.write(JSON.stringify(r) + "\n");
}
