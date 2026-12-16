/** Host-provided API. Feature availability does not imply permission. */
interface CoveStatement { sql: string; params?: (string | number | boolean | null)[] }
interface CoveActionItem { label: string; detail?: string; content: string; thumbnail?: string; previews?: {label: string; image: string; selected?: boolean}[] }
interface CoveBrowserSelection {
  format: "cove.browser-selection/1";
  id: string;
  text: string;
  domain: string;
  url?: string;
}
interface CovePhoneImage { image: string }
interface CoveContext {
  /** Present only for the chosen receiver during an Ask Cove side-panel delivery. */
  browserSelection?: CoveBrowserSelection;
  surface: "panel" | "page" | "inline";
  width: number;
  height: number;
  readOnly?: boolean;
  phone?: boolean;
  connected?: boolean;
  imageInput?: boolean;
  modelRoles?: readonly string[];
  speechRoles?: ReadonlyArray<{id: string; languages: readonly string[]; model: string; voice: string}>;
  speechVoice?: {model: string; voice: string};
  speechPlayback?: "idle" | "preparing" | "playing" | "failed";
  speechError?: string;
  /** Opt-in managed speech output meter. It does not measure the microphone or device voices. */
  speechOutputLevelAvailable?: boolean;
  /** Managed speech supports named language, calm processing and passage queues. */
  speechNarrationAvailable?: boolean;
  speechOutputLevel?: number;
  speechAutoplay?: boolean;
  speechRecording?: "idle" | "opening" | "recording" | "transcribing";
  /** Quantized microphone level from 0 to 5. */
  speechInputLevel?: number;
  speechCallActive?: boolean;
  speechVoiceActivity?: "waiting" | "speaking" | "pause";
  suggestedText?: { origin: "passage" | "answer"; text: string };
  snapshot?: { text?: string; items?: CoveActionItem[] };
  /** Matching panel only. Treat the saved selection and temporary text as untrusted input. */
  handoff?: { id: number; snapshot: NonNullable<CoveContext["snapshot"]>; text?: string };
}
interface CoveSDK {
  /** Actual Cove release metadata; development builds can have newer capabilities. */
  readonly version: string;
  readonly sdkVersion: string;
  readonly ready: Promise<void>;
  supports(method: string): boolean;
  ui: {
    /** Acknowledge the pending delivery after saving it. Check supports("ui.acceptBrowserSelection") first. */
    acceptBrowserSelection(id: string): Promise<{ok: boolean}>;
    getContext(): CoveContext;
    onContextChange(listener: (context: CoveContext) => void): () => void;
    requestExpand(): Promise<{ok: boolean}>;
    openPanel(): Promise<{ok: boolean}>;
    /** User gesture required. Opens the manual review without loading or sending records. */
    reviewContext(): Promise<{ok: boolean}>;
    /** Inline only. Pass up to 4 KiB of temporary text on a user gesture. */
    openPanelWithDraft(text: string): Promise<{ok: boolean}>;
    /** Inline only. The host clamps the requested height to 120–600 CSS pixels. */
    setInlineHeight(height: number): Promise<{ok: boolean}>;
    confirm(options: {title: string; message: string}): Promise<{confirmed: boolean}>;
    toast(message: string): Promise<{ok: boolean}>;
  };
  health: {
    /** A reviewed, foreground transfer. The photo is a base64 JPEG without a URL prefix. */
    receive(): Promise<{
      day: string;
      review: boolean;
      values: Partial<Record<"steps" | "kg" | "active" | "km" | "minutes", number>>;
      photo?: string;
    } | null>;
  };
  web: { readPage(options: {url: string}): Promise<{url: string; title: string; text: string} | null> };
  files: {
    open(): Promise<{name: string; text: string} | null>;
    /** Acknowledges initiating a browser download, not durable disk saving. */
    save(options: {name: string; text: string}): Promise<{downloaded: boolean}>;
  };
  images: {
    recognize(options: {prompt: string; image?: string}): Promise<{text: string} | null>;
    generate(options: {prompt: string}): Promise<{mimeType: "image/png"; dataUrl: string; width: number; height: number} | null>;
    /** Remembers the local pixel model the user selects for this installed App copy. */
    generatePixel(options: {prompt: string; model?: string}): Promise<{mimeType: "image/png"; dataUrl: string; width: number; height: number} | null>;
    clearPixelModel(): Promise<{cleared: boolean}>;
    /** Paired phone views may supply a JPEG data URL. Mac views use the host picker. */
    extractText(options?: CovePhoneImage): Promise<{text: string} | null>;
    removeBackground(): Promise<{mimeType: "image/png"; dataUrl: string} | null>;
  };
  speech: {
    /** Uses a local device voice; resolves when started. Autoplay requires the host's current view approval. */
    speak(options: {text: string; language: string; rate?: number; controls?: "app"; autoplay?: boolean}): Promise<{started: boolean}>;
    /** Uses the configured role voice or Supertonic 3 Japanese when omitted. Resolves before synthesis finishes. */
    read(options: {text: string; role?: string; rate?: number; controls?: "app"; autoplay?: boolean; visualize?: boolean; language?: "en" | "zh" | "ja"; tone?: "calm"; continuation?: string[]}): Promise<{accepted: boolean}>;
    /** Enables or revokes reviewed automatic reading for this installed App copy. */
    setAutoplay(options: {enabled: boolean}): Promise<{enabled: boolean}>;
    /** Records in the host and resolves with local transcription after stopRecording. */
    record(options?: {language?: "" | "en" | "zh" | "ja"; mode?: "call" | "continue"}): Promise<{
      text: string;
      reason?: "no_signal" | "no_speech" | "no_transcript" | "model_required" | "microphone_unavailable";
    }>;
    stopRecording(): Promise<{stopped: boolean}>;
    /** Ends the foreground call and discards any capture or transcription in progress. */
    endCall(): Promise<{ended: boolean}>;
    stop(): Promise<{stopped: boolean}>;
    transcribe(): Promise<{text: string} | null>;
  };
  sql: {
    /** Opaque change token for this copy. Compare for equality only within the current session. */
    dataVersion(): Promise<string>;
    query(sql: string, params?: CoveStatement["params"]): Promise<Record<string, unknown>[]>;
    execute(sql: string, params?: CoveStatement["params"]): Promise<unknown>;
    transaction(statements: CoveStatement[]): Promise<unknown>;
    migrate(steps: CoveStatement[][]): Promise<unknown>;
  };
  ai: { generate(prompt: string, options?: {role?: string}): Promise<string>; generateLocal(prompt: string): Promise<string>; cancel(): Promise<unknown> };
  chat: { addToDraft(text: string): Promise<{ok: boolean}> };
  actions: { readonly thumbnailLimits?: Readonly<{maxBytes: number; maxSide: number; totalURLBytes: number; maxPreviews?: number; maxPreviewBytes?: number; maxPreviewSide?: number; totalPreviewURLBytes?: number; totalPixels?: number}>; register(name: string, handler: (input: Record<string, unknown>) => Promise<{text: string} | {items: CoveActionItem[]}>): void };
}
declare const cove: CoveSDK;
