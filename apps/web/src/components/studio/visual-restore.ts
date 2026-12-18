import type { VisualNode } from "@cove/api-contract";
import type { prepareVisual, VisualState } from "@/lib/chat/visual-runtime";
import type { Frame } from "./use-visual-state";

type Prepared = NonNullable<ReturnType<typeof prepareVisual>>;
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function integer(n: unknown, min: number, max: number) {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
}
function indices(a: unknown, count: number): a is number[] {
  return (
    Array.isArray(a) &&
    a.length <= count &&
    new Set(a).size === a.length &&
    a.every((i) => integer(i, 0, count - 1))
  );
}
const allowedSlots: Partial<Record<VisualNode["type"], string[]>> = {
  Itinerary: ["rows", "order", "skipped", "day", "selected"],
  StudyDeck: ["ids", "index", "repeat", "revealed"],
  DecisionMatrix: ["criteria"],
  RecipeScaler: ["scale", "done"],
  Agenda: ["length", "done"],
  Ideas: ["choice"],
  Flow: ["chosen"],
  Chart: ["focus", "metric"],
  Timeline: ["focus", "metric"],
  BudgetPlanner: ["focus", "metric"],
};
function slotsValid(n: VisualNode, slots: Record<string, unknown>, prepared: Prepared) {
  const count = "rows" in n ? n.rows.length : n.type === "BudgetPlanner" ? n.items.length : 0;
  const series = prepared.tables.get(n.id)?.series.length ?? 0;
  for (const [key, v] of Object.entries(slots)) {
    if (!allowedSlots[n.type]?.includes(key)) return false;
    switch (key) {
      case "rows":
        if (
          n.type !== "Itinerary" ||
          !Array.isArray(v) ||
          v.length !== count ||
          !v.every(
            (row) =>
              Array.isArray(row) &&
              row.length === n.headers.length &&
              row.every((x) => typeof x === "string" && x.length <= 1000),
          )
        )
          return false;
        break;
      case "order":
        if (!indices(v, count) || v.length !== count) return false;
        break;
      case "skipped":
      case "repeat":
        if (!indices(v, count)) return false;
        break;
      case "ids":
        if (!indices(v, count) || !v.length) return false;
        break;
      case "criteria":
        if (
          n.type !== "DecisionMatrix" ||
          !Array.isArray(v) ||
          v.length !== series ||
          !v.every((x) => object(x) && integer(x.weight, 0, 10) && typeof x.lower === "boolean")
        )
          return false;
        break;
      case "scale":
        if (typeof v !== "number" || v < 0.25 || v > 4 || !Number.isInteger(v * 4)) return false;
        break;
      case "length":
        if (n.type !== "Agenda" || !integer(v, count, 1439 - Number(n.rows[0][0]))) return false;
        break;
      case "done":
        if (
          n.type === "Agenda"
            ? !Array.isArray(v) ||
              v.length > count ||
              !v.every((x) => typeof x === "boolean" || x === null)
            : !indices(v, count)
        )
          return false;
        break;
      case "revealed":
        if (typeof v !== "boolean") return false;
        break;
      case "chosen":
        if (n.type !== "Flow" || typeof v !== "string" || !n.paths.some((path) => path.includes(v)))
          return false;
        break;
      case "day":
        if (typeof v !== "string" || v.length > 480) return false;
        break;
      case "choice":
        if (typeof v !== "string" || String(Number(v)) !== v || !integer(Number(v), 0, count - 1))
          return false;
        break;
      case "metric":
        if (!integer(v, 0, series - 1)) return false;
        break;
      case "focus":
        if (!integer(v, 0, n.type === "Chart" && "source" in n ? 11 : count - 1)) return false;
        break;
      case "selected":
        if (!integer(v, 0, count - 1)) return false;
        break;
      case "index":
        if (!integer(v, 0, count)) return false;
        break;
      default:
        return false;
    }
  }
  if (n.type === "Chart" && "source" in n && slots.focus !== undefined) {
    const parent = prepared.nodes.get(n.source);
    if (parent?.type !== "BudgetPlanner" || !integer(slots.focus, 0, parent.items.length - 1))
      return false;
  }
  return true;
}
function validFields(data: unknown, prepared: Prepared): data is VisualState {
  if (!object(data)) return false;
  for (const [id, edit] of Object.entries(data)) {
    const node = prepared.nodes.get(id);
    if (!node || !object(edit)) return false;
    for (const [key, v] of Object.entries(edit)) {
      switch (key) {
        case "slots":
          if (!object(v) || !slotsValid(node, v, prepared)) return false;
          break;
        case "revision":
          if (!integer(v, 0, Number.MAX_SAFE_INTEGER)) return false;
          break;
        case "page":
          if (
            !("children" in node) ||
            !["Tabs", "Carousel", "Stepper"].includes(node.type) ||
            !integer(v, 0, node.children.length - 1)
          )
            return false;
          break;
        case "expanded":
          if (node.type !== "Accordion" || !indices(v, node.children.length)) return false;
          break;
        case "text":
          if (
            typeof v !== "string" ||
            v.length > 480 ||
            (node.type === "Select" ? !node.options.includes(v) : node.type !== "TextInput")
          )
            return false;
          break;
        case "value":
          if (node.type !== "Slider" || !integer(v, node.min, node.max)) return false;
          break;
        case "amounts":
          if (
            node.type !== "BudgetPlanner" ||
            !object(v) ||
            !Object.entries(v).every(
              ([k, x]) =>
                String(Number(k)) === k &&
                integer(+k, 0, node.items.length - 1) &&
                typeof x === "number" &&
                Number.isFinite(x) &&
                x >= 0 &&
                x <= 1500000000,
            )
          )
            return false;
          break;
        case "limit":
          if (
            node.type !== "BudgetPlanner" ||
            node.limitFrom ||
            typeof v !== "string" ||
            v.length > 64
          )
            return false;
          break;
        case "speed":
        case "angle":
          if (node.type !== "Projectile" || !integer(v, 5, key === "angle" ? 85 : 35)) return false;
          break;
        case "hidden":
          if (
            node.type !== "Chart" ||
            !("headers" in node) ||
            !indices(v, node.headers.length) ||
            !prepared.tables
              .get(id)
              ?.series.slice(node.kind === "scatter" ? 1 : 0)
              .some((s) => !v.includes(s.column))
          )
            return false;
          break;
        case "focus":
          if (node.type !== "Chart" || !("rows" in node) || !integer(v, 0, node.rows.length - 1))
            return false;
          break;
        default:
          return false;
      }
    }
  }
  return true;
}
export function restoreFrame(value: unknown, prepared: Prepared): Frame | undefined {
  if (
    !object(value) ||
    value.version !== 1 ||
    !validFields(value.fields, prepared) ||
    !Array.isArray(value.scenarios) ||
    value.scenarios.length > 3
  )
    return;
  if (
    !value.scenarios.every(
      (s) =>
        object(s) &&
        typeof s.title === "string" &&
        !!s.title.trim() &&
        s.title.length <= 32 &&
        validFields(s.fields, prepared),
    )
  )
    return;
  return { version: 1, fields: value.fields, scenarios: value.scenarios };
}
