import type { LocalToolCell, LocalToolPoint } from "@cove/api-contract";
import type { HostToolMethod } from "./browser-app-contract";

export type LocalToolMethod = Extract<HostToolMethod, `local.${string}`>;
export const localTools = {
  "local.orient": { id: "pp-lcnet-doc-ori", title: "Orient a page", hint: "Detects quarter turns only." },
  "local.table": { id: "slanet-plus", title: "Extract a table", hint: "Cell text needs PP-OCRv6 Small. Check merged cells." },
  "local.denoise": { id: "gtcrn", title: "Clean up audio", hint: "Speech processing can change music and quiet sounds." },
  "local.segments": { id: "silero-vad", title: "Find speech", hint: "Times are approximate. Does not identify speakers." },
  "local.cutout": { id: "sam21-tiny", title: "Select an object", hint: "Fine edges may need extra points." },
  "local.layout": { id: "pp-doclayout-v3", title: "Analyze page layout", hint: "Regions describe the page structure. Text needs OCR." },
  "local.unwarp": { id: "uvdoc", title: "Flatten a page", hint: "Warping may distort illustrations. Inspect the preview." },
  "local.depth": { id: "depth-anything-v2-small", title: "Estimate depth", hint: "Depth values are relative to this image." },
  "local.embed": { id: "siglip2-base", title: "Match images and text", hint: "Short descriptions work best. Scores express similarity." },
  "local.rerank": { id: "qwen3-reranker-06b", title: "Rank passages", hint: "Scores order the candidates and cannot verify facts." },
} as const satisfies Record<LocalToolMethod, {id: string; title: string; hint: string}>;
export const methods = Object.keys(localTools) as LocalToolMethod[];

export function isLocalToolMethod(method: string): method is LocalToolMethod {
  return Object.hasOwn(localTools, method);
}
export function toolForModel(id: string) {
  return methods.find(method => localTools[method].id === id);
}

export interface LocalToolRequest {
  method: LocalToolMethod;
  image?: string;
  audio?: string;
  points?: LocalToolPoint[];
  readText?: boolean;
  transcribe?: boolean;
  query?: string;
  passages?: string[];
}

export function isToolRequest(request: {method: string}): request is LocalToolRequest {
  return isLocalToolMethod(request.method);
}

function validateText(value: unknown, limit: number) {
  if (typeof value !== "string" || !value.trim() || value.length > 2 * limit || [...value].length > limit || value.includes("\0"))
    throw new Error(`Enter a non-empty text of at most ${limit} characters.`);
  return value;
}

// Only accept literal, bounded media. The trusted host never dereferences an App URL.
export function mediaInput(value: unknown, audio: boolean) {
  if (typeof value !== "string" || value.length > 24_000_000) throw new Error("Invalid local media size.");
  const prefix = audio ? /^data:audio\/(wav|mpeg|mp4|flac);base64,/ : /^data:image\/(png|jpeg);base64,/;
  const header = prefix.exec(value);
  if (!header) throw new Error("Provide a supported media data URL.");
  const data = value.slice(header[0].length);
  const ext = header[1] === "mpeg" ? "mp3" : header[1] === "mp4" ? "m4a" : header[1];
  const limit = audio ? 16 : ext === "png" ? 17 : 4;
  if (!data.length || data.length % 4 || data.length > Math.ceil(limit * 1024 * 1024 / 3) * 4 ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(data)) throw new Error("Invalid or oversized media data.");
  return { name: "input." + ext, data };
}

export function parseLocalTool(method: LocalToolMethod, params: Record<string, unknown>): LocalToolRequest {
  const result: LocalToolRequest = { method };
  for (const key of ["image","audio"] as const) {
    const value = params[key];
    if (value === undefined) continue;
    if (typeof value !== "string") throw new Error("Expected a media data URL.");
    mediaInput(value,key === "audio");
    result[key] = value;
  }
  for (const key of ["readText","transcribe"] as const) {
    const value = params[key];
    if (value === undefined) continue;
    if (typeof value !== "boolean") throw new Error("Expected a boolean option.");
    result[key] = value;
  }
  if (params.points !== undefined) {
    if (!Array.isArray(params.points) || params.points.length > 16) throw new Error("Use up to 16 points.");
    result.points = [...params.points].map((point,i) => {
      if (!point || typeof point !== "object" || Array.isArray(point) || Object.keys(point).some(k => !["x","y","exclude"].includes(k)) ||
          !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1 ||
          (point.exclude !== undefined && typeof point.exclude !== "boolean") || (!i && point.exclude)) {
        throw new Error("Select the subject first and use normalized image coordinates.");
      }
      return {x: point.x, y: point.y, exclude: Boolean(point.exclude)};
    });
  }
  if (params.query !== undefined || method === "local.rerank") result.query = validateText(params.query,400);
  if (result.query && result.image) throw new Error("Embed one image or one description at a time.");
  if (method === "local.rerank") {
    if (!Array.isArray(params.passages) || !params.passages.length || params.passages.length>20)
      throw new Error("Provide one to twenty passages.");
    result.passages = [...params.passages].map(p => validateText(p,1024));
  }
  return result;
}

// A downloaded CSV must not turn recognized text into spreadsheet formulas.
export function tableCSV(cells: LocalToolCell[]) {
  const rows = Math.max(0,...cells.map(c => c.row + c.rowSpan));
  const cols = Math.max(0,...cells.map(c => c.column + c.columnSpan));
  const grid = Array.from({length:rows},()=>Array<string>(cols).fill(""));
  for (const c of cells) grid[c.row][c.column] = c.text;
  return grid.map(row => row.map(text => {
    const safe = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"','""') + '"';
  }).join(",")).join("\r\n");
}
