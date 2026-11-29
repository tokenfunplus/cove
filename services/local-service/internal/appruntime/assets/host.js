"use strict";
let session, config, frame, generation;
let reviewing = false;
const status = document.getElementById("status");
const taskState = document.getElementById("taskState");
const review = document.getElementById("review");
const allowed = new Set(["sql.query", "sql.execute", "sql.transaction", "sql.migrate", "ai.generate", "ai.cancel"]);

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

function mount() {
  generation = config.generation;
  const fresh = document.createElement("iframe");
  fresh.id = "app"; fresh.title = config.manifest.name;
  fresh.setAttribute("sandbox", "allow-scripts");
  fresh.src = config.entry;
  document.getElementById("app").replaceWith(fresh); frame = fresh;
  frame.addEventListener("load", () => frame.contentWindow.postMessage({ namespace: "cove-spike", type: "theme", value: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light" }, "*"));
}

async function approve(prompt) {
  if (reviewing) throw new Error("Another model request is being reviewed.");
  if (typeof prompt !== "string" || !prompt || new TextEncoder().encode(prompt).length > 32768) throw new Error("Invalid model input.");
  reviewing = true;
  document.getElementById("destination").textContent = config.model;
  document.getElementById("prompt").textContent = prompt;
  try {
    const result = await new Promise(resolve => { review.addEventListener("close", () => resolve(review.returnValue), { once: true }); review.returnValue = ""; review.showModal(); });
    if (result !== "approve") throw new Error("Model request cancelled before admission.");
  } finally { reviewing = false; }
}

async function observeTask(id) {
  sessionStorage.setItem("cove.spike-last-task", id);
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
 if(frame&&event.source===frame.contentWindow&&data?.namespace==="cove-spike"&&data.type==="request"&&data.method==="chat.addToDraft"){event.source.postMessage({namespace:"cove-spike",type:"response",id:data.id,error:"Install this app in Cove to add content to a Chat draft. Developer preview does not open your private chats."},"*");return;}
  if (!frame || event.source !== frame.contentWindow || !data || data.namespace !== "cove-spike" || data.type !== "request" || typeof data.id !== "string" || data.id.length > 80 || !allowed.has(data.method)) return;
  const source = event.source, owner = frame, boundGeneration = generation;
  let value, error;
  try {
    if (data.method === "ai.generate") {
      await approve(data.params?.prompt);
      if (frame !== owner) throw new Error("App closed before model admission.");
      const task = await api("/api/rpc", { prompt: data.params.prompt, id: crypto.randomUUID(), generation: boundGeneration, method: data.method });
      value = await observeTask(task.id);
    } else if (data.method === "ai.cancel") {
      value = await api("/api/cancel", {});
    } else {
      value = await api("/api/rpc", { ...data.params, method: data.method, generation: boundGeneration });
    }
  } catch (failure) { error = failure.message ?? "App request failed."; }
  if (frame === owner) source.postMessage({ namespace: "cove-spike", type: "response", id: data.id, value, error }, "*");
});

for (const [id, path] of [["backup", "/api/backup"], ["restore", "/api/restore"], ["cancel", "/api/cancel"]]) {
  document.getElementById(id).addEventListener("click", async event => {
    if (id === "restore" && !confirm("Replace this preview instance with its last backup? Current data will be kept in a before-restore backup.")) return;
    event.target.disabled = true;
    try {
      await api(path, {}); status.textContent = id === "backup" ? "Backup saved." : id === "restore" ? "Backup restored." : "Cancellation requested.";
      if (id === "restore") { config = await api("/api/config"); mount(); }
    } catch (failure) { status.textContent = failure.message; }
    finally { event.target.disabled = false; }
  });
}
document.getElementById("reload").addEventListener("click", mount);

(async () => {
  const proof = new URLSearchParams(location.hash.slice(1)).get("token");
  history.replaceState(null, "", "/");
  if (proof) {
    const response = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: proof }) });
    if (!response.ok) throw new Error("Preview launch expired. Restart the preview.");
    session = await response.json(); sessionStorage.setItem("cove.runtime-spike", JSON.stringify(session));
  } else { session = JSON.parse(sessionStorage.getItem("cove.runtime-spike") ?? "null"); }
  if (!session) throw new Error("Open the preview using its launch link.");
  config = await api("/api/config");
  document.getElementById("title").textContent = config.manifest.name;
  document.getElementById("model").textContent = config.model + (config.simulated ? " · SIMULATED OUTPUT" : " · review required per call");
  mount();
  const last = sessionStorage.getItem("cove.spike-last-task");
  if (last) void observeTask(last).catch(failure => { taskState.textContent = failure.message; });
})().catch(failure => { status.textContent = failure.message; });
