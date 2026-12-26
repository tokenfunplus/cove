import type { AppReference, AttachmentInput, LocalProcessingResult, SpeechModel } from "@cove/api-contract";
import type { BrowserFileTool } from "@/lib/local-file-tools";
import { browserAppRequest } from "./browser-app-rpc";
import { announceMiniAppInventoryChange } from "@/lib/mini-app-inventory";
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
  accepts?: { type: string }[];
  views?: { chat?: "view" | "summary"; suggestFor?: string[]; accepts?: string[]; inline?: string; panel?: string; page?: string };
}
export interface BrowserModelRole {
  id: string;
  providerId?: string;
  modelId?: string;
  speechModelId?: string;
  voiceId?: string;
}
export type BrowserSpeechVoice = {model: string; voice: string};
export type BrowserSpeechRole = BrowserSpeechVoice & {id: string; languages: string[]};

export function describeSpeechRoles(roles: BrowserModelRole[], models: SpeechModel[]): BrowserSpeechRole[] {
  return roles.flatMap(role => {
    const model = models.find(item => item.id === role.speechModelId);
    if (!model) return [];
    const voice = model.voices.find(item => item.id === role.voiceId);
    const dedicatedVoice = voice && model.voices.some(item => item.language !== voice.language);
    return [{
      id: role.id,
      model: model.name,
      voice: voice?.name ?? "",
      languages: dedicatedVoice ? [voice.language] : model.languages,
    }];
  });
}

export interface BrowserApp {
  modelRoles?: BrowserModelRole[];
  assistantGuide?: string;
  publisherKey?: string;
  id: string;
  name: string;
  releaseId: string;
  previousReleaseId?: string;
  generation: number;
  revision: number;
  enabled: boolean;
  chromeSetupAvailable?: boolean;
  grants: string[];
  cloudEnabled: boolean;
  speechAutoplay?: boolean;
  pixelModelId?: string;
  pixelModelRevision?: number;
  providerId?: string;
  modelId?: string;
  manifest: Manifest;
}
export function resolveModelRole(app: BrowserApp, id: unknown): BrowserModelRole | undefined {
  if (id === undefined) return undefined;
  const role = app.modelRoles?.find(item => item.id === id);
  if (!role) throw new Error("Unknown model role. Review the roles in App settings.");
  return role;
}
export interface ImportPreview {
  examples?: { title: string; text: string }[];
  publisherKey?: string;
  id: string;
  manifest: Manifest;
  matches: BrowserApp[];
}
export type ActionResult = AppReference["result"];
export interface LibraryStatus {
  note?: string;
  generation?: number;
  running: boolean;
  approval: boolean;
  failed: boolean;
  pendingUpgrade: boolean;
  background: number;
  waiting: number;
}
export interface AppUpdate {
  from: string;
  version: string;
  features: string[];
  added: string[];
  removed: string[];
}
const base = "/api/browser-apps";
type AppMatch = { panel: number; distance: number };

async function suggestPanels(instruction: string, panels: string[][], signal?: AbortSignal) {
  const matches: AppMatch[] = [];
  for (let offset = 0; offset < panels.length; offset += 24) {
    const batch = panels.slice(offset, offset + 24);
    const found = await request<AppMatch[]>("/api/chat/app-suggestions", {
      method: "POST",
      body: JSON.stringify({ instruction, panels: batch }),
      signal,
    });
    for (const match of found) {
      if (batch[match.panel]) matches.push({ panel: offset + match.panel, distance: match.distance });
    }
  }
  matches.sort((a, b) => a.distance - b.distance);
  const best = matches[0];
  if (!best) return [];
  // Compare across every inventory batch. Preserve equivalent strong outputs.
  const peers = matches.filter(match => match.distance <= best.distance + 0.025);
  if (peers.length > 2 || (peers.length > 1 && best.distance > 0.085)) return [];
  return peers.map(match => match.panel);
}

