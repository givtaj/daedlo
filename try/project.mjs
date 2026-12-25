// A project that only attaches: Daedlo starts, reads the page's title once and ends.
import { fileURLToPath } from "node:url";
export const createProject = () => ({
  url: process.env.SHOP_URL,
  enginePath: fileURLToPath(new URL("model.mjs", import.meta.url)),
  createAdapter: ({ page }) => ({
    model: { id: "cursor_try", version: "1" },
    observe: async () => ({ session: "s", connected: true, facts: { notes: await page.title() } }),
    handlers: { open_entry: async () => {}, type_text: async () => {} },
    close: async () => {},
  }),
});
