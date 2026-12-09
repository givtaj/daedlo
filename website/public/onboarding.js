const prompts = [
  [
    "onboarding-prompt",
    "copy-onboarding-prompt",
    "copy-status",
    "Copied. Paste it into your coding agent with your application project open, then add your flow, the result you expect, one case to refuse and where test writes are safe.",
  ],
  [
    "managed-prompt",
    "copy-managed-prompt",
    "managed-copy-status",
    "Copied. Paste this into your coding agent with your application project open.",
  ],
];

for (const [promptId, buttonId, statusId, copied] of prompts) {
  const prompt = document.getElementById(promptId);
  const button = document.getElementById(buttonId);
  const status = document.getElementById(statusId);
  if (!prompt || !button || !status) continue;
  button.hidden = false;
  // A local flag ignores a second activation while a write is pending.
  // Disabling the button instead would drop keyboard focus to the page.
  let busy = false;
  button.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    status.textContent = "";
    try {
      await navigator.clipboard.writeText(prompt.textContent.trim());
      status.textContent = copied;
    } catch {
      // The first-run prompt sits in a closed disclosure. Open it so the
      // visitor can see and copy the selection.
      const disclosure = prompt.closest("details");
      if (disclosure) disclosure.open = true;
      prompt.focus();
      const range = document.createRange();
      range.selectNodeContents(prompt);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent =
        "Copy unavailable. Select the prompt below and copy it manually.";
    } finally {
      busy = false;
    }
  });
}
