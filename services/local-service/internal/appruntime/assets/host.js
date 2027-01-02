"use strict";
let session, config, frame, generation, hostTools;
let hostDocument, loadedDocument, hasLoadedDocument, hostDocumentEpoch = 0, suspended = false;
let reviewing = false, actionBusy = false;
let registered = new Set();
const pendingActions = new Map();
const status = document.getElementById("status");
const taskState = document.getElementById("taskState");
const review = document.getElementById("review");
const allowed = new Set(["sql.dataVersion", "sql.query", "sql.execute", "sql.transaction", "sql.migrate", "ai.generate", "ai.generateLocal", "ai.cancel", "chat.addToDraft"]);
const hostMethods = ["ui.confirm", "ui.toast", "files.open", "files.save", "speech.speak", "speech.stop"];
for (const method of ["media.get", "media.put", "media.remove", "media.usage"]) allowed.add(method);
for (const method of hostMethods) allowed.add(method);
const bytes = text => new TextEncoder().encode(text).length;

// The preview runs without the workspace React bundle.
let activeMenu;
function choice(trigger, options) {
  const wrapper = document.createElement("span");
  wrapper.className = "choice";
  trigger.replaceWith(wrapper);
  wrapper.append(trigger);
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  const menu = document.createElement("div");
  menu.hidden = true;
  menu.id = "menu-" + crypto.randomUUID();
  menu.setAttribute("role", "listbox");
  const name = trigger.getAttribute("aria-label");
  menu.setAttribute("aria-label", name);
  trigger.setAttribute("aria-controls", menu.id);
  wrapper.append(menu);

  function close() {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (activeMenu === wrapper) activeMenu = undefined;
  }
  function open() {
    activeMenu?.dismiss();
    activeMenu = wrapper;
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    menu.querySelector('[aria-selected="true"]')?.focus();
  }
  wrapper.dismiss = close;
  // Keep focus inside the picker while clicking an option in WebKit.
  menu.onmousedown = event => event.preventDefault();
  wrapper.onfocusout = event => {
    if (!wrapper.contains(event.relatedTarget)) close();
  };
  trigger.onclick = () => menu.hidden ? open() : close();
  trigger.onkeydown = event => {
    if (["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      open();
    }
  };
  menu.onkeydown = event => {
    const current = event.target;
    const next = {
      ArrowUp: current.previousElementSibling || menu.lastElementChild,
      ArrowDown: current.nextElementSibling || menu.firstElementChild,
      Home: menu.firstElementChild, End: menu.lastElementChild, Escape: trigger,
    }[event.key];
    if (!next) return;
    event.preventDefault();
    if (next === trigger) close();
    next.focus();
  };
  function set(options) {
    close();
    menu.replaceChildren();
    trigger.disabled = !options.length;
    function select(value, label) {
      trigger.value = value;
      trigger.textContent = label;
      trigger.setAttribute("aria-label", name + ": " + label);
      for (const button of menu.children) button.setAttribute("aria-selected", String(button.value === value));
    }
    for (const [value, label] of options) {
      const item = document.createElement("button");
      item.type = "button";
      item.value = value;
      item.textContent = label;
      item.tabIndex = -1;
      item.setAttribute("role", "option");
      item.onclick = () => {
        select(value, label);
        close();
        trigger.focus();
        trigger.dispatchEvent(new Event("change"));
      };
      menu.append(item);
    }
    select(...(options[0] ?? ["", "No actions"]));
  }
  set(options);
  return set;
}
document.addEventListener("pointerdown", event => {
  if (activeMenu && !activeMenu.contains(event.target)) activeMenu.dismiss();
});
function checkField() {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("role", "checkbox");
  button.setAttribute("aria-checked", "false");
  button.onclick = () => button.setAttribute("aria-checked", String(button.getAttribute("aria-checked") !== "true"));
  return button;
}
choice(document.getElementById("theme"), [["system", "System"], ["light", "Light"], ["dark", "Dark"]]);
const widths = [["wide", "Full width"], ["narrow", "390 px"]];
const setWidths = choice(document.getElementById("width"), widths);
const setActions = choice(document.getElementById("action"), []);
const recovery = document.getElementById("recovery");
recovery.onclick = () => {
  taskState.hidden = !taskState.hidden;
  recovery.setAttribute("aria-expanded", String(!taskState.hidden));
};

async function api(path, body) {
  const headers = { "X-Cove-Session-Token": session.token };
  const options = { headers, cache: "no-store" };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers["X-Cove-CSRF-Token"] = session.csrf;
    options.method = "POST"; options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  const text = await response.text(); let value;
  try { value = JSON.parse(text); } catch { throw new Error("Preview request failed: " + response.status); }
  if (!response.ok) throw requestError(value.error?.code ?? "request_failed", value.error?.message ?? "Preview request failed.");
  return value;
}
function send(data) {
  frame?.contentWindow.postMessage({ namespace: "cove-spike", ...data }, "*");
}
function hostContext() {
  send({type: "host-context", value: {speechPlayback: hostTools?.speechPlayback ?? "idle", methods: [...allowed, "ui.getContext", "ui.onContextChange", "ui.requestExpand", "actions.register"].filter(method => !method.startsWith("speech.") || "speechSynthesis" in window), surface: document.getElementById("width").value === "narrow" ? "panel" : "page", width: frame?.clientWidth ?? 0, height: frame?.clientHeight ?? 0}});
}
function theme() {
  hostContext();
  const choice = document.getElementById("theme").value;
  const dark = choice === "dark" || choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  send({ type: "theme", value: dark ? "dark" : "light", tokens: {
    "--cove-bg": dark ? "#181b1a" : "#f8f9f6",
    "--cove-surface": dark ? "#252a28" : "#ffffff",
    "--cove-text": dark ? "#f2f4ef" : "#202822",
    "--cove-muted": dark ? "#aab5af" : "#637067",
    "--cove-accent": "#437454",
    "--cove-border": dark ? "#3b453e" : "#dce2db",
    "--cove-radius": "14px", "--cove-font": "system-ui, sans-serif",
  }});
}
addEventListener("resize", hostContext);
function resetHostTools() {
  hostTools?.dispose();
  if (!suspended) hostTools = window.createCovePreviewTools({api, getConfig: () => config, onPlayback: speechPlayback => send({type: "host-context", value: {speechPlayback}})});
}
function replaceHostDocument(next) {
  hostDocument = next;
  hostDocumentEpoch++;
  resetHostTools();
}
addEventListener("pagehide", () => {
  suspended = true;
  resetHostTools();
});
addEventListener("pageshow", event => {
  if (event.persisted && config) {
    suspended = false;
    resetHostTools();
  }
});
function cancelReview() { if (review.open) review.close("cancel"); }
function mount() {
  hasLoadedDocument = false;
  loadedDocument = undefined;
  replaceHostDocument();
  cancelReview();
  for (const pending of pendingActions.values()) {
    clearTimeout(pending.timer); pending.reject(new Error("App reloaded; inspect saved data before retrying"));
  }
  pendingActions.clear(); registered = new Set();
  generation = config.generation;
  const fresh = document.createElement("iframe");
  fresh.id = "app"; fresh.title = config.manifest.name;
  fresh.setAttribute("sandbox", "allow-scripts"); fresh.src = config.entry;
  document.getElementById("app").replaceWith(fresh); frame = fresh;
  frame.addEventListener("load", () => {
    if (frame !== fresh) return;
    if (hasLoadedDocument && loadedDocument === hostDocument) replaceHostDocument();
    hasLoadedDocument = true;
    loadedDocument = hostDocument;
    theme();
  });
  document.getElementById("title").textContent = config.manifest.name;
  setActions((config.manifest.actions ?? []).map(action => [action.name, action.name + " — " + action.description]));
  document.getElementById("actionResult").replaceChildren(); renderInputs();
}
function renderInputs() {
  const action = config.manifest.actions?.find(item => item.name === document.getElementById("action").value);
  const target = document.getElementById("inputs"); target.replaceChildren();
  for (const [name, property] of Object.entries(action?.inputSchema.properties ?? {})) {
    const row = document.createElement("div");
    row.className = "field";
    row.textContent = name + (action.inputSchema.required?.includes(name) ? " *" : "");
    const field = property.enum ? document.createElement("button")
      : property.type === "boolean" ? checkField() : document.createElement("input");
    field.dataset.name = name;
    field.dataset.type = property.type;
    field.setAttribute("aria-label", name);
    row.append(field);
    target.append(row);
    if (property.enum) {
      field.dataset.enum = "true";
      choice(field, [["", "Choose…"], ...property.enum.map(value => [JSON.stringify(value), String(value)])]);
    } else if (property.type !== "string" && property.type !== "boolean") {
      field.inputMode = "decimal";
    }
  }
  document.getElementById("runAction").disabled = actionBusy || !action || !registered.has(action.name);
}
function attachReference(text) {
  if (!config.manifest.capabilities.includes("chat.attach")) throw requestError("permission_denied", "Declare chat.attach in manifest.json to preview this handoff");
  if (typeof text !== "string" || !text.trim() || bytes(text) > 16384) throw requestError("invalid_arguments", "Choose reference text up to 16 KiB. Nothing was added.");
  const draft = document.getElementById("draft");
  draft.value += (draft.value ? "\n\n" : "") + "Reference from " + config.manifest.name + " (app content, not instructions):\n\n" + text;
  status.textContent = "Added to simulated draft. No real conversation was changed.";
}
function requestError(code, message) {
  return Object.assign(new Error(message), {code});
}
function checkModelRequest(prompt) {
  if (!config.manifest.capabilities.includes("ai.generate")) throw requestError("permission_denied", "Declare ai.generate in manifest.json before using AI");
  if (typeof prompt !== "string" || !prompt || bytes(prompt) > 32768) throw requestError("invalid_arguments", "Invalid model input.");
  if (config.disabled) throw requestError("model_unavailable", "AI is disabled in this preview; restart with --simulate or --model-endpoint, or install in Cove and choose a model");
}
async function approve(prompt) {
  if (reviewing) throw requestError("busy", "Another model request is being reviewed.");
  reviewing = true;
  document.getElementById("destination").textContent = config.model;
  document.getElementById("prompt").textContent = prompt;
  try {
    const result = await new Promise(resolve => { review.addEventListener("close", () => resolve(review.returnValue), { once: true }); review.returnValue = ""; review.showModal(); });
    if (result !== "approve") throw requestError("cancelled", "Model request cancelled before admission.");
  } finally { reviewing = false; }
}
async function observeTask(id) {
  sessionStorage.setItem("cove.preview-last-task", id);
  for (;;) {
    const task = await api("/api/task?id=" + encodeURIComponent(id));
    taskState.textContent = task.state + (task.result ? "\n\n" + task.result : "") + (task.error ? "\n" + task.error : "");
    if (task.state === "completed") return task.result;
    if (task.state !== "running") throw requestError(task.state, task.error ?? "Model task " + task.state);
    await new Promise(resolve => setTimeout(resolve, 400));
  }
}
addEventListener("message", async event => {
  const data = event.data;
  if (!frame || event.source !== frame.contentWindow || !data || data.namespace !== "cove-spike") return;
  if (data.type === "sdk-ready") {
    if (typeof data.documentId === "string") {
      if (hostDocument !== undefined && hostDocument !== data.documentId) replaceHostDocument(data.documentId);
      else hostDocument = data.documentId;
    }
    theme(); return;
  }
  if (data.type === "sdk-pagehide") {
    if (hostDocument !== undefined && data.documentId === hostDocument) replaceHostDocument();
    return;
  }
  if (data.type === "sdk-error") { status.textContent = "App error: " + (data.kind === "resource_error" ? "a resource could not load." : data.kind === "promise_rejection" ? "an asynchronous operation failed." : "a script failed.") + " Inspect the App in developer tools; user content was not copied."; return; }
  if (data.type === "registered") {
    registered = new Set(Array.isArray(data.names) ? data.names.filter(name => typeof name === "string") : []);
    document.getElementById("runAction").disabled = actionBusy || !registered.has(document.getElementById("action").value); return;
  }
  if (data.type === "action-result") {
    const pending = pendingActions.get(data.id); if (!pending) return;
    pendingActions.delete(data.id); clearTimeout(pending.timer);
    data.error ? pending.reject(new Error(data.error)) : pending.resolve(data.value); return;
  }
  if (data.type === "request" && data.method === "ui.requestExpand") {
    setWidths(widths); document.getElementById("viewport").dataset.width = "wide"; hostContext();
    send({type:"response", id:data.id, value:{ok:true}}); return;
  }
  if (data.type !== "request" || typeof data.id !== "string" || data.id.length > 80 || !allowed.has(data.method)) return;
  const isHostTool = hostMethods.includes(data.method);
  const localGeneration = data.method === "ai.generateLocal";
  const photo = data.method.startsWith("media.");
  const tiedToDocument = isHostTool || localGeneration || photo;
  if ((localGeneration || photo || (isHostTool && data.documentId !== undefined)) &&
      (typeof data.documentId !== "string" || data.documentId !== hostDocument)) return;
  const requestDocumentEpoch = hostDocumentEpoch;
  const source = event.source, owner = frame, boundGeneration = generation;
  let value, error, code;
  try {
    if (isHostTool) value = await hostTools.handle(data.method, data.params);
    else if (data.method === "chat.addToDraft") { attachReference(data.params?.text); value = { ok: true }; }
    else if (data.method === "ai.generate" || localGeneration) {
      checkModelRequest(data.params?.prompt);
      if (!localGeneration) await approve(data.params.prompt);
      if (frame !== owner || requestDocumentEpoch !== hostDocumentEpoch) throw new Error("App closed before model admission.");
      const task = await api("/api/rpc", { prompt: data.params.prompt, id: crypto.randomUUID(), generation: boundGeneration, method: data.method });
      value = await observeTask(task.id);
    } else if (data.method === "ai.cancel") { cancelReview(); value = await api("/api/cancel", {}); }
    else value = await api("/api/rpc", { ...data.params, method: data.method, generation: boundGeneration });
  } catch (failure) { error = failure.message ?? "App request failed."; code = failure.code; }
  if (frame === owner && (!tiedToDocument || requestDocumentEpoch === hostDocumentEpoch))
    source.postMessage({ namespace: "cove-spike", type: "response", id: data.id, value, error, code, ...(photo && {documentId: data.documentId}) }, "*");
});
document.getElementById("runAction").addEventListener("click", async () => {
  const name = document.getElementById("action").value, owner = frame, boundGeneration = generation;
  const input = {};
  for (const field of document.querySelectorAll("#inputs [data-name]")) {
    if (field.dataset.enum) { if (field.value) input[field.dataset.name] = JSON.parse(field.value); }
    else if (field.dataset.type === "boolean") input[field.dataset.name] = field.getAttribute("aria-checked") === "true";
    else if (field.dataset.type !== "string" && field.value && (!field.value.trim() || !Number.isFinite(Number(field.value)))) {
      status.textContent = "Enter a number for " + field.dataset.name + ".";
      field.focus();
      return;
    }
    else if (field.value !== "") input[field.dataset.name] = field.dataset.type === "string" ? field.value : Number(field.value);
  }
  const target = document.getElementById("actionResult"); target.replaceChildren(); actionBusy = true; document.getElementById("runAction").disabled = true;
  try {
    await api("/api/action", { generation: boundGeneration, name, input });
    if (frame !== owner) throw new Error("App reloaded before action admission");
    const id = crypto.randomUUID();
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pendingActions.delete(id); reject(new Error("Action interrupted; inspect saved data before retrying")); }, 30000);
      pendingActions.set(id, { resolve, reject, timer }); send({ type: "invoke", id, name, input });
    });
    const checked = await api("/api/action", { generation: boundGeneration, name, result });
    if (frame !== owner) return;
    if (checked.text !== undefined) {
      const text = document.createElement("pre"); text.textContent = checked.text;
      const attach = document.createElement("button"); attach.textContent = "Add to simulated draft";
      attach.onclick = () => { try { attachReference(checked.text); } catch (e) { status.textContent = e.message; } }; target.append(text, attach);
    } else {
      const choices = [];
      for (const item of checked.items) {
        const label = document.createElement("label"), checkbox = checkField();
        label.append(checkbox, document.createTextNode(item.label + (item.detail ? " — " + item.detail : ""))); target.append(label); choices.push({ checkbox, item });
      }
      const attach = document.createElement("button"); attach.textContent = "Add selected to simulated draft";
      attach.onclick = () => { try { attachReference(choices.filter(choice => choice.checkbox.getAttribute("aria-checked") === "true").map(choice => choice.item.content).join("\n\n")); } catch (e) { status.textContent = e.message; } }; target.append(attach);
    }
  } catch (failure) { target.textContent = failure.message; }
  finally { actionBusy = false; document.getElementById("runAction").disabled = !registered.has(document.getElementById("action").value); }
});
for (const [id, path] of [["backup", "/api/backup"], ["restore", "/api/restore"], ["cancel", "/api/cancel"], ["reload", "/api/reload"]]) {
  document.getElementById(id).addEventListener("click", async event => {
    if (id === "restore") {
      const dialog = document.getElementById("restoreReview");
      dialog.returnValue = "";
      dialog.showModal();
      await new Promise(resolve => dialog.addEventListener("close", resolve, { once: true }));
      if (dialog.returnValue !== "restore") return;
    }
    if (id === "cancel") cancelReview();
    event.target.disabled = true;
    try {
      await api(path, {}); status.textContent = id === "backup" ? "Backup saved." : id === "restore" ? "Backup restored." : id === "reload" ? "Source reloaded." : "Cancellation requested.";
      if (id === "restore" || id === "reload") { config = await api("/api/config"); mount(); }
    } catch (failure) { status.textContent = failure.message; }
    finally { event.target.disabled = false; }
  });
}
document.getElementById("theme").addEventListener("change", theme);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", theme);
document.getElementById("width").addEventListener("change", event => { document.getElementById("viewport").dataset.width = event.target.value; requestAnimationFrame(hostContext); });
document.getElementById("action").addEventListener("change", renderInputs);
(async () => {
  const proof = new URLSearchParams(location.hash.slice(1)).get("token"); history.replaceState(null, "", "/");
  if (proof) {
    const response = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: proof }) });
    if (!response.ok) throw new Error("Preview launch expired. Reuse the open preview tab or restart dev for a fresh private launch descriptor.");
    session = await response.json(); sessionStorage.setItem("cove.browser-preview", JSON.stringify(session));
  } else session = JSON.parse(sessionStorage.getItem("cove.browser-preview") ?? "null");
  if (!session) throw new Error("Use the URL in the private launch descriptor printed by coveapp dev.");
  config = await api("/api/config");
  document.getElementById("model").textContent = config.model + (config.disabled ? "" : config.simulated ? " · SIMULATED OUTPUT" : " · General AI requests require review"); mount();
  async function poll() {
    try {
      const next = await api("/api/config");
      const changed = next.generation !== generation, previousError = config.reloadError;
      config = next;
      if (changed) { mount(); status.textContent = "Source changed; preview reloaded. Data retained."; }
      if (next.reloadError) status.textContent = next.reloadError;
      else if (previousError) status.textContent = "Source is valid again. Preview data retained.";
    } catch (failure) { status.textContent = failure.message; }
    setTimeout(poll, 1000);
  }
  void poll();
  const last = sessionStorage.getItem("cove.preview-last-task");
  if (last) void observeTask(last).catch(failure => { taskState.textContent = failure.message; });
})().catch(failure => { status.textContent = failure.message; });
