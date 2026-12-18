import { useState } from "react";
import { Layers3 } from "lucide-react";

const labels = new Map(
  Object.entries({
    BudgetPlanner: "Budget",
    Chart: "Chart",
    Itinerary: "Itinerary",
    Timeline: "Timeline",
    StudyDeck: "Study deck",
    RecipeScaler: "Recipe",
    DecisionMatrix: "Decision matrix",
    Flow: "Flow",
    Projectile: "Projectile motion",
    Ideas: "Ideas",
    Agenda: "Agenda",
    Letter: "Letter",
    Slider: "Slider",
    Form: "Form",
    Formula: "Formula",
    Tabs: "Tabs",
    Carousel: "Carousel",
    Accordion: "Sections",
    Grid: "Grid",
    Stepper: "Steps",
    Metric: "Metric",
  }),
);

// Consume complete string tokens only. Never repair a partial document, mount a
// control, or use streamed values as action parameters.
export function createPreview() {
  let previous = "",
    start = -1,
    escaped = false,
    waiting = false,
    key = "",
    label = "",
    title = "",
    digits = "";
  let parts: string[] = [],
    bars: { label: string; amount: number }[] = [];
  return (raw: string) => {
    if (raw.length > 32768 || !/^\s*\{\s*"cove_ui"\s*:\s*2\s*[,}]/.test(raw)) return;
    if (!raw.startsWith(previous)) {
      previous = "";
      start = -1;
      escaped = waiting = false;
      key = label = title = digits = "";
      parts = [];
      bars = [];
    }
    for (let i = previous.length; i < raw.length; i++) {
      const ch = raw[i];
      if (start >= 0) {
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === "\\") {
          escaped = true;
          continue;
        }
        if (ch !== '"') continue;
        const from = start;
        start = -1;
        let value = "";
        if (i - from < 400)
          try {
            value = JSON.parse(raw.slice(from, i + 1));
          } catch {
            value = "";
          }
        if (!waiting) {
          key = value;
          continue;
        }
        if (key === "title" && !title) title = value.slice(0, 100);
        if (key === "type" && parts.length < 6) {
          const name = labels.get(value);
          if (name) parts.push(name);
        }
        if (key === "label") label = value.slice(0, 64);
        waiting = false;
        key = "";
        continue;
      }
      if (ch === '"') {
        start = i;
        continue;
      }
      if (ch === ":") {
        waiting = true;
        continue;
      }
      if (ch === "{" || ch === "[") {
        waiting = false;
        key = digits = "";
        label = "";
        continue;
      }
      if (ch === "," || ch === "}" || ch === "]") {
        if (
          waiting &&
          key === "amount" &&
          label &&
          parts.includes("Budget") &&
          bars.length < 5 &&
          /^\d{1,9}(?:\.\d{1,2})?$/.test(digits.trim())
        )
          bars.push({ label, amount: Number(digits) });
        waiting = false;
        key = digits = "";
        if (ch !== ",") label = "";
      } else if (waiting && key === "amount" && digits.length < 24) digits += ch;
    }
    previous = raw;
    return { title, parts: [...parts], bars: [...bars] };
  };
}
export function visualPreview(raw: string) {
  return createPreview()(raw);
}
export function VisualStream({ json }: { json: string }) {
  const [read] = useState(() => createPreview());
  const view = read(json);
  if (!view)
    return (
      <p role="status" className="my-3 text-sm text-muted-foreground">
        Preparing an interactive reply…
      </p>
    );
  const max = Math.max(1, ...view.bars.map((v) => v.amount));
  return (
    <div data-visual-stream className="my-3 space-y-3 rounded-2xl border bg-card p-4 text-sm">
      <div className="flex items-center gap-2">
        <Layers3 size={16} className="text-primary" />
        <strong className="min-w-0 flex-1 truncate">{view.title || "Visual reply"}</strong>
        <span className="text-xs text-muted-foreground" role="status">
          Preparing preview…
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {view.parts.map((s, i) => (
          <span key={i} className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">
            {s}
          </span>
        ))}
      </div>
      {view.bars.map(({ label, amount }, i) => (
        <div key={i} className="flex items-center gap-3 text-xs">
          <span className="w-1/3 truncate">{label}</span>
          <div className="h-1.5 flex-1 rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary/60"
              style={{ width: (100 * amount) / max + "%" }}
            />
          </div>
          <span className="tabular-nums">{amount}</span>
        </div>
      ))}
      <div
        aria-hidden="true"
        className="h-1 rounded-full bg-primary/10 motion-safe:animate-pulse"
      />
    </div>
  );
}
