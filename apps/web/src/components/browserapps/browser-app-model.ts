import { browserApps, resolveModelRole, type BrowserApp } from "@/api/browser-apps";
import { getSettings } from "@/api/settings";
import { request } from "@/api/client";
import { startVerifiedAppTask } from "@/lib/inference/mini-app-task";

type Task = {
  state: string;
  browser?: boolean;
  result?: string;
  error?: string;
};

export type ModelApproval = (prompt: {
  title: string;
  description: string;
  confirmLabel: string;
}) => Promise<boolean>;

type ModelRequest = {
  app: BrowserApp;
  method: "ai.generate" | "ai.generateLocal";
  localOnly?: boolean;
  params: Record<string, unknown>;
  isCurrent: () => boolean;
  ask: ModelApproval;
  reportError: (message: string) => void;
  signal: AbortSignal;
};

export async function generateForApp({
  app, method, localOnly, params, isCurrent, ask, reportError, signal,
}: ModelRequest) {
  if (!app.manifest.capabilities.includes("ai.generate"))
    throw appRequestError("permission_denied", "This app must declare ai.generate in its manifest");
  if (!app.grants.includes("ai.generate"))
    throw appRequestError("permission_denied", "Allow ai.generate in App settings");
  const { prompt } = params;
  if (typeof prompt !== "string" || !prompt || prompt.length > 32768 || new TextEncoder().encode(prompt).length > 32768)
    throw appRequestError("invalid_arguments", "Invalid model input.");

  // Keep the requested role when Chat restricts an ordinary call to this Mac.
  const role = method === "ai.generate" ? resolveModelRole(app, params.role) : undefined;
  const local = localOnly || method === "ai.generateLocal";
  const selection = role?.providerId ? role : app;
  const target = selection.providerId || selection.modelId
    ? { provider_id: selection.providerId, model_id: selection.modelId }
    : (await getSettings()).active_model_set[0];
  if (!target?.provider_id || !target.model_id)
    throw appRequestError("model_unavailable", "Choose a model in Chat or App settings before using AI");
  if (local && target.provider_id !== "cove-local")
    throw appRequestError("model_unavailable", "Choose a managed on-device model in Chat or App settings");

  let approved = false;
  let destination = "";
  if (target.provider_id !== "cove-local") {
    const profile = await request<{ endpoint: string; name: string }>(
      "/api/models/" + encodeURIComponent(target.provider_id),
    );
    destination = profile.endpoint;
    if (!app.cloudEnabled) throw appRequestError("permission_denied", "Enable external AI in app settings first");
    if (!isCurrent()) throw new Error("App changed before prompt review");
    approved = await ask({
      title: "Send prompt to " + profile.name + "?",
      confirmLabel: "Send prompt",
      description: `${app.name}${role ? " (" + role.id + ")" : ""} will send this prompt to ${target.model_id} at ${destination}.\n\n${prompt}`,
    });
    if (!isCurrent()) throw new Error("App changed before prompt approval");
    if (!approved) throw appRequestError("cancelled", "Model request declined");
  }
  if (!isCurrent()) throw new Error("App changed before model execution");
  const id = crypto.randomUUID();
  const task = await browserApps.rpc<Task>(app, local ? "ai.generateLocal" : method, {
    prompt, id, expectedTarget: target,
    ...(!local && { approved, destination }), ...(role && { role: role.id }),
  });
  if (task.browser) {
    void startVerifiedAppTask("browser:" + app.id, id).catch(error => {
      if (!signal.aborted) reportError(error instanceof Error ? error.message : "Browser inference failed");
    });
  }
  return observeTask(app, id, task, signal);
}

// A document owns observation only. Chat retains the admitted task and its settlement.
async function observeTask(app: BrowserApp, id: string, task: Task, signal: AbortSignal) {
  const start = Date.now();
  while (task.state === "running") {
    signal.throwIfAborted();
    if (Date.now() - start > 175_000)
      throw appRequestError("timeout", "Model result is still pending in Cove; do not repeat the request blindly");
    await new Promise(resolve => setTimeout(resolve, 700));
    signal.throwIfAborted();
    try {
      task = await browserApps.task<Task>(app, id);
    } catch {
      // A transient read failure must never cause another admission.
      continue;
    }
  }
  if (task.state !== "completed") throw appRequestError(task.state, task.error ?? "Model task did not complete");
  return task.result ?? "";
}

export function appRequestError(code: string, message: string) {
  return Object.assign(new Error(message), { code });
}
