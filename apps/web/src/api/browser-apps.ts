import type { AppReference, AttachmentInput, LocalProcessingResult } from "@cove/api-contract";
import type { BrowserFileTool } from "@/lib/local-file-tools";
import { browserAppRequest } from "./browser-app-rpc";
import { request, fetchLocalService, LocalServiceError } from "./client";
export interface Property {
  type: "string" | "number" | "integer" | "boolean";
  description?: string;
  enum?: unknown[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
}
export interface Action {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, Property>;
    required?: string[];
  };
}
export interface Manifest {
  format: string;
  publisher: string;
  app: string;
  name: string;
  description?: string;
  icon?: string;
  version: string;
  entry: string;
  capabilities: string[];
  actions?: Action[];
  assistant?: {
    guide: string;
    contextAction?: string;
    fields?: { name: string; description: string }[];
  };
  views?: { inline?: string; panel?: string; page?: string };
}
export interface BrowserApp {
  assistantGuide?: string;
  publisherKey?: string;
  id: string;
  name: string;
  releaseId: string;
  previousReleaseId?: string;
  generation: number;
  revision: number;
  enabled: boolean;
  grants: string[];
  cloudEnabled: boolean;
  providerId?: string;
  modelId?: string;
  manifest: Manifest;
}
export interface ImportPreview {
  publisherKey?: string;
  id: string;
  manifest: Manifest;
  matches: BrowserApp[];
}
export interface ActionResult {
  text?: string;
  items?: { label: string; detail?: string; content: string }[];
}
const base = "/api/browser-apps";
export const browserApps = {
  list: () => request<{ enabled: boolean; apps: BrowserApp[] }>(base),
  async openTab(app: BrowserApp) {
    // Open synchronously for popup blockers; the new tab receives its own
    // one-time Launcher handoff, never a copy of this tab's session token.
    const tab = window.open("about:blank", "_blank");
    if (!tab)
      throw new Error("Allow popups from Cove to open an app in a new tab.");
    tab.opener = null;
    try {
      const result = await request<{ url: string }>(
        base + "/instances/" + encodeURIComponent(app.id) + "/open",
        { method: "POST" },
      );
      const url = new URL(result.url, window.location.origin);
      if (url.origin !== window.location.origin || url.pathname !== "/launch")
        throw new Error("Invalid app launch address");
      tab.location.replace(url.href);
    } catch (error) {
      tab.close();
      throw error;
    }
  },
  async preview(files: FileList | File[], folder: boolean) {
    const body = new FormData();
    for (const file of files) {
      if (folder) {
        const path = file.webkitRelativePath.split("/").slice(1).join("/");
        if (path.split("/").some((part) => part === ".DS_Store" || part === "__MACOSX" || part.startsWith("._"))) continue;
        body.append("file:" + path, file, file.name);
      } else body.append("archive", file);
    }
    return request<ImportPreview>(base + "/import", { method: "POST", body });
  },
  install: (preview: string, target: string, name: string, grants: string[]) =>
    request<BrowserApp>(base + "/install", {
      method: "POST",
      body: JSON.stringify({ preview, target, name, grants }),
    }),
  configure: (app: BrowserApp) =>
    request<BrowserApp>(base + "/instances/" + app.id, {
      method: "POST",
      body: JSON.stringify({
        revision: app.revision,
        name: app.name,
        enabled: app.enabled,
        grants: app.grants,
        cloud: app.cloudEnabled,
        provider: app.providerId ?? "",
        model: app.modelId ?? "",
      }),
    }),
  recover: (app: BrowserApp) =>
    request(base + "/instances/" + app.id, {
      method: "POST",
      body: JSON.stringify({ operation: "recover" }),
    }),
  remove: (app: BrowserApp) =>
    request(base + "/instances/" + app.id, { method: "DELETE" }),
  rpc: <T>(
    app: BrowserApp,
    method: string,
    params: Record<string, unknown> = {},
  ) =>
    request<T>(base + "/instances/" + app.id + "/rpc", {
      method: "POST",
      body: JSON.stringify({ ...browserAppRequest(app.generation, method, params), ...((method.startsWith("images.") || method === "speech.read" || method === "speech.transcribe") && {revision: app.revision}) }),
    }),
  async readJapanese(app: BrowserApp, text: string, rate: number, signal: AbortSignal) {
    const response = await fetchLocalService(base + "/instances/" + encodeURIComponent(app.id) + "/speech", {
      method: "POST", signal, headers: {"Content-Type": "application/json"},
      body: JSON.stringify({generation: app.generation, revision: app.revision, text, rate}),
    });
    if (!response.ok) {
      const error = new LocalServiceError(await response.json());
      if (error.envelope.error.code === "speech_model_required")
        throw new Error("Install Supertonic 3 in Settings > On this Mac > Discover, then retry.");
      throw error;
    }
    return {bytes: await response.arrayBuffer(), volume: Number(response.headers.get("X-Cove-Speech-Volume") ?? 0.9)};
  },
  recognizeImage: (app: BrowserApp, model: string, prompt: string, png: string, signal: AbortSignal) =>
    request<{text: string}>(base + "/instances/" + app.id + "/images/recognize", {
      method: "POST", signal, body: JSON.stringify({generation: app.generation, revision: app.revision, model, prompt, png_base64: png}),
    }),
  generateImage: (app: BrowserApp, model: string, prompt: string, signal: AbortSignal) =>
    request<{png_base64: string}>(base + "/instances/" + app.id + "/images/generate", {
      method: "POST", signal, body: JSON.stringify({generation: app.generation, revision: app.revision, model, prompt}),
    }),
  processLocalFile: (app: BrowserApp, method: BrowserFileTool, file: AttachmentInput, language: string, signal: AbortSignal, model: string) =>
    request<LocalProcessingResult>(base + "/instances/" + encodeURIComponent(app.id) + "/local-processing/" + encodeURIComponent(method), {
      method: "POST", signal, body: JSON.stringify({ ...file, language, model, generation: app.generation, revision: app.revision }),
    }),
  action: (
    app: BrowserApp,
    name: string,
    values: { input: Record<string, unknown> } | { result: unknown },
  ) =>
    request<ActionResult>(
      base + "/instances/" + app.id + "/actions/" + encodeURIComponent(name),
      {
        method: "POST",
        body: JSON.stringify({ generation: app.generation, ...values }),
      },
    ),
  context: (app: BrowserApp, result: ActionResult) =>
    request<AppReference>(base + "/instances/" + app.id + "/context", {
      method: "POST",
      body: JSON.stringify({ generation: app.generation, result }),
    }),
  task: <T>(app: BrowserApp, id: string) =>
    request<T>(
      base + "/instances/" + app.id + "/tasks/" + encodeURIComponent(id),
    ),
  async download(app: BrowserApp, kind: "package" | "database") {
    const response = await fetchLocalService(
      base + "/instances/" + app.id + "?export=" + kind,
    );
    if (!response.ok) throw new Error("Export failed");
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download =
      app.manifest.app + (kind === "package" ? ".coveapp" : ".sqlite");
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
