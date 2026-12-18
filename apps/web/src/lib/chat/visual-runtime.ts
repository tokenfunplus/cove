import { dependencies, evaluator, formulaText } from "./visual-expressions";
import type { BudgetNode, TableNode, VisualNode } from "@cove/api-contract";
import { ingredient, numericSeries, type VisualTable } from "./visual-table";

export type Edits = {
  revision?: number;
  slots?: Record<string, unknown>;
  page?: number;
  expanded?: number[];
  hidden?: number[];
  focus?: number;
  text?: string;
  value?: number;
  amounts?: Record<number, number>;
  limit?: string;
  speed?: number;
  angle?: number;
};
export type VisualState = Record<string, Edits>;
export const sumAmounts = (items: number[]) =>
  items.reduce((sum, n) => sum + Math.round(n * 100), 0) / 100;
export const validCap = (s?: string) =>
  s === undefined || (/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(s) && Number(s) <= 99999999999);

export function trajectory(speed: number, angle: number) {
  const rad = (angle * Math.PI) / 180;
  return {
    speed,
    angle,
    range: (speed ** 2 * Math.sin(2 * rad)) / 9.81,
    peak: (speed * Math.sin(rad)) ** 2 / 19.62,
  };
}

// DSL data never takes a round trip through Markdown or intent recognition.
export function tableFromNode(node: TableNode): VisualTable | undefined {
  const { headers, rows, type } = node;
  const series = numericSeries(headers, rows);
  if (node.kind && node.kind !== "sankey" && series.length !== headers.length - 1) return;
  if (node.kind === "scatter" && (series[0]?.column !== 1 || series.length < 2)) return;
  if (
    node.kind === "sankey" &&
    (headers.length !== 3 ||
      series.at(-1)?.column !== 2 ||
      series.at(-1)?.values.some((x) => x <= 0))
  )
    return;
  if (node.kind === "radar" && rows.length < 3) return;
  if (
    (type === "Chart" && !series.length) ||
    (type === "DecisionMatrix" && series.length < 2) ||
    (type === "RecipeScaler" && rows.some((row) => !ingredient(row[1])))
  )
    return;
  return {
    headers,
    rows,
    series,
    intro: "",
    outro: "",
    budget: false,
    timeline: type === "Timeline" || type === "Itinerary",
    tool:
      type === "Itinerary"
        ? "itinerary"
        : type === "StudyDeck"
          ? "study"
          : type === "RecipeScaler"
            ? "recipe"
            : type === "DecisionMatrix"
              ? "decision"
              : undefined,
  };
}

// Query results are immutable. A thread can mount the same revision in
// several messages and re-render them for each streaming update.
const compiled = new WeakMap<VisualNode, ReturnType<typeof compileVisual>>();
export function prepareVisual(root: VisualNode) {
  if (compiled.has(root)) return compiled.get(root);
  const result = compileVisual(root);
  compiled.set(root, result);
  return result;
}

function compileVisual(root: VisualNode) {
  const nodes = new Map<string, VisualNode>();
  const tables = new Map<string, VisualTable>();
  const actions = new Map<string, Set<string>>();
  const walk = (node: VisualNode): boolean => {
    if (nodes.has(node.id) || nodes.size >= 30) return false;
    nodes.set(node.id, node);
    if (node.type === "Action") {
      const controls = actions.get(node.target) ?? new Set<string>();
      controls.add(node.action);
      actions.set(node.target, controls);
    }
    if ("headers" in node) {
      const data = tableFromNode(node);
      if (!data) return false;
      tables.set(node.id, data);
    }
    return !("children" in node) || node.children.every(walk);
  };
  if (!walk(root)) return;
  try {
    return { nodes, tables, actions, graph: dependencies(nodes) };
  } catch {
    return;
  }
}

