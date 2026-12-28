// Public SDK names, tool input keys and trusted HTTP fields are distinct.
// An absent service entry means this method cannot use the generic RPC endpoint.
type ServiceRule = {
  fields: readonly string[];
  revision?: "always" | "role";
};
type Feature = "deviceSpeech" | "managedSpeech" | "speech" | "recording" | "camera" | "expand" | "panel"
  | "liveReply" | "chromeSetup" | "reviewContext" | "inlineHeight" | "panelDraft";
type Method = { preview?: boolean; requires?: Feature } & (
  | { route: "context" | "action" | "draft" | "extension" | "transfer" | "navigation" | "review" | "inline" }
  | { route: "service" | "model"; service: ServiceRule }
  | { route: "tool"; params: readonly string[] } & (
      | { service: ServiceRule; grant: string | null }
      | { service?: never; grant?: never }
    )
);

const admission = { fields: [] } as const;
const review = { fields: [], revision: "always" } as const;

export const sdkMethods = {
  "health.receive": { route: "transfer" },
  "ui.getContext": { route: "context", preview: true },
  "ui.onContextChange": { route: "context", preview: true },
  "sql.dataVersion": { route: "service", service: admission, preview: true },
  "media.usage": { route: "service", service: admission, preview: true },
  "media.put": { route: "service", service: { fields: ["media"] }, preview: true },
  "media.get": { route: "service", service: { fields: ["media"] }, preview: true },
  "media.remove": { route: "service", service: { fields: ["media"] }, preview: true },
  "media.supportsExport": { route: "context" },
  "media.export": { route: "tool", params: ["name", "dataUrl"], service: review, grant: "files.save" },
  "audio.open": { route: "tool", params: [], service: review, grant: "audio.open" },
  "audio.save": { route: "tool", params: ["name", "bytes"], service: review, grant: "files.save" },
  "sql.query": { route: "service", service: { fields: ["statement"] }, preview: true },
  "sql.execute": { route: "service", service: { fields: ["statement"] }, preview: true },
  "sql.transaction": { route: "service", service: { fields: ["statements"] }, preview: true },
  "sql.migrate": { route: "service", service: { fields: ["steps"] }, preview: true },
  "ai.generate": { route: "model", preview: true, service: {
    fields: ["prompt", "id", "approved", "destination", "expectedTarget", "role"], revision: "role",
  } },
  "ai.generateLocal": { route: "model", preview: true, service: { fields: ["prompt", "id", "expectedTarget", "role"], revision: "role" } },
  "ai.cancel": { route: "service", service: admission, preview: true },
  "chat.updateReply": { route: "draft", requires: "liveReply" },
  "chat.addToDraft": { route: "draft", preview: true },
  "actions.register": { route: "action", preview: true },
  "web.readPage": { route: "tool", params: ["url"], service: review, grant: "web.readPage" },
  "camera.capture": { route: "tool", params: ["count", "intervalMs", "mirror", "cues", "voiceLanguage", "sound", "effect", "voiceEngine", "faceMasks", "beauty", "backdrop", "widePortrait", "look", "timerSeconds", "highResolution", "reference"],
    requires: "camera", service: review, grant: "camera.capture" },
  "ui.confirm": { route: "tool", params: ["title", "message"], service: admission, grant: null, preview: true },
  "ui.toast": { route: "tool", params: ["message"], service: admission, grant: null, preview: true },
  "files.open": { route: "tool", params: [], service: admission, grant: "files.open", preview: true },
  "files.save": { route: "tool", params: ["name", "text"], service: admission, grant: "files.save", preview: true },
  "speech.speak": { route: "tool", params: ["text", "language", "rate", "controls", "autoplay"],
    requires: "deviceSpeech", service: admission, grant: "speech.speak", preview: true },
  "speech.read": { route: "tool", params: ["text", "rate", "controls", "role", "autoplay", "visualize", "language", "tone", "continuation", "bitcrusher"],
    requires: "managedSpeech", service: review, grant: "speech.speak" },
  "speech.stop": { route: "tool", params: [], requires: "speech", service: admission, grant: "speech.speak", preview: true },
  "speech.setAutoplay": { route: "tool", params: ["enabled"], requires: "speech", service: review, grant: "speech.speak" },
  "speech.record": { route: "tool", params: ["language", "mode"], requires: "recording", service: review, grant: "speech.record" },
  "speech.stopRecording": { route: "tool", params: [], requires: "recording" },
  "speech.endCall": { route: "tool", params: [], requires: "recording" },
  "local.orient": { route: "tool", params: ["image"], service: review, grant: "local.orient" },
  "local.table": { route: "tool", params: ["image","readText"], service: review, grant: "local.table" },
  "local.denoise": { route: "tool", params: ["audio"], service: review, grant: "local.denoise" },
  "local.segments": { route: "tool", params: ["audio","transcribe"], service: review, grant: "local.segments" },
  "local.cutout": { route: "tool", params: ["image","points"], service: review, grant: "local.cutout" },
  "local.layout": { route: "tool", params: ["image","readText"], service: review, grant: "local.layout" },
  "local.unwarp": { route: "tool", params: ["image"], service: review, grant: "local.unwarp" },
  "local.depth": { route: "tool", params: ["image"], service: review, grant: "local.depth" },
  "local.embed": { route: "tool", params: ["image","query"], service: review, grant: "local.embed" },
  "local.rerank": { route: "tool", params: ["query","passages"], service: review, grant: "local.rerank" },
  "images.recognize": { route: "tool", params: ["prompt", "image"], service: review, grant: "images.recognize" },
  "images.generate": { route: "tool", params: ["prompt"], service: review, grant: "images.generate" },
  "images.generatePixel": { route: "tool", params: ["prompt", "model"], service: review, grant: "images.generate" },
  "images.clearPixelModel": { route: "tool", params: [] },
  "speech.transcribe": { route: "tool", params: [], service: review, grant: "speech.transcribe" },
  "images.extractText": { route: "tool", params: [], service: review, grant: "images.extractText" },
  "images.removeBackground": { route: "tool", params: [], service: review, grant: "images.removeBackground" },
  "ui.openChromeSetup": { route: "navigation", requires: "chromeSetup" },
  "ui.requestExpand": { route: "navigation", requires: "expand", preview: true },
  "ui.openPanel": { route: "navigation", requires: "panel" },
  "ui.reviewContext": { route: "review", requires: "reviewContext" },
  "ui.setInlineHeight": { route: "inline", requires: "inlineHeight" },
  "ui.openPanelWithDraft": { route: "inline", requires: "panelDraft" },
  "browser.tabs.list": { route: "extension" },
  "browser.tabs.prepare": { route: "extension" },
  "browser.tabs.commit": { route: "extension" },
  "browser.requestSession": { route: "extension" },
  "browser.pick": { route: "extension" },
  "browser.extend": { route: "extension" },
  "browser.highlight": { route: "extension" },
  "browser.nextPage": { route: "extension" },
  "browser.annotate": { route: "extension" },
  "browser.openSource": { route: "extension" },
  "browser.locate": { route: "extension" },
  "browser.close": { route: "extension" },
  "ui.acceptBrowserTable": { route: "extension" },
  "ui.acceptBrowserSelection": { route: "extension" },
} as const satisfies Record<string, Method>;

