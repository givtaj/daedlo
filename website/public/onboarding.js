const prompts = [
  ["onboarding-prompt", "copy-onboarding-prompt", "copy-status"],
  ["managed-prompt", "copy-managed-prompt", "managed-copy-status"],
];

for (const [promptId, buttonId, statusId] of prompts) {
  const prompt = document.getElementById(promptId);
  const button = document.getElementById(buttonId);
  const status = document.getElementById(statusId);
  if (!prompt || !button || !status) continue;
  button.hidden = false;
  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "";
    try {
      await navigator.clipboard.writeText(prompt.textContent.trim());
      status.textContent =
        "Copied. Paste this into Codex with your application project open.";
    } catch {
      prompt.focus();
      const range = document.createRange();
      range.selectNodeContents(prompt);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent =
        "Copy unavailable. Select the prompt below and copy it manually.";
    } finally {
      button.disabled = false;
    }
  });
}