export function budgetView(node: BudgetNode, state: VisualState, nodes: Map<string, VisualNode>) {
  const unit =
    ({ USD: "$", EUR: "€", GBP: "£", JPY: "¥", CNY: "¥" } as Record<string, string>)[
      node.currency
    ] ?? node.currency + " ";
  const edits = state[node.id];
  const slider = node.limitFrom ? nodes.get(node.limitFrom) : undefined;
  const initial = node.items.map((item) => item.amount);
  const values = initial.map((n, i) => edits?.amounts?.[i] ?? n);
  const total = sumAmounts(values);
  const limit =
    slider?.type === "Slider"
      ? String(state[slider.id]?.value ?? slider.value)
      : (edits?.limit ?? String(node.limit ?? sumAmounts(initial)));
  const cap = validCap(limit) ? Number(limit) : undefined;
  function table(): VisualTable {
    const amounts = initial;
    return {
      headers: ["Category", "Cost (" + node.currency + ")"],
      rows: node.items.map((item, i) => [item.label, unit + amounts[i]]),
      series: [{ column: 1, unit, values: amounts }],
      intro: "",
      outro: "",
      budget: true,
      timeline: false,
    };
  }
  return {
    limit,
    cap,
    total,
    unit,
    table,
    values,
    remaining: cap === undefined ? undefined : Math.round((cap - total) * 100) / 100,
  };
}

export function fieldValue(
  node: VisualNode & { type: "TextInput" | "Select" | "Slider" },
  state: VisualState,
) {
  if (node.type === "Slider") return String(state[node.id]?.value ?? node.value);
  return state[node.id]?.text ?? node.value ?? "";
}

export function metricText(
  node: Extract<VisualNode, { type: "Metric" }>,
  state: VisualState,
  nodes: Map<string, VisualNode>,
) {
  const src = nodes.get(node.source);
  if (src?.type === "Slider" || src?.type === "Select" || src?.type === "TextInput")
    return fieldValue(src, state) || "—";
  if (src?.type === "BudgetPlanner") {
    const b = budgetView(src, state, nodes);
    const n = node.field === "total" ? b.total : node.field === "limit" ? b.cap : b.remaining;
    return n === undefined
      ? "—"
      : (n < 0 ? "−" : "") +
          b.unit +
          Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  if (src?.type === "Projectile") {
    const edit = state[src.id];
    const p = trajectory(edit?.speed ?? src.speed ?? 22, edit?.angle ?? src.angle ?? 40);
    if (node.field === "speed") return p.speed + " m/s";
    if (node.field === "angle") return p.angle + "°";
    return (node.field === "range" ? p.range : p.peak).toFixed(1) + " m";
  }
  return "—";
}

// Text mode deliberately avoids Markdown interpretation of model cells.
export function visualText(
  node: VisualNode,
  evaluate = evaluator(prepareVisual(node)?.nodes ?? new Map(), {}),
): string {
  const lines = node.title ? [node.title] : [];
  if ("children" in node) lines.push(...node.children.map((child) => visualText(child, evaluate)));
  else if (node.type === "Formula")
    lines.push(node.label + " · " + formulaText(node, evaluate(node)));
  else if ("content" in node) lines.push(node.content);
  else if ("rows" in node) {
    if ("headers" in node) lines.push(node.headers.join(" · "));
    lines.push(...node.rows.map((row) => row.join(" · ")));
  } else if (node.type === "BudgetPlanner") {
    lines.push(...node.items.map((i) => i.label + " · " + node.currency + " " + i.amount));
    if (node.limit !== undefined) lines.push("Limit · " + node.currency + " " + node.limit);
  } else if (node.type === "Flow") lines.push(...node.paths.map((path) => path.join(" → ")));
  else if (node.type === "Slider" || node.type === "Select" || node.type === "TextInput")
    lines.push(node.label + " · " + (node.value ?? ""));
  else if (node.type === "Projectile")
    lines.push("Projectile motion · " + (node.speed ?? 22) + " m/s · " + (node.angle ?? 40) + "°");
  return lines.filter(Boolean).join("\n");
}
