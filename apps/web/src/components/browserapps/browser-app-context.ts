import type { AppReference } from "@cove/api-contract";
import type { SuggestedText } from "@/lib/chat/app-suggestions";
import type { AppHandoff, AppReferenceTarget } from "./AppWorkspaceContext";
import type { BrowserApp, BrowserSpeechRole } from "@/api/browser-apps";
import { inlineSnapshot } from "@/lib/app-inline-snapshot";
import { availableMethods } from "@/lib/browser-app-contract";
import { mediaExportFormats } from "@/lib/browser-app-export";
import { canCapturePhotos } from "@/lib/browser-app-host-tools";
import { canRecordMicrophone } from "@/lib/microphone-recording";
import type { useBrowserAppHostTools } from "./BrowserAppHostTools";

export function isDownload(method?: string) {
  return method === "files.save" || method === "media.export" || method === "audio.save";
}

export function nativeDownloadBridge(surface: string) {
  if (surface !== "page" || window.top !== window || window.location.search !== "?surface=app-window") return;
  type Download =
    | {action: "save-download"; url: string; name: string; expiresAt: number}
    | {action: "cancel-download"; url: string};
  const host = window as Window & {
    webkit?: {messageHandlers?: {coveMiniAppWindow?: {postMessage(message: Download): Promise<unknown>}}};
  };
  return host.webkit?.messageHandlers?.coveMiniAppWindow;
}

export type AppSessionProps = {
  localOnly?: boolean;
  app: BrowserApp;
  attach: AppReferenceTarget;
  surface: "page" | "panel" | "inline";
  suggestedText?: SuggestedText;
  onPanelReplaced?: () => void;
  updateReply?: (text: string, current: () => boolean, label?: string, selectionId?: string, editable?: boolean) => Promise<void>;
  snapshot?: AppReference;
  openChromeSetup?: () => void;
  requestExpand?: () => void;
  openPanel?: (text?: string) => void;
  handoff?: { id: number; take: () => AppHandoff | undefined };
  setInlineHeight?: (height: number) => void;
  allowContextReview?: boolean;
};

export function canReviewContext({ allowContextReview, surface, app }: AppSessionProps) {
  return !!allowContextReview && surface !== "inline" && app.enabled &&
    !!app.manifest.assistant?.contextAction && app.grants.includes("chat.attach");
}

export function chromeSetupFor({ app, surface, openChromeSetup }: AppSessionProps) {
  return app.enabled && surface === "page" ? openChromeSetup : undefined;
}

export function canUpdateReply(props: AppSessionProps) {
  return !!props.updateReply && props.app.enabled && props.surface === "panel" &&
    props.suggestedText?.placement === "chat" && props.app.grants.includes("chat.attach");
}

export function appMethods(props: AppSessionProps) {
  return availableMethods(props.surface === "inline", {
    deviceSpeech: typeof window.speechSynthesis !== "undefined",
    managedSpeech: typeof window.AudioContext === "function",
    recording: canRecordMicrophone() && Boolean(navigator.userActivation),
    chromeSetup: !!chromeSetupFor(props),
    camera: (props.surface === "page" || props.surface === "panel") && canCapturePhotos(),
    expand: !!props.requestExpand, panel: !!props.openPanel,
    reviewContext: canReviewContext(props), liveReply: canUpdateReply(props),
    inlineHeight: !!props.setInlineHeight, panelDraft: !!props.openPanel && !!props.snapshot,
  });
}

export function appMethodContext(props: AppSessionProps) {
  const methods = appMethods(props);
  // The SDK merges updates, so clear the previous list on read-only surfaces.
  return { methods, mediaExportFormats: methods.includes("media.export") ? mediaExportFormats : undefined };
}

export function publishAppContext({
  frame, props, tools, speechRoles, send, includeSuggestion, selection,
}: {
  frame: HTMLIFrameElement | null;
  props: AppSessionProps;
  tools: Pick<ReturnType<typeof useBrowserAppHostTools>, "playback" | "playbackError" | "autoplay" | "recordingContext">;
  speechRoles: BrowserSpeechRole[];
  send: (message: Record<string, unknown>) => void;
  includeSuggestion: boolean;
  selection: { handoff?: AppHandoff & { id: number } };
}) {
  const { surface, app, snapshot } = props;
  const dark = document.documentElement.dataset.theme === "dark";
  const capabilities = appMethodContext(props);
  const { methods } = capabilities;
  send({
    type: "host-context",
    value: {
      ...capabilities,
      ...(methods.includes("camera.capture") && {cameraLooks: true, cameraReference: true}),
      ...(methods.includes("speech.read") && {
        speechOutputLevelAvailable: true, speechNarrationAvailable: true, speechBitcrusherAvailable: true,
      }),
      ...(methods.includes("speech.stop") ? {
        speechPlayback: tools.playback.current,
        speechError: tools.playbackError.current,
        speechAutoplay: !!tools.autoplay.current,
      } : {}),
      ...(methods.includes("speech.record") && tools.recordingContext()),
      ...(surface !== "inline" && {modelRoles: (app.modelRoles ?? []).map(role => role.id), speechRoles}),
      surface,
      imageInput: surface !== "inline",
      ...(nativeDownloadBridge(surface) && {nativeFileDialogs: true}),
      readOnly: surface === "inline",
      snapshot: inlineSnapshot(snapshot),
      ...(includeSuggestion && { suggestedText: surface === "panel" ? props.suggestedText : undefined }),
      ...selection,
      width: frame?.clientWidth ?? 0,
      height: frame?.clientHeight ?? 0,
    },
  });
  send({
    type: "theme",
    value: dark ? "dark" : "light",
    tokens: {
      "--cove-bg": dark ? "#181b1a" : "#f8f9f6",
      "--cove-surface": dark ? "#252a28" : "#ffffff",
      "--cove-text": dark ? "#f2f4ef" : "#202822",
      "--cove-muted": dark ? "#aab5af" : "#637067",
      "--cove-accent": "#437454",
      "--cove-border": dark ? "#3b453e" : "#dce2db",
      "--cove-radius": "14px",
      "--cove-font": "system-ui, sans-serif",
    },
  });
}
