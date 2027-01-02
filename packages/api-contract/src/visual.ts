import { parseCardJSON } from "./interactive-json";

// Wire representation after Local Service validation. Every node has an ID,
// including unnamed leaves. Only explicit author IDs may be referenced.
export type Expression = number | string | [string, ...Expression[]];
export type Formula = {
  id: string;
  type: "Formula";
  label: string;
  expr: Expression;
  unit?: string;
  title?: string;
};
type VisualBase = { id: string; title?: string };
export type VisualLayout = VisualBase & {
  type: "Stack" | "Card" | "Columns" | "Grid" | "Tabs" | "Accordion" | "Carousel" | "Stepper";
  children: VisualNode[];
};
export type BudgetNode = VisualBase & {
  type: "BudgetPlanner";
  currency: string;
  limit?: number;
  limitFrom?: string;
  items: { label: string; amount: number }[];
};
export type TableNode = VisualBase & {
  type: "Itinerary" | "Timeline" | "RecipeScaler" | "StudyDeck" | "DecisionMatrix" | "Chart";
  kind?: "line" | "radar" | "heatmap" | "scatter" | "sankey";
  minFrom?: string;
  headers: string[];
  rows: string[][];
};
export type VisualAction = VisualBase & { type: "Action"; target: string } & (
    | { action: "set"; value: number }
    | { action: "fit" | "reset" | "followUp" | "canvas" }
  );
export type VisualNode =
  | Formula
  | VisualLayout
  | (VisualBase & {
      type: "Form";
      children: (VisualNode & { type: "TextInput" | "Select" | "Slider" })[];
    })
  | BudgetNode
  | TableNode
  | VisualAction
  | (VisualBase &
      (
        | {
            type: "Metric";
            label: string;
            source: string;
            field: "limit" | "total" | "remaining" | "speed" | "angle" | "range" | "peak" | "value";
          }
        | { type: "TextInput"; label: string; value?: string }
        | { type: "Select"; label: string; value: string; options: string[] }
        | { type: "Slider"; label: string; min: number; max: number; value: number }
        | { type: "Chart"; source: string }
        | { type: "Projectile"; speed?: number; angle?: number }
        | { type: "Flow"; paths: string[][] }
        | { type: "Text" | "Letter"; content: string }
        | { type: "Ideas" | "Agenda"; rows: string[][] }
      ));
export type VisualResult = {
  generation_id: string;
  visual: VisualNode & { cove_ui: 2; thread?: string; fallback?: string };
};

// Routing only. Never render model data until materialization succeeds.
export function isVisualJSON(json: string) {
  if (/^\s*\{\s*"cove_ui"\s*:\s*2(?:\s*[,}]|\s*$)/.test(json)) return true;
  try {
    const root = parseCardJSON(json, true);
    return !!root && typeof root === "object" && "cove_ui" in root && root.cove_ui === 2;
  } catch {
    return false;
  }
}
