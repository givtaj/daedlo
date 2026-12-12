for (const pre of document.querySelectorAll(".universal-body pre, .docs-body pre")) {
  const code = pre.querySelector("code");
  if (!code) continue;

  const example = document.createElement("div");
  example.className = "command-example";

  const toolbar = document.createElement("div");
  toolbar.className = "command-toolbar";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-command";
  button.textContent = "Copy";

  const status = document.createElement("span");
  status.className = "copy-status";
  status.setAttribute("role", "status");

  toolbar.append(button, status);
  pre.before(example);
  example.append(toolbar, pre);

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
