import type { VisualResult } from "./visual";
export interface SavedVisual {
  id: string;
  title: string;
  updated_at: number;
  revision: number;
  state?: unknown;
  visual?: VisualResult["visual"];
}
