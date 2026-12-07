export function bindAreas(api, node) {
  const root = document.querySelector("#areas-view");
  const find = (selector) => root.querySelector(selector);
  let catalog,
    selected,
    loading = false;
  let sourceTrigger;

  function closeSource(returnFocus = false) {
    find("#area-source-panel").hidden = true;
    find("#area-source-content").textContent = "";
    if (returnFocus) sourceTrigger?.focus();
    sourceTrigger = null;
  }

  async function openSource(source, trigger) {
    sourceTrigger = trigger;
    const panel = find("#area-source-panel");
    const status = find("#area-source-status");
    const content = find("#area-source-content");
    find("#area-source-title").textContent = source.path;
    status.textContent = "Reading source…";
    content.hidden = true;
    content.textContent = "";
    panel.hidden = false;
    find("#area-close-source").focus();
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

  function sourceControl(source) {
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
    const button = node("button", source.path, "area-source-link");
    button.type = "button";
    button.addEventListener("click", () => void openSource(source, button));
    return button;
  }

  function primary() {
    return catalog.areas.find(
      (area) => area.id === catalog.task.primaryArea.toLowerCase(),
    );
  }

  function selectArea(id) {
    selected = catalog.areas.find((area) => area.id === id);
    const task = catalog.task;
    closeSource();
    find("#area-handoff").hidden = true;
    find("#area-overview").hidden = false;
    root.querySelectorAll("[data-area]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.area === id));
    });
    find("#area-title").textContent = selected.name;
    find("#area-description").textContent = selected.description;
    find("#area-connections").textContent = selected.connections;
    find("#area-source").replaceChildren(sourceControl(selected.source));
    find("#area-task-owner").textContent =
      primary().name + " · " + task.product;
    find("#area-task-status").textContent = task.status;
    find("#area-task-title").textContent = task.title;
    find("#area-task-note").textContent = selected.taskNote;
    find("#area-prepare").textContent =
      id === primary().id
        ? "Prepare agent handoff"
        : "View " + primary().name + " task";
  }

  function handoff() {
    const task = catalog.task;
    const owner = primary();
    if (selected.id !== owner.id) {
      selectArea(owner.id);
      return;
    }
    closeSource();
    find("#area-overview").hidden = true;
    find("#area-handoff").hidden = false;
    find("#area-brief-title").textContent = task.title;
    find("#area-brief-summary").textContent = task.summary;
    const names = [
      owner.name,
      ...task.relatedAreas.map(
        (id) => catalog.areas.find((area) => area.id === id.toLowerCase()).name,
      ),
    ];
    find("#area-brief-scope").textContent =
      task.product + " · " + names.join(" and ");
    find("#area-brief-target").textContent =
      task.base.slice(0, 7) +
      " → " +
      task.head.slice(0, 7) +
      " · fix " +
      task.fix.slice(0, 7);
    find("#area-checks").replaceChildren(
      ...task.checks.map((text) => node("li", text)),
    );
    find("#area-task-sources").replaceChildren(
      ...task.sources.map(sourceControl),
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
      selectArea(primary().id);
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
    selectArea(primary().id);
    find("#area-prepare").focus();
  });
  find("#area-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(catalog.task.brief);
      find("#area-copy-status").textContent = "Brief copied.";
    } catch {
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
