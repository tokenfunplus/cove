import type { Expression, Formula, VisualNode } from "@cove/api-contract";
import type { VisualState } from "./visual-runtime";

export function dependencies(nodes: Map<string, VisualNode>) {
  const graph = new Map<string, string[]>();
  const active = new Set<string>();
  function collect(id: string): string[] {
    if (active.has(id)) throw new Error("Cyclic visual reference");
    const cached = graph.get(id);
    if (cached) return cached;
    active.add(id);
    const refs = new Set([id]);
    const add = (s: string) => collect(s).forEach((x) => refs.add(x));
    function read(expr: Expression) {
      if (typeof expr === "string") add(expr);
      if (Array.isArray(expr)) expr.slice(1, expr[0] === "is" ? 2 : undefined).forEach(read);
    }
    const node = nodes.get(id);
    if (node) {
      if ("source" in node) add(node.source);
      if ("limitFrom" in node && node.limitFrom) add(node.limitFrom);
      if ("minFrom" in node && typeof node.minFrom === "string") add(node.minFrom);
      if (node.type === "Action") add(node.target);
      if (node.type === "Form") node.children.forEach((f) => add(f.id));
      if (node.type === "Formula") read(node.expr);
    }
    active.delete(id);
    const result = [...refs];
    graph.set(id, result);
    return result;
  }
  nodes.forEach((n) => collect(n.id));
  return graph;
}

// One cache per snapshot. Shared subexpressions are evaluated once and
// dependencies in the unused arm of a conditional are never evaluated.
export function evaluator(nodes: Map<string, VisualNode>, state: VisualState) {
  const cache = new Map<string, number>();
  function read(expr: Expression): number {
    if (typeof expr === "number") return expr;
    if (typeof expr === "string") {
      if (cache.has(expr)) return cache.get(expr)!;
      const node = nodes.get(expr);
      cache.set(expr, NaN);
      const value =
        node?.type === "Slider"
          ? (state[expr]?.value ?? node.value)
          : node?.type === "Formula"
            ? read(node.expr)
            : NaN;
      cache.set(expr, value);
      return value;
    }
    const [op, a, b, c] = expr;
    if (op === "is" && typeof a === "string") {
      const node = nodes.get(a);
      return node?.type === "Select" ? Number((state[a]?.text ?? node.value) === b) : NaN;
    }
    const x = read(a);
    if (!Number.isFinite(x)) return NaN;
    if (op === "if") return read(x ? b : c);
    if (op === "round") return Math.round(x);
    if (op === "abs") return Math.abs(x);
    const y = read(b);
    if (!Number.isFinite(y)) return NaN;
    let v = NaN;
    switch (op) {
      case "add":
        v = x + y;
        break;
      case "sub":
        v = x - y;
        break;
      case "mul":
        v = x * y;
        break;
      case "div":
        if (y !== 0) v = x / y;
        break;
      case "pow":
        if (Math.abs(y) <= 1000) v = x ** y;
        break;
      case "min":
        return Math.min(x, y);
      case "max":
        return Math.max(x, y);
      case "eq":
        return Number(x === y);
      case "gt":
        return Number(x > y);
      case "lt":
        return Number(x < y);
    }
    return Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER ? v : NaN;
  }
  return (node: Formula) => read(node.id);
}
const formatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
export function formulaText(node: Formula, value: number) {
  if (!Number.isFinite(value)) return "—";
  const unit = node.unit ?? "";
  const amount = /^[$€£]$/.test(unit)
    ? Math.abs(value).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : formatter.format(Math.abs(value));
  return (
    (value < 0 ? "−" : "") +
    (/^[$€£¥]$/.test(unit) ? unit + amount : amount + (unit === "%" ? "%" : unit ? " " + unit : ""))
  );
}
