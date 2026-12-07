// Reviewed synthetic notebook runner. The application model and guarded adapter
// remain unchanged; no application transition graph lives in this runner.
import { pathToFileURL } from "node:url";
import { createNotebookAdapter } from "./adapter.mjs";

export function createContainerDriverSession({
  runtime,
  page,
  context,
  enginePath,
  runJournal,
}) {
  return runtime.createDriverSession({
    page,
    context,
    enginePath,
    adapter: createNotebookAdapter(page),
    ...(runJournal ? { runJournal } : {}),
  });
}

// This conformance runner supplies explicit container execution. It is not a
// managed installation and must never silently pass native launch/install hooks.
export function createManagedLaunch() {
  throw Error(
    "Use the explicitly reviewed container runner; native managed launch is unsupported.",
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  throw Error(
    "Container conformance does not provide native installation hooks.",
  );
