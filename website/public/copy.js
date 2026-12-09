// Adds a Copy button to each command block marked with data-copy. Without
// JavaScript the commands stay visible and can be selected by hand.
for (const pre of document.querySelectorAll("pre[data-copy]")) {
  const code = pre.querySelector("code") ?? pre;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "command-copy";
  button.textContent = "Copy";

  const status = document.createElement("span");
  status.className = "command-status";
  status.setAttribute("role", "status");

  pre.after(button, status);

  button.addEventListener("click", async () => {
    status.textContent = "";
    try {
      await navigator.clipboard.writeText(code.textContent);
      status.textContent = "Copied.";
    } catch {
      pre.tabIndex = -1;
      pre.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = "Text selected. Use Copy, Ctrl+C or Command+C.";
    }
  });
}
