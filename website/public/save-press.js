// An in-memory illustration. No driver, live application or network requests.
const demo = document.querySelector(".experiment");
const stage = demo.querySelector(".stage");
const key = demo.querySelector(".machine");
const modes = demo.querySelectorAll("[data-mode]");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const show = (part, text) => {
  demo.querySelector("[data-" + part + "]").textContent = text;
};
const pause = (ms) =>
  motion.matches
    ? Promise.resolve()
    : new Promise((resolve) => setTimeout(resolve, ms));

async function simulate(mode) {
  if (key.getAttribute("aria-disabled") === "true") return;
  key.setAttribute("aria-disabled", "true");
  // A tap on the upper edge of the key can leave the receipt below the fold.
  const bounds = demo.getBoundingClientRect();
  if (bounds.top < 0 || bounds.bottom > innerHeight) {
    demo.scrollIntoView({
      block: "nearest",
      behavior: motion.matches ? "instant" : "smooth",
    });
  }
  for (const button of modes) {
    button.setAttribute("aria-disabled", "true");
    button.setAttribute("aria-pressed", String(mode === button.dataset.mode));
  }

  // Reset the simulated store on every press. The app always acknowledges
  // Save, independently of whether storage accepted the edit.
  const store = { name: "Lake" };
  const expected = "River";
  const readName = () => store.name;
  let draft = readName();
  stage.dataset.phase = "edit";
  show("field", draft);
  show("message", "Editing…");
  show("click", "—");
  show("app", "—");
  show("read", "—");
  show("explanation", "Change Lake to River.");
  show("verdict", "Editing name");
  await pause(450);
  draft = expected;
  show("field", draft);
  await pause(360);

  if (mode === "keep") store.name = draft;
  stage.dataset.phase = "saved";
  show("message", "Saved");
  show("click", "Completed");
  show("app", "Saved");
  show("verdict", "App says saved");
  show("explanation", "Will it survive a reload?");
  await pause(700);

  stage.dataset.phase = "reload";
  show("field", "…");
  show("message", "Reloading…");
  show("verdict", "Reading back");
  await pause(450);

  // Rebuild the editor from storage. Check the underlying record separately.
  show("field", readName());
  show("message", "After reload");
  const observed = readName();
  const match = observed === expected;
  show("read", observed);
  show("verdict", match ? "Change kept" : "Change lost");
  show(
    "explanation",
    match
      ? "River survived the reload."
      : "The app said “Saved” but the original name came back.",
  );
  stage.dataset.outcome = match ? "kept" : "lost";
  stage.dataset.phase = "done";
  key.setAttribute("aria-disabled", "false");
  for (const button of modes) button.setAttribute("aria-disabled", "false");
}

for (const button of modes) {
  button.addEventListener("click", () => simulate(button.dataset.mode));
}
key.addEventListener("click", () =>
  simulate(demo.querySelector('[data-mode][aria-pressed="true"]').dataset.mode),
);
demo.querySelector(".close-slip").addEventListener("click", () => {
  stage.dataset.phase = "ready";
  delete stage.dataset.outcome;
  modes.forEach((button) =>
    button.setAttribute("aria-pressed", String(button.dataset.mode === "keep")),
  );
  key.focus({ preventScroll: true });
});
key.disabled = false;
demo.querySelector(".demo-tools").hidden = false;