export type SdkMethod = keyof typeof sdkMethods;
type RoutedMethod<R extends Method["route"]> = {
  [K in SdkMethod]: typeof sdkMethods[K]["route"] extends R ? K : never
}[SdkMethod];
export type HostToolMethod = RoutedMethod<"tool">;

export function isSdkMethod(method: unknown): method is SdkMethod {
  return typeof method === "string" && Object.hasOwn(sdkMethods, method);
}

export function routesTo<R extends Method["route"]>(method: unknown, route: R): method is RoutedMethod<R> {
  return isSdkMethod(method) && sdkMethods[method].route === route;
}

export function serviceRule(method: string): ServiceRule | undefined {
  // These checks are issued directly by the trusted host.
  if (method === "chat.attach") return admission;
  if (method === "speech.autoplay") return review;
  if (method === "health.start") return { fields: ["id", "approved"], revision: "always" };
  if (method === "health.finish") return { fields: ["id", "approved", "receipt"], revision: "always" };
  if (method === "health.status") return { fields: ["id"], revision: "always" };
  if (!isSdkMethod(method)) return;
  const entry = sdkMethods[method];
  return "service" in entry ? entry.service : undefined;
}

export function hostGrant(method: HostToolMethod | "speech.autoplay") {
  if (method === "speech.autoplay") return "speech.speak";
  const entry = sdkMethods[method];
  if (!("grant" in entry)) throw new Error("Unsupported app operation");
  return entry.grant;
}

const names = Object.keys(sdkMethods) as SdkMethod[];
export function availableMethods(inline: boolean, features: Record<Exclude<Feature, "speech">, boolean>) {
  return names.filter(name => {
    const entry: Method = sdkMethods[name];
    if (entry.route === "extension") return false;
    if (inline && !name.startsWith("ui.")) return false;
    if (inline && entry.route !== "context" && entry.route !== "inline" && name !== "ui.openPanel") return false;
    if (!inline && entry.route === "inline") return false;
    if (entry.requires === "speech") return features.deviceSpeech || features.managedSpeech;
    return !entry.requires || features[entry.requires];
  });
}
