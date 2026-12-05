/** Host-provided API. Feature availability does not imply permission. */
interface CoveStatement { sql: string; params?: (string | number | boolean | null)[] }
interface CoveActionItem { label: string; detail?: string; content: string; thumbnail?: string; previews?: {label: string; image: string; selected?: boolean}[] }
interface CoveContext {
  surface: "panel" | "page" | "inline";
  width: number;
  height: number;
  readOnly?: boolean;
  modelRoles?: readonly string[];
  speechPlayback?: "idle" | "preparing" | "playing" | "failed";
  speechError?: string;
  snapshot?: { text?: string; items?: CoveActionItem[] };
}
interface CoveSDK {
  /** Actual Cove release metadata; development builds can have newer capabilities. */
  readonly version: string;
  readonly sdkVersion: string;
  readonly ready: Promise<void>;
  supports(method: string): boolean;
  ui: {
    getContext(): CoveContext;
    onContextChange(listener: (context: CoveContext) => void): () => void;
    requestExpand(): Promise<{ok: boolean}>;
    openPanel(): Promise<{ok: boolean}>;
    confirm(options: {title: string; message: string}): Promise<{confirmed: boolean}>;
    toast(message: string): Promise<{ok: boolean}>;
  };
  web: { readPage(options: {url: string}): Promise<{url: string; title: string; text: string} | null> };
  files: {
    open(): Promise<{name: string; text: string} | null>;
    /** Acknowledges initiating a browser download, not durable disk saving. */
    save(options: {name: string; text: string}): Promise<{downloaded: boolean}>;
  };
  images: {
    recognize(options: {prompt: string}): Promise<{text: string} | null>;
    generate(options: {prompt: string}): Promise<{mimeType: "image/png"; dataUrl: string; width: number; height: number} | null>;
    extractText(): Promise<{text: string} | null>;
    removeBackground(): Promise<{mimeType: "image/png"; dataUrl: string} | null>;
  };
  speech: {
    /** Uses a local device voice after host review; resolves when started. */
    speak(options: {text: string; language: string; rate?: number; controls?: "app"}): Promise<{started: boolean}>;
    /** Uses the configured role voice or Supertonic 3 Japanese when omitted. Resolves after approval, before synthesis finishes. */
    read(options: {text: string; role?: string; rate?: number; controls?: "app"}): Promise<{accepted: boolean}>;
    stop(): Promise<{stopped: boolean}>;
    transcribe(): Promise<{text: string} | null>;
  };
  sql: {
    query(sql: string, params?: CoveStatement["params"]): Promise<Record<string, unknown>[]>;
    execute(sql: string, params?: CoveStatement["params"]): Promise<unknown>;
    transaction(statements: CoveStatement[]): Promise<unknown>;
    migrate(steps: CoveStatement[][]): Promise<unknown>;
  };
  ai: { generate(prompt: string, options?: {role?: string}): Promise<string>; cancel(): Promise<unknown> };
  chat: { addToDraft(text: string): Promise<{ok: boolean}> };
  actions: { readonly thumbnailLimits?: Readonly<{maxBytes: number; maxSide: number; totalURLBytes: number; maxPreviews?: number; maxPreviewBytes?: number; maxPreviewSide?: number; totalPreviewURLBytes?: number; totalPixels?: number}>; register(name: string, handler: (input: Record<string, unknown>) => Promise<{text: string} | {items: CoveActionItem[]}>): void };
}
declare const cove: CoveSDK;
