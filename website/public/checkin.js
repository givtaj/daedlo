// A local presentation of the retained observation steps, never a live request.
const inReplay = (selector) => document.querySelector(".replay " + selector);
const timeline = inReplay(".timeline");
const choices = inReplay(".comparison");
const advance = inReplay(".advance");
const ticket = inReplay(".ticket");
const frames = [
  {
    narration:
      "The draft is ready. Save the check-in to see what happened when our test intercepted the server’s reply.",
    app: "Draft",
    message: "Ready to save for today.",
    action: "Save check-in",
    requests: 0,
  },
  {
    narration:
      "The server accepted the save. Our test dropped its reply before Roots could see it. The draft stayed in place, locked until we retried.",
    app: "Unconfirmed",
    message: "Save unconfirmed. Keep this tab open.",
    action: "Retry same save",
    requests: 1,
  },
  {
    narration:
      "Roots sent the same note with the original request ID. The server returned the first record. Would it survive a reload?",
    app: "Saved",
    message: "Saved for today.",
    action: "Reload and read",
    requests: 2,
  },
  {
    narration:
      "Reloading sent no writes. The independent read matched the original ID, day, feeling and note. One record remained. Try the missing note below.",
    app: "Saved",
    message: "Saved for today.",
    action: "Replay",
    requests: 2,
  },
];
function show(step, missing = false) {
  const frame = frames[step];
  const final = step === 3;
  inReplay(".narration").textContent = missing
    ? "We removed the note from a copy of the independent read. The check failed even though Roots showed “Saved”. The stored entry stayed intact."
    : frame.narration;
  inReplay(".outcome").toggleAttribute("data-pending", step === 1);
  inReplay(".outcome").textContent = frame.message;
  advance.textContent = frame.action;
  advance.onclick = () => show((step + 1) % frames.length);
  inReplay(".step").textContent = "0" + (step + 1) + " / 04";
  inReplay("[data-count]").textContent = frame.requests;
  inReplay("[data-app]").textContent = frame.app;
  inReplay("[data-read]").textContent = missing
    ? "Note missing"
    : final
      ? "Same check-in"
      : "Not checked";
  ticket.querySelectorAll("[data-final]").forEach((el) => {
    el.hidden = !final;
  });
  inReplay("[data-outcome]").textContent = missing ? "Unknown" : "Success";
  inReplay(".verdict").textContent = missing
    ? "Failed · injected"
    : final
      ? "Verified"
      : "Recorded result";
  ticket.toggleAttribute("data-failed", missing);
  choices.hidden = !final;
  [...timeline.children].forEach((el, i) =>
    el.setAttribute("aria-pressed", i === step),
  );
  [...choices.children].forEach((el, i) =>
    el.setAttribute("aria-pressed", i === Number(missing)),
  );
}
[...timeline.children].forEach((el, index) =>
  el.addEventListener("click", () => show(index)),
);
[...choices.children].forEach((el, index) =>
  el.addEventListener("click", () => show(3, index === 1)),
);
show(1);
timeline.hidden = false;
advance.hidden = false;
