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
    Metric: "Metric",
  }),
);

// Consume complete string tokens only. Never repair a partial document, mount a
// control, or use streamed values as action parameters.
export function visualPreview(raw: string) {
  if (raw.length > 32768 || !/^\s*\{\s*"cove_ui"\s*:\s*2\s*[,}]/.test(raw)) return;
  const parts: string[] = [];
  let title = "";
  const bars: { label: string; amount: number }[] = [];
  const token = /"(?:[^"\\\r\n]|\\.)*"/y;
  const amount = /\s*:\s*(\d{1,9}(?:\.\d{1,2})?)\s*[,}]/y;
  const separator = /\s*:\s*/y;
  let label = "";
  for (let i = 0; i < raw.length; ) {
    if (raw[i] === "{") label = "";
    if (raw[i] !== '"') {
      i++;
      continue;
    }
    token.lastIndex = i;
    const name = token.exec(raw);
    if (!name) break;
    i = token.lastIndex;
    if (name[0] === '"amount"' && label && bars.length < 5 && parts.includes("Budget")) {
      amount.lastIndex = i;
      const n = amount.exec(raw);
      if (n) bars.push({ label, amount: Number(n[1]) });
      label = "";
    }
    if (!['"title"', '"type"', '"label"'].includes(name[0])) continue;
    separator.lastIndex = i;
    if (!separator.exec(raw)) continue;
    token.lastIndex = separator.lastIndex;
    const s = token.exec(raw);
    if (!s) continue;
    i = token.lastIndex;
    if (s[0].length > 400) continue;
    let value: string;
    try {
      value = JSON.parse(s[0]);
    } catch {
      continue;
    }
    if (name[0] === '"title"' && !title) title = value.slice(0, 100);
    if (name[0] === '"label"') label = value.slice(0, 64);
    if (name[0] === '"type"' && parts.length < 6) {
      const text = labels.get(value);
      if (text) parts.push(text);
    }
  }
  return { title, parts, bars };
}

export function VisualStream({ json }: { json: string }) {
  const view = visualPreview(json);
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
