export function bindAreas(api, node) {
  const root = document.querySelector("#areas-view");
  const find = (selector) => root.querySelector(selector);
  let catalog,
    selected,
    task,
    loading = false;
  let sourceTrigger;

  function closeSource(returnFocus = false) {
    find("#area-source-panel").hidden = true;
    find("#area-source-content").textContent = "";
    if (returnFocus) sourceTrigger?.focus();
    sourceTrigger = null;
  }

  async function openSource(source, trigger, receiptTitle) {
    sourceTrigger = trigger;
    const panel = find("#area-source-panel");
    const status = find("#area-source-status");
    const content = find("#area-source-content");
    find("#area-source-title").textContent = receiptTitle ?? source.path;
    content.classList.toggle("area-receipt-text", Boolean(receiptTitle));
    status.textContent = receiptTitle ? "Reading result…" : "Reading source…";
    content.hidden = true;
    content.textContent = "";
    panel.hidden = false;
    const close = find("#area-close-source");
    close.textContent = receiptTitle ? "Close result" : "Close source";
    close.focus();
    try {
      const { content: text } = await api(source.url);
      if (sourceTrigger !== trigger) return;
      content.textContent = text;
      content.hidden = false;
      status.textContent = "";
    } catch (error) {
      if (sourceTrigger === trigger) status.textContent = error.message;
    }
  }

  function sourceControl(source, receiptTitle) {
    if (!source.available) {
      const description = node("div");
      description.append(
        node("code", source.path),
        node(
          "p",
          "Open this path in the matching Daedlo source checkout.",
          "subtle",
        ),
      );
      return description;
    }
    const label = receiptTitle
      ? "View " + receiptTitle.toLowerCase()
      : source.path;
    const button = node("button", label, "area-source-link");
    button.type = "button";
    button.addEventListener(
      "click",
      () => void openSource(source, button, receiptTitle),
    );
    return button;
  }

  function selectArea(id) {
    selected = catalog.areas.find((area) => area.id === id);
    task = catalog.tasks.find((item) => item.id === selected.nextTaskId);
    closeSource();
    find("#area-handoff").hidden = true;
    find("#area-overview").hidden = false;
    root.querySelectorAll("[data-area]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.area === id));
    });
    find("#area-title").textContent = selected.name;
    find("#area-description").textContent = selected.description;
    find("#area-shipped").textContent = selected.shipped;
    find("#area-local-verified").textContent = selected.localVerified;
    const receiptContainer = find("#area-verification-receipt");
    receiptContainer.replaceChildren();
    for (const [source, title] of [
      [selected.integrationReceipt, "Integration verdict"],
      [selected.verificationReceipt, "Installed-package result"],
    ]) {
      if (source?.available) {
        const row = node("div");
        row.append(sourceControl(source, title));
        receiptContainer.append(row);
      }
    }
    find("#area-connections").textContent = selected.connections;
    find("#area-source").replaceChildren(sourceControl(selected.source));
    find("#area-task-owner").textContent = task.product;
    find("#area-task-status").textContent = task.status;
    find("#area-task-title").textContent = task.title;
    find("#area-task-note").textContent = task.summary;
  }

  function handoff() {
    closeSource();
    find("#area-overview").hidden = true;
    find("#area-handoff").hidden = false;
    find("#area-brief-title").textContent = task.title;
    find("#area-brief-summary").textContent = task.summary;
    find("#area-back").textContent = "Back to " + selected.name;
    const names = [task.primaryArea, ...task.relatedAreas].map(
      (id) => catalog.areas.find((area) => area.id === id).name,
    );
    find("#area-brief-scope").textContent =
      task.product + " · " + names.join(" and ");
    find("#area-brief-target").textContent = task.target;
    find("#area-checks").replaceChildren(
      ...task.checks.map((text) => node("li", text)),
    );
    find("#area-task-sources").replaceChildren(
      ...task.sources.map((source) => sourceControl(source)),
    );
    find(".area-file-list").open = false;
    find("#area-brief-preview").open = false;
    find("#area-brief-text").value = task.brief;
    find("#area-copy-status").textContent = "";
    find("#area-back").focus();
  }

  async function load() {
    if (loading || catalog) return;
    loading = true;
    find("#areas-message").textContent = "Reading the area map…";
    find("#areas-retry").hidden = true;
    try {
      catalog = await api("/api/areas");
      const date = find("#area-as-of");
      date.dateTime = catalog.asOf;
      date.textContent = catalog.asOf;
      selectArea(catalog.tasks[0].primaryArea);
      find("#areas-content").hidden = false;
      find("#areas-message").textContent = "";
    } catch (error) {
      catalog = null;
      find("#areas-message").textContent = error.message;
      find("#areas-retry").hidden = false;
    } finally {
      loading = false;
    }
  }

  for (const button of root.querySelectorAll("[data-area]"))
    button.addEventListener("click", () => selectArea(button.dataset.area));
  find("#areas-retry").addEventListener("click", load);
  find("#area-close-source").addEventListener("click", () => closeSource(true));
  find("#area-prepare").addEventListener("click", handoff);
  find("#area-back").addEventListener("click", () => {
    selectArea(selected.id);
    find("#area-prepare").focus();
  });
  find("#area-copy").addEventListener("click", async () => {
    const requested = task;
    const current = () => task === requested && !find("#area-handoff").hidden;
    try {
      await navigator.clipboard.writeText(requested.brief);
      if (current()) find("#area-copy-status").textContent = "Brief copied.";
    } catch {
      if (!current()) return;
      find("#area-brief-preview").open = true;
      const text = find("#area-brief-text");
      text.focus();
      text.select();
      find("#area-copy-status").textContent =
        "Brief selected. Copy it into your agent chat.";
    }
  });
  return load;
}
