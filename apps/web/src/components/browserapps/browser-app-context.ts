import type { AppReference } from "@cove/api-contract";
import type { SuggestedText } from "@/lib/chat/app-suggestions";
import type { AppHandoff, AppReferenceTarget } from "./AppWorkspaceContext";
import type { BrowserApp, BrowserSpeechRole } from "@/api/browser-apps";
import { inlineSnapshot } from "@/lib/app-inline-snapshot";
import { availableMethods } from "@/lib/browser-app-contract";
import { canRecordMicrophone } from "@/lib/microphone-recording";
import type { useBrowserAppHostTools } from "./BrowserAppHostTools";

export type AppSessionProps = {
  app: BrowserApp;
  attach: AppReferenceTarget;
  surface: "page" | "panel" | "inline";
  suggestedText?: SuggestedText;
  snapshot?: AppReference;
  requestExpand?: () => void;
  openPanel?: (text?: string) => void;
  handoff?: AppHandoff & { id: number };
  setInlineHeight?: (height: number) => void;
  allowContextReview?: boolean;
};

export function canReviewContext({ allowContextReview, surface, app }: AppSessionProps) {
  return !!allowContextReview && surface !== "inline" &&
    !!app.manifest.assistant?.contextAction && app.grants.includes("chat.attach");
}

export function publishAppContext({
  frame, props, tools, speechRoles, send, includeSuggestion, includeHandoff,
}: {
  frame: HTMLIFrameElement | null;
  props: AppSessionProps;
  tools: Pick<ReturnType<typeof useBrowserAppHostTools>, "playback" | "playbackError" | "autoplay" | "recordingContext">;
  speechRoles: BrowserSpeechRole[];
  send: (message: Record<string, unknown>) => void;
  includeSuggestion: boolean;
  includeHandoff: boolean;
}) {
  const { surface, app, snapshot } = props;
  const dark = document.documentElement.dataset.theme === "dark";
  const deviceSpeech = typeof window.speechSynthesis !== "undefined";
  const managedSpeech = typeof window.AudioContext === "function";
  const methods = availableMethods(surface === "inline", {
    deviceSpeech, managedSpeech,
    recording: canRecordMicrophone() && Boolean(navigator.userActivation),
    expand: !!props.requestExpand, panel: !!props.openPanel,
    reviewContext: canReviewContext(props),
    inlineHeight: !!props.setInlineHeight, panelDraft: !!props.openPanel && !!snapshot,
  });
  send({
    type: "host-context",
    value: {
      methods,
      ...(methods.includes("speech.read") && {speechOutputLevelAvailable: true, speechNarrationAvailable: true}),
      ...(methods.includes("speech.stop") ? {
        speechPlayback: tools.playback.current,
        speechError: tools.playbackError.current,
        speechAutoplay: !!tools.autoplay.current,
      } : {}),
      ...(methods.includes("speech.record") && tools.recordingContext()),
      ...(surface !== "inline" && {modelRoles: (app.modelRoles ?? []).map(role => role.id), speechRoles}),
      surface,
      readOnly: surface === "inline",
      snapshot: inlineSnapshot(snapshot),
      ...(includeSuggestion && { suggestedText: surface === "panel" ? props.suggestedText : undefined }),
      ...(includeHandoff && surface === "panel" && { handoff: props.handoff }),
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
