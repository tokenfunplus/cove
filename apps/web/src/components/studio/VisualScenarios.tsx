import { useRetainedTurn } from "@/hooks/chat/use-retained-turn";
import { useState } from "react";
import type { VisualNode } from "@cove/api-contract";
import { Plus, X, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { evaluator, formulaText } from "@/lib/chat/visual-expressions";
import {
  fieldValue,
  budgetView,
  metricText,
  trajectory,
  type VisualState,
} from "@/lib/chat/visual-runtime";
export type Scenario = { title: string; fields: VisualState };
export function measure(nodes: Map<string, VisualNode>, fields: VisualState) {
  const evaluate = evaluator(nodes, fields);
  const values: { label: string; value: string }[] = [];
  for (const n of nodes.values()) {
    if (n.type === "Formula") values.push({ label: n.label, value: formulaText(n, evaluate(n)) });
    if (n.type === "Metric") values.push({ label: n.label, value: metricText(n, fields, nodes) });
    if (n.type === "Slider" || n.type === "Select")
      values.push({ label: n.label, value: fieldValue(n, fields) });
    if (n.type === "BudgetPlanner") {
      const b = budgetView(n, fields, nodes);
      values.push(
        { label: "Budget total", value: b.unit + b.total },
        { label: "Limit", value: b.cap === undefined ? "—" : b.unit + b.cap },
      );
      n.items.forEach((item, i) => values.push({ label: item.label, value: b.unit + b.values[i] }));
    }
    if (n.type === "Projectile") {
      const flight = trajectory(
        fields[n.id]?.speed ?? n.speed ?? 22,
        fields[n.id]?.angle ?? n.angle ?? 40,
      );
      values.push(
        { label: "Speed", value: flight.speed + " m/s" },
        { label: "Angle", value: flight.angle + "°" },
        { label: "Range", value: flight.range.toFixed(1) + " m" },
        { label: "Peak", value: flight.peak.toFixed(1) + " m" },
      );
    }
  }
  return values;
}
export function VisualScenarios({
  nodes,
  fields,
  saved,
  save,
  apply,
}: {
  nodes: Map<string, VisualNode>;
  fields: VisualState;
  saved: Scenario[];
  save: (s: Scenario[]) => void;
  apply: (s: VisualState) => void;
}) {
  const [name, rename] = useState("");
  useRetainedTurn(Boolean(name));
  const current = measure(nodes, fields);
  const columns = saved.length ? saved : [{ title: "Original", fields: {} }];
  const data = columns.map((s) => measure(nodes, s.fields));
  const title =
    name.trim() ||
    ["Plan A", "Plan B", "Plan C", "Plan D"].find((v) => !saved.some((s) => s.title === v))!;
  return (
    <section aria-label="Scenario comparison" className="space-y-3 rounded-2xl border bg-card p-4">
      <header className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto text-sm">Compare scenarios</strong>
        {saved.length < 3 && (
          <>
            <Input
              className="h-8 w-32"
              aria-label="Scenario name"
              placeholder={title}
              value={name}
              maxLength={32}
              onChange={(e) => rename(e.target.value)}
            />
            <Button
              size="sm"
              disabled={saved.some((s) => s.title === title) || title === "Current"}
              onClick={() => {
                save([...saved, { title, fields }]);
                rename("");
              }}
            >
              <Plus />
              Pin scenario
            </Button>
          </>
        )}
      </header>
      <div className="max-h-72 overflow-auto rounded-xl border">
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="sticky top-0 bg-muted">
            <tr>
              <th className="p-2.5">Parameter</th>
              {columns.map((s, i) => (
                <th key={i} className="min-w-24 p-2.5">
                  {s.title}
                </th>
              ))}
              <th className="min-w-24 p-2.5 text-primary">Current</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {current.map(({ label, value }, i) => (
              <tr key={i}>
                <th className="min-w-24 p-2.5 font-medium text-muted-foreground">{label}</th>
                {data.map((col, j) => (
                  <td key={j} className="p-2.5">
                    {col[i].value}
                  </td>
                ))}
                <td
                  className={
                    "p-2.5 font-semibold " +
                    (data.some((c) => c[i].value !== value) ? "bg-primary/[.06] text-primary" : "")
                  }
                >
                  {value}
                </td>
              </tr>
            ))}
            <tr>
              <td />
              <>
                {columns.map((s, i) => (
                  <td key={i}>
                    <div className="flex items-center">
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={"Apply " + s.title}
                        onClick={() => apply(s.fields)}
                      >
                        <RotateCcw />
                        Apply
                      </Button>
                      {saved.length > 0 && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={"Remove " + s.title}
                          onClick={() => save(saved.filter((_, j) => j !== i))}
                        >
                          <X />
                        </Button>
                      )}
                    </div>
                  </td>
                ))}
              </>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Pin up to three versions of this view. Apply restores its controls.
      </p>
    </section>
  );
}
