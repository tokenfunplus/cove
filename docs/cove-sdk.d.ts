/** Host-provided API. Feature availability does not imply permission. */
interface CoveStatement { sql: string; params?: (string | number | boolean | null)[] }
interface CoveContext {
  surface: "panel" | "page" | "inline";
  width: number;
  height: number;
  readOnly?: boolean;
  snapshot?: { text?: string; items?: {label: string; detail?: string; content: string}[] };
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
  };
  sql: {
    query(sql: string, params?: CoveStatement["params"]): Promise<Record<string, unknown>[]>;
    execute(sql: string, params?: CoveStatement["params"]): Promise<unknown>;
    transaction(statements: CoveStatement[]): Promise<unknown>;
    migrate(steps: CoveStatement[][]): Promise<unknown>;
  };
  ai: { generate(prompt: string): Promise<string>; cancel(): Promise<unknown> };
  chat: { addToDraft(text: string): Promise<{ok: boolean}> };
  actions: { register(name: string, handler: (input: Record<string, unknown>) => Promise<{text: string} | {items: {label:string; detail?:string; content:string}[]}>): void };
}
declare const cove: CoveSDK;