export const browserApps = {
  suggestPanels,
  list: () => request<{ enabled: boolean; apps: BrowserApp[] }>(base),
  note: (app: BrowserApp, text: string) =>
    request(base + "/instances/" + app.id + "/library-note", {
      method: "POST", body: JSON.stringify({ generation: app.generation, revision: app.revision, text }),
    }),
  status: () => request<Record<string, LibraryStatus>>(base + "/status"),
  updates: () => request<Record<string, AppUpdate>>(base + "/updates", { method: "POST" }),
  storage: (id: string) => request<{ database: number; photos?: number; backups: number; package: number }>(
    base + "/instances/" + id + "/storage",
  ),
  activity: (id: string, generation: number, frame: string, state: "ready" | "approval" | "failed" | "closed") =>
    request(base + "/instances/" + id + "/activity", {
      method: "POST", keepalive: state === "closed", body: JSON.stringify({ generation, frame, state }),
    }),
  async restore(app: BrowserApp, file: File) {
    const version = new URLSearchParams({ generation: String(app.generation), releaseId: app.releaseId });
    await request(base + "/instances/" + app.id + "/database?" + version, { method: "POST", body: file });
    announceMiniAppInventoryChange();
  },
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
  importReview: (id: string, signal: AbortSignal) =>
    request<ImportPreview>(base + "/import/" + encodeURIComponent(id), { signal }),
  discardReview: (id: string) =>
    request<void>(base + "/import/" + encodeURIComponent(id), { method: "DELETE", keepalive: true }),
  async install(preview: string, target: string, name: string, grants: string[], cloud: boolean) {
    const app = await request<BrowserApp>(base + "/install", {
      method: "POST",
      body: JSON.stringify({ preview, target, name, grants, cloud }),
    });
    announceMiniAppInventoryChange();
    return app;
  },
  async configure(app: BrowserApp) {
    const result = await request<BrowserApp>(base + "/instances/" + app.id, {
      method: "POST",
      body: JSON.stringify({
        revision: app.revision,
        name: app.name,
        enabled: app.enabled,
        grants: app.grants,
        cloud: app.cloudEnabled,
        provider: app.providerId ?? "",
        model: app.modelId ?? "",
        modelRoles: app.modelRoles,
      }),
    });
    announceMiniAppInventoryChange();
    return result;
  },
  async recover(app: BrowserApp) {
    const result = await request(base + "/instances/" + app.id, {
      method: "POST",
      body: JSON.stringify({ operation: "recover", generation: app.generation, releaseId: app.releaseId }),
    });
    announceMiniAppInventoryChange();
    return result;
  },
  async remove(app: BrowserApp) {
    const result = await request(base + "/instances/" + app.id, { method: "DELETE" });
    announceMiniAppInventoryChange();
    return result;
  },
  rpc: <T>(
    app: BrowserApp,
    method: string,
    params: Record<string, unknown> = {},
    signal?: AbortSignal,
  ) =>
    request<T>(base + "/instances/" + app.id + "/rpc", {
      method: "POST", signal,
      body: JSON.stringify(browserAppRequest(app.generation, method, params, app.revision)),
    }),
  async setSpeechAutoplay(app: BrowserApp, enabled: boolean) {
    const result = await request<{enabled: boolean}>(base + "/instances/" + encodeURIComponent(app.id) + "/speech/autoplay", {
      method: "POST",
      body: JSON.stringify({generation: app.generation, revision: app.revision, enabled}),
    });
    announceMiniAppInventoryChange();
    return result;
  },
  async readSpeech(app: BrowserApp, text: string, rate: number, signal: AbortSignal, role?: string, autoplay?: boolean,
    language?: "en" | "zh" | "ja", calm?: boolean, cameraModelId?: string) {
    const response = await fetchLocalService(base + "/instances/" + encodeURIComponent(app.id) + "/speech", {
      method: "POST", signal, headers: {"Content-Type": "application/json"},
      body: JSON.stringify({generation: app.generation, revision: app.revision, text, rate, role, autoplay, language, calm, cameraModelId}),
    });
    if (!response.ok) {
      const error = new LocalServiceError(await response.json());
      if (error.envelope.error.code === "speech_model_required")
        throw new Error(role || language ? "Install a compatible speech model in Cove Discover and check the voice settings." : "Install Supertonic 3 in Settings > On this Mac > Discover, then retry.");
      throw error;
    }
    const label = response.headers.get("X-Cove-Speech-Model");
    const voice = response.headers.get("X-Cove-Speech-Voice");
    const speechVoice = label ? {model: decodeURIComponent(label), voice: decodeURIComponent(voice ?? "")} : undefined;
    return {bytes: await response.arrayBuffer(),
      speechVoice,
      volume: Number(response.headers.get("X-Cove-Speech-Volume") ?? 0.9),
      playbackRate: Number(response.headers.get("X-Cove-Speech-Rate") ?? 1),
    };
  },
  readWebpage: (app: BrowserApp, url: string, signal: AbortSignal) =>
    request<{url: string; title: string; text: string}>(base + "/instances/" + app.id + "/web/read", {
      method: "POST", signal, body: JSON.stringify({generation: app.generation, revision: app.revision, url}),
    }),
  recognizeImage: (app: BrowserApp, model: string, prompt: string, png: string, signal: AbortSignal) =>
    request<{text: string}>(base + "/instances/" + app.id + "/images/recognize", {
      method: "POST", signal, body: JSON.stringify({generation: app.generation, revision: app.revision, model, prompt, png_base64: png}),
    }),
  generateImage: (app: BrowserApp, model: string, prompt: string, signal: AbortSignal) =>
    request<{png_base64: string}>(base + "/instances/" + app.id + "/images/generate", {
      method: "POST", signal, body: JSON.stringify({generation: app.generation, revision: app.revision, model, prompt}),
    }),
  generatePixel: (app: BrowserApp, prompt: string, signal: AbortSignal, model: string, approvalRevision: number) =>
    request<{png_base64: string; size: number}>(base + "/instances/" + app.id + "/images/generate-pixel", {
      method: "POST", signal, body: JSON.stringify({generation: app.generation, revision: app.revision, prompt, model, approvalRevision}),
    }),
  async setPixelModel(app: BrowserApp, model: string, approvalRevision: number, signal?: AbortSignal) {
    const result = await request<{model: string; approvalRevision: number}>(base + "/instances/" + app.id + "/images/pixel-model", {
      method: "POST", signal, body: JSON.stringify({generation: app.generation, revision: app.revision, model, approvalRevision}),
    });
    announceMiniAppInventoryChange();
    return result;
  },
  processLocalFile: (app: BrowserApp, method: BrowserFileTool | "speech.record", file: AttachmentInput, language: string, signal: AbortSignal, model: string) =>
    request<LocalProcessingResult>(base + "/instances/" + encodeURIComponent(app.id) + "/local-processing/" + encodeURIComponent(method), {
      method: "POST", signal, body: JSON.stringify({ ...file, language, model, generation: app.generation, revision: app.revision }),
    }),
  action: (
    app: BrowserApp,
    name: string,
    values: { input: Record<string, unknown>; chatRevision?: number } | { result: unknown },
    signal?: AbortSignal,
  ) =>
    request<ActionResult & { dispatchId?: string; windowMs?: number }>(
      base + "/instances/" + app.id + "/actions/" + encodeURIComponent(name),
      {
        method: "POST",
        signal,
        body: JSON.stringify({ generation: app.generation, ...values }),
      },
    ),
  finishChatDispatch: (app: BrowserApp, posted: string) =>
    request<void>(base + "/instances/" + app.id + "/actions/chat.edit", {
      method: "POST", keepalive: true, body: JSON.stringify({ posted }),
    }),
  context: (app: BrowserApp, result: ActionResult) =>
    request<AppReference>(base + "/instances/" + app.id + "/context", {
      method: "POST",
      body: JSON.stringify({ generation: app.generation, revision: app.revision, result }),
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
