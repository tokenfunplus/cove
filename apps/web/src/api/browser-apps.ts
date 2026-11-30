import { browserAppRequest } from "./browser-app-rpc";
import { request, fetchLocalService } from "./client";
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
}
export interface BrowserApp {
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
  async preview(files: FileList | File[], folder: boolean) {
    const body = new FormData();
    for (const file of files) {
      if (folder) {
        const path = file.webkitRelativePath.split("/").slice(1).join("/");
        if (path.split("/").some((part) => part.startsWith("."))) continue;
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
      body: JSON.stringify(browserAppRequest(app.generation, method, params)),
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
