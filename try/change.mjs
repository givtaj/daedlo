// Leaves the dialogs of all other tabs to the user.
import { readFileSync, writeFileSync } from "node:fs";
const file = "packages/runtime/src/open-chrome.mjs";
const text = readFileSync(file, "utf8");
const before = `    resources.attach(context, { label: "user's Chrome context" });
`;
if (text.split(before).length !== 2) throw Error("The place for the change is gone.");
writeFileSync(file, text.replace(before, `${before}    // Dialogs of other tabs belong to the user.
    let selected;
    context.on("dialog", (dialog) => {
      if (dialog.page() !== selected || selected.listenerCount("dialog")) return;
      (dialog.type() === "beforeunload" ? dialog.accept() : dialog.dismiss()).catch(() => {});
    });
`).replace(`    resources.attach(page, { label: "selected Chrome tab" });
`, `    selected = page;
    resources.attach(page, { label: "selected Chrome tab" });
`));
