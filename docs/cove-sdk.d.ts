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
/** View-local tab handles. Titles are untrusted text supplied by websites. */
interface CoveBrowserTab {
  id: string;
  title: string;
  host: string;
  reason?: string;
}
type CoveTabCancelled = {ok: false; cancelled: true; permissionDenied?: boolean};
type CoveTabSelection = {
  ok: true;
  token: string;
  total: number;
  tabs: CoveBrowserTab[];
  selected: string[];
  anchorId: string | null;
  conflict: string;
} & (
  | {mode: "pick"; canRestore: false}
  | {mode: "undo"; returnId: string; pulledCount: number; canRestore: boolean}
);
type CoveTabApproval = {ok: true; approval: string; returnedCount?: number; dismissed?: true};
type CoveTabCompletion = {ok: true; mode: "home"} & (
  | {returnedCount: number; skippedCount: number}
  | {dismissed: true}
);
interface CoveBrowserTable {
  format: "cove.browser-table/1";
  id: string;
  domain: string;
  headers: string[];
  /** A null cell is unconfirmed. Empty strings are deliberate blanks. */
  rows: (string | null)[][];
  /** Only interactive picks provide ephemeral row handles. Do not persist them. */
  anchors?: string[];
}
interface CoveBrowserSource { url: string; quote: string; captured: number; proof: string; scope?: string; item?: string }
interface CovePickedBrowserTable extends CoveBrowserTable {
  anchors: string[];
  sourceRefs?: CoveBrowserSource[];
  /** Older extensions omit this. An extension returns a full replacement, including retained rows. */
  capture?: {kind: "pick"} | {kind: "nextPage"; previousId: string} |
    {kind: "extend"; previousId: string; retainedRows: number};
}
interface CoveBrowserMark { anchor: string; rank: number | null }
interface CoveBrowserSession {
  readonly id: string;
  readonly domain: string;
  pick(): Promise<CovePickedBrowserTable | null>;
  /** Ask to follow a verified pagination link and review the new rows. */
  nextPage(): Promise<CovePickedBrowserTable | null>;
  /** Review additional rows loaded into the same visible list. Replaces the batch. */
  extend(): Promise<CovePickedBrowserTable | null>;
  /** Outline an approved row without scrolling. Pass null to clear it. */
  highlight(anchor: string | null): Promise<{ok: boolean}>;
  annotate(marks: CoveBrowserMark[]): Promise<{ok: boolean}>;
  locate(anchor: string): Promise<{ok: boolean}>;
  close(): Promise<{ok: boolean}>;
}
interface CovePhoneImage { image: string }
/** Numeric preview controls. Unspecified values default to neutral. */
interface CoveCameraLook {
  saturation?: number; // 0..300, neutral 100
  contrast?: number; // -100..150
  warmth?: number; // -120..120
  grain?: number; // 0..160
  vignette?: number; // 0..120
  fade?: number; // 0..100
  exposure?: number; // -4..4 EV
  zoom?: number; // 1..5, neutral 1
}
interface CoveContext {
  /** Present only for the chosen receiver during an Ask Cove side-panel delivery. */
  browserSelection?: CoveBrowserSelection;
  /** A return previously shared with this view has ended in Ask Cove. */
  endedTabReturn?: string;
  browserTable?: CoveBrowserTable;
  browserSession?: {id: string; status: "ready" | "picking" | "linked" | "navigating"; added: number; activeAnchor?: string; hasNext: boolean; page: number};
  surface: "panel" | "page" | "inline";
  width: number;
  height: number;
  readOnly?: boolean;
  phone?: boolean;
  connected?: boolean;
  /** The Mac approved Add photos and edit records for this paired copy. Does not grant deletion. */
  phoneCanEdit?: boolean;
  /** Bare MIME types accepted for reviewed export. Older hosts can omit this list. */
  readonly mediaExportFormats?: readonly string[];
  /** The paired page supports capture. Check supports("camera.capture") before use. */
  camera?: boolean;
  /** Live preview controls, optional large stills, timer and three-photo phone review. */
  cameraLooks?: boolean;
  /** Supports a static, preview-only RGBA reference on this camera surface. */
  cameraReference?: boolean;
  imageInput?: boolean;
  /** The Mac window accepts file inputs and reports the outcome of its system save sheet. */
  nativeFileDialogs?: boolean;
  modelRoles?: readonly string[];
  speechRoles?: ReadonlyArray<{id: string; languages: readonly string[]; model: string; voice: string}>;
  speechVoice?: {model: string; voice: string};
  speechPlayback?: "idle" | "preparing" | "playing" | "failed";
  speechError?: string;
  /** Opt-in managed speech output meter. It does not measure the microphone or device voices. */
  speechOutputLevelAvailable?: boolean;
  /** Managed speech supports named language, calm processing and passage queues. */
  speechNarrationAvailable?: boolean;
  /** The host can apply a bitcrusher to managed speech playback. */
  speechBitcrusherAvailable?: boolean;
  speechOutputLevel?: number;
  speechAutoplay?: boolean;
  speechRecording?: "idle" | "opening" | "recording" | "transcribing";
  /** Quantized microphone level from 0 to 5. */
  speechInputLevel?: number;
  speechCallActive?: boolean;
  speechVoiceActivity?: "waiting" | "speaking" | "pause";
  suggestedText?: { origin: "passage" | "answer"; text: string; placement?: "chat" };
  snapshot?: { text?: string; items?: CoveActionItem[] };
  /** Matching panel only. Treat the saved selection and temporary text as untrusted input. */
  handoff?: { id: number; snapshot: NonNullable<CoveContext["snapshot"]>; text?: string };
}
type CoveBox = [number, number, number, number];
interface CoveToolImage { dataUrl: string; width: number; height: number }
interface CoveCell { row: number; column: number; rowSpan: number; columnSpan: number; box: CoveBox; text: string }
interface CoveRegion { label: string; box: CoveBox; score: number; text?: string }
interface CoveSDK {
  /** SDK 1.23. Each method needs its own matching grant and foreground review.
   * Omit media for a host picker. Pass dataUrl from a previous result to reuse it.
   * All boxes use normalized [left, top, right, bottom] in the current input.
   * Cancel returns null. Check supports() and handle missing models. */
  local: {
    orient(options?: {image?: string}): Promise<(CoveToolImage & {angle: number}) | null>;
    unwarp(options?: {image?: string}): Promise<CoveToolImage | null>;
    layout(options?: {image?: string; readText?: boolean}): Promise<{width: number; height: number; regions: CoveRegion[]} | null>;
    table(options?: {image?: string; readText?: boolean}): Promise<{width: number; height: number; cells: CoveCell[]} | null>;
    cutout(options?: {image?: string; points?: {x: number; y: number; exclude?: boolean}[]}): Promise<CoveToolImage | null>;
    depth(options?: {image?: string}): Promise<CoveToolImage | null>;
    embed(options?: {image?: string; query?: string}): Promise<{vector: number[]} | null>;
    denoise(options?: {audio?: string}): Promise<{dataUrl: string} | null>;
    segments(options?: {audio?: string; transcribe?: boolean}): Promise<{segments: {start: number; end: number; text?: string}[]} | null>;
    rerank(options: {query: string; passages: string[]}): Promise<{ranking: {index: number; score: number}[]} | null>;
  };
  /** Actual Cove release metadata; development builds can have newer capabilities. */
  readonly version: string;
  readonly sdkVersion: string;
  readonly ready: Promise<void>;
  supports(method: string): boolean;
  browser: {
    /** Only available in a paired Ask Cove panel with cove.browser-tabs/1. */
    tabs: {
      list(): Promise<CoveTabSelection | CoveTabCancelled>;
      prepare(options: {token: string; action: "pull" | "restore" | "dismiss"; ids: string[]}): Promise<CoveTabApproval | CoveTabCancelled>;
      /** On rejection with code "tab_commit_unknown", the action may have completed.
       * Call list() in the same copy and review any pending return before retrying with fresh approval. */
      commit(options: {approval: string}): Promise<CoveTabSelection | CoveTabCompletion>;
    };
    openSource(source: CoveBrowserSource): Promise<{ok: boolean}>;
    requestSession(options: {purpose: string}): Promise<CoveBrowserSession | null>;
    pick(id: string): Promise<CovePickedBrowserTable | null>;
    nextPage(id: string): Promise<CovePickedBrowserTable | null>;
    extend(id: string): Promise<CovePickedBrowserTable | null>;
    highlight(id: string, anchor: string | null): Promise<{ok: boolean}>;
    annotate(id: string, marks: CoveBrowserMark[]): Promise<{ok: boolean}>;
    locate(id: string, anchor: string): Promise<{ok: boolean}>;
    close(id: string): Promise<{ok: boolean}>;
  };
  ui: {
    acceptBrowserTable(id: string): Promise<{ok: boolean}>;
    /** Acknowledge the pending delivery after saving it. Check supports("ui.acceptBrowserSelection") first. */
    acceptBrowserSelection(id: string): Promise<{ok: boolean}>;
    getContext(): CoveContext;
    onContextChange(listener: (context: CoveContext) => void): () => void;
    /** Open Cove’s pairing UI after a click. Never returns a pairing code or access status. */
    openChromeSetup(): Promise<{ok: boolean}>;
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
  /** Optional in development builds. Check supports() for each method. */
  media: {
    /** Byte counts for the 512 MiB local library in this installed copy. */
    usage(): Promise<{used: number; limit: number; count: number}>;
    /** JPEG or PNG up to 24 MiB and 50 megapixels. Paired phones need editing access. */
    put(options: {dataUrl: string}): Promise<{id: string; bytes: number; used: number; limit: number; count: number}>;
    get(options: {id: string}): Promise<{dataUrl: string} | null>;
    /** Mac only. Delete after removing the final reference to this deduplicated photo. */
    remove(options: {id: string}): Promise<{removed: boolean}>;
    /** SDK 1.26. Check a bare MIME type, e.g. video/mp4. False if unadvertised or disconnected.
     * This local query neither requests permission nor tests the browser encoder. */
    supportsExport(mimeType: string): boolean;
    /** Reviewed download via files.save. One JPEG, PNG, PDF, MP4 or WebM up to 32 MiB, or a ZIP of up to 36 photos and 96 MiB.
     * Check supportsExport for each format on the current surface.
     * The downloaded flag follows the same rules as files.save. */
    export(options: {name: string; dataUrl: string} | {name: string; files: {name: string; dataUrl: string}[]}): Promise<{downloaded: boolean}>;
  };
  /** SDK 1.24. Installed Mac pages and panels only. Check supports() for each method. */
  audio: {
    /** Requires audio.open. The user chooses and reviews one WAV, MP3, M4A or FLAC up to 64 MiB.
     * Returns the original file bytes and basename, or null on cancellation. */
    open(): Promise<{name: string; mime: string; bytes: ArrayBuffer} | null>;
    /** Requires files.save. Offer one 16-bit PCM WAV, mono or stereo, 8–96 kHz, up to 128 MiB.
     * Browsers report download initiation. With nativeFileDialogs, downloaded means the WAV was saved. */
    save(options: {name: string; bytes: ArrayBuffer}): Promise<{downloaded: boolean}>;
  };
  files: {
    open(): Promise<{name: string; text: string} | null>;
    /** Browsers acknowledge download initiation. With nativeFileDialogs, downloaded is true
     * after the file is saved and false when the user cancels the system sheet. */
    save(options: {name: string; text: string}): Promise<{downloaded: boolean}>;
  };
  camera: {
    /** Call from a click in an active installed page or panel. Declare camera.capture and
     * check supports("camera.capture"). On Mac, the user starts one sequence in Cove.
     * On a paired phone, request one reviewed still with {count: 1} or omit options.
     * When cameraLooks is true, phones also accept count: 3, look, timerSeconds and
     * highResolution. Use reference only if cameraReference is true. The remaining
     * options are Mac-only. Saving requires independent approval.
     * Cancellation returns null. Each JPEG data URL
     * represents up to 1 MiB and 1600 pixels on the longest edge by default.
     */
    capture(options?: {
      /** Defaults to one photo. */
      count?: 1 | 2 | 3 | 4;
      /** Preview only. The App receives the full uncropped frame and final settings. */
      look?: CoveCameraLook;
      /** Static guide in the live preview. Width and height are 1..640. Supply a
       * complete RGBA buffer and integer opacity 1..90 percent. */
      reference?: {width: number; height: number; pixels: Uint8ClampedArray; opacity: number};
      /** Optional delay before the first exposure, in seconds. */
      timerSeconds?: 0 | 3 | 10;
      /** Up to 4 MiB and 4096 pixels per photo, subject to camera availability. */
      highResolution?: boolean;
      /** Whole milliseconds from 0 to 10000. Defaults to 3000. The shortest countdown is 900 ms. */
      intervalMs?: number;
      /** Reflect photos horizontally. Defaults to false. */
      mirror?: boolean;
      /** Up to four single-line prompts, each at most 64 Unicode code points. */
      cues?: string[];
      /** Optional local speech for cues in this language. Requires a speech.speak grant. */
      voiceLanguage?: "zh-CN" | "ja-JP" | "en-US";
      /** SDK 1.21. Requires voiceLanguage. Users can override the preference before Start. */
      voiceEngine?: "device" | "local";
      /** SDK 1.21. Left and right preview masks. Cat 1 or rabbit 2, plus blush 4 and glasses 8. */
      faceMasks?: [number, number];
      /** SDK 1.22. Each row contains integers 0..100 for smoothing, brightening,
       * slimming and eye enlargement. Left (or solo) first, then right. */
      beauty?: [[number, number, number, number], [number, number, number, number]];
      /** SDK 1.22. Fixed, local 960x640 RGBA pixel array for the preview only. */
      backdrop?: Uint8ClampedArray;
      /** Optional wider portrait composition when a backdrop is set. */
      widePortrait?: boolean;
      /** Camera sounds default to true, independently of voice guidance. */
      sound?: boolean;
      /** Preview only. The App receives undecorated photos. */
      effect?: "none" | "sakura" | "hearts" | "sparkle" | "bubbles" | "confetti" | "film" | "rainbow" | "snow";
    }): Promise<{
      photos: Array<{dataUrl: string; mimeType: "image/jpeg"; width: number; height: number}>;
      look?: Required<CoveCameraLook>;
      /** Included only if the user chose Adjust first. */
      beauty?: [[number, number, number, number], [number, number, number, number]];
    } | null>;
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
    read(options: {
      text: string; role?: string; rate?: number; controls?: "app"; autoplay?: boolean; visualize?: boolean;
      language?: "en" | "zh" | "ja"; tone?: "calm"; continuation?: string[];
      /** A finite strength from 0 (off) to 1. Only send when speechBitcrusherAvailable is true. */
      bitcrusher?: number;
    }): Promise<{accepted: boolean}>;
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
  chat: {
    addToDraft(text: string): Promise<{ok: boolean}>;
    /** Preview. A text/plain panel with views.chat set to "summary" can share
     * one line (up to 1024 UTF-16 units) after chat.attach and user approval.
     * An optional exact label must occur in that line and fit in 480 UTF-8 bytes.
     * Set editable to false while awaiting review. Republish after confirmation.
     * For live edits, declare a chat.edit action with
     * a single string input named text. Register it in the panel. On each
     * explicit edit publish the current selection again, even if unchanged.
     * Check supports first. Resolves once Chat has staged the removable summary.
     * Rejects if the user removes it or another update replaces it before staging finishes.
     * Keep selectionId with local state to compare against the reviewed edit. */
    updateReply(text: string, label?: string, options?: { editable?: boolean }): Promise<{ok: boolean; selectionId: string}>;
  };
  actions: { readonly thumbnailLimits?: Readonly<{maxBytes: number; maxSide: number; totalURLBytes: number; maxPreviews?: number; maxPreviewBytes?: number; maxPreviewSide?: number; totalPreviewURLBytes?: number; totalPixels?: number}>; register(name: string, handler: (input: Record<string, unknown>, reviewed?: Readonly<{ id: string; text: string; label?: string }>) => Promise<{text: string} | {items: CoveActionItem[]}>): void };
}
declare const cove: CoveSDK;
