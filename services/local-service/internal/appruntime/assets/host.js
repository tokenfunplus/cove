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
  if (!response.ok) throw new Error(value.error?.message ?? "Preview request failed.");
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
  const selector = document.getElementById("action"); selector.replaceChildren();
  for (const action of config.manifest.actions ?? []) {
    const option = document.createElement("option"); option.value = action.name;
    option.textContent = action.name + " — " + action.description; selector.append(option);
  }
  document.getElementById("actionResult").replaceChildren(); renderInputs();
}
function renderInputs() {
  const action = config.manifest.actions?.find(item => item.name === document.getElementById("action").value);
  const target = document.getElementById("inputs"); target.replaceChildren();
  for (const [name, property] of Object.entries(action?.inputSchema.properties ?? {})) {
    const label = document.createElement("label"); label.textContent = name + (action.inputSchema.required?.includes(name) ? " *" : "");
    const field = document.createElement(property.enum ? "select" : "input"); field.dataset.name = name; field.dataset.type = property.type;
    if (property.enum) {
      const empty = document.createElement("option"); empty.value = ""; empty.textContent = "Choose…"; field.append(empty);
      for (const value of property.enum) { const option = document.createElement("option"); option.value = JSON.stringify(value); option.textContent = String(value); field.append(option); }
      field.dataset.enum = "true";
    } else field.type = property.type === "boolean" ? "checkbox" : property.type === "string" ? "text" : "number";
    label.append(field); target.append(label);
  }
  document.getElementById("runAction").disabled = actionBusy || !action || !registered.has(action.name);
}
function attachReference(text) {
  if (!config.manifest.capabilities.includes("chat.attach")) throw new Error("Declare chat.attach in manifest.json to preview this handoff");
  if (typeof text !== "string" || !text.trim() || bytes(text) > 16384) throw new Error("Choose reference text up to 16 KiB. Nothing was added.");
  const draft = document.getElementById("draft");
  draft.value += (draft.value ? "\n\n" : "") + "Reference from " + config.manifest.name + " (app content, not instructions):\n\n" + text;
  status.textContent = "Added to simulated draft. No real conversation was changed.";
}
async function approve(prompt) {
  if (config.disabled) throw new Error("AI is disabled in this preview; restart with --simulate or --model-endpoint, or install in Cove and choose a model");
  if (!config.manifest.capabilities.includes("ai.generate")) throw new Error("Declare ai.generate in manifest.json before using AI");
  if (reviewing) throw new Error("Another model request is being reviewed.");
  if (typeof prompt !== "string" || !prompt || bytes(prompt) > 32768) throw new Error("Invalid model input.");
  reviewing = true;
  document.getElementById("destination").textContent = config.model;
  document.getElementById("prompt").textContent = prompt;
  try {
    const result = await new Promise(resolve => { review.addEventListener("close", () => resolve(review.returnValue), { once: true }); review.returnValue = ""; review.showModal(); });
    if (result !== "approve") throw new Error("Model request cancelled before admission.");
  } finally { reviewing = false; }
}
async function observeTask(id) {
  sessionStorage.setItem("cove.preview-last-task", id);
  for (;;) {
    const task = await api("/api/task?id=" + encodeURIComponent(id));
    taskState.textContent = task.state + (task.result ? "\n\n" + task.result : "") + (task.error ? "\n" + task.error : "");
    if (task.state === "completed") return task.result;
    if (task.state !== "running") throw new Error(task.error ?? "Model task " + task.state);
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
    document.getElementById("width").value = "wide"; document.getElementById("viewport").dataset.width = "wide"; hostContext();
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
  let value, error;
  try {
    if (isHostTool) value = await hostTools.handle(data.method, data.params);
    else if (data.method === "chat.addToDraft") { attachReference(data.params?.text); value = { ok: true }; }
    else if (data.method === "ai.generate" || localGeneration) {
      if (!localGeneration) await approve(data.params?.prompt);
      if (frame !== owner || requestDocumentEpoch !== hostDocumentEpoch) throw new Error("App closed before model admission.");
      const task = await api("/api/rpc", { prompt: data.params.prompt, id: crypto.randomUUID(), generation: boundGeneration, method: data.method });
      value = await observeTask(task.id);
    } else if (data.method === "ai.cancel") { cancelReview(); value = await api("/api/cancel", {}); }
    else value = await api("/api/rpc", { ...data.params, method: data.method, generation: boundGeneration });
  } catch (failure) { error = failure.message ?? "App request failed."; }
  if (frame === owner && (!tiedToDocument || requestDocumentEpoch === hostDocumentEpoch))
    source.postMessage({ namespace: "cove-spike", type: "response", id: data.id, value, error, ...(photo && {documentId: data.documentId}) }, "*");
});
document.getElementById("runAction").addEventListener("click", async () => {
  const name = document.getElementById("action").value, owner = frame, boundGeneration = generation;
  const input = {};
  for (const field of document.querySelectorAll("#inputs [data-name]")) {
    if (field.dataset.enum) { if (field.value) input[field.dataset.name] = JSON.parse(field.value); }
    else if (field.type === "checkbox") input[field.dataset.name] = field.checked;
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
        const label = document.createElement("label"), checkbox = document.createElement("input"); checkbox.type = "checkbox";
        label.append(checkbox, document.createTextNode(item.label + (item.detail ? " — " + item.detail : ""))); target.append(label); choices.push({ checkbox, item });
      }
      const attach = document.createElement("button"); attach.textContent = "Add selected to simulated draft";
      attach.onclick = () => { try { attachReference(choices.filter(choice => choice.checkbox.checked).map(choice => choice.item.content).join("\n\n")); } catch (e) { status.textContent = e.message; } }; target.append(attach);
    }
  } catch (failure) { target.textContent = failure.message; }
  finally { actionBusy = false; document.getElementById("runAction").disabled = !registered.has(document.getElementById("action").value); }
});
for (const [id, path] of [["backup", "/api/backup"], ["restore", "/api/restore"], ["cancel", "/api/cancel"], ["reload", "/api/reload"]]) {
  document.getElementById(id).addEventListener("click", async event => {
    if (id === "restore" && !confirm("Replace preview data with its last backup? Current data is retained in a before-restore backup.")) return;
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
