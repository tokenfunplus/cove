import { useRetainedTurn } from "@/hooks/chat/use-retained-turn";
import { useVisualField } from "./visual-field";
import type { CSSProperties } from "react";
import { sumAmounts, validCap } from "@/lib/chat/visual-runtime";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { useState, useContext, type ReactNode } from "react";
import { ChartNoAxesCombined, RotateCcw, Table2, NotebookPen, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarkdownMessage } from "../chat/MarkdownMessage";
import { AnswerToolsContext, type AnswerSource } from "../chat/AnswerActions";
import { useStudio } from "./StudioContext";
import { TableWorkshop } from "./TableWorkshop";
import { fitBudget, markdownTable, type VisualTable } from "@/lib/chat/visual-table";

export const palette = ["#268a8b", "#5686d1", "#d59b42", "#996fbf", "#d97864", "#68a653"];
const format = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
export function InteractiveTable({
  data,
  children,
  source,
  budget,
  report,
  custom,
}: {
  custom?: ReadonlySet<string>;
  report?: (text: string) => ReactNode;
  budget?: {
    edits: Record<number, number>;
    limit: string;
    linked: boolean;
    change: (edits: Record<number, number>) => void;
    setLimit: (limit?: string) => void;
  };
  data: VisualTable;
  children: ReactNode;
  source: AnswerSource;
}) {
  const [original, toggle] = useState(false);
  const [metric, select] = useVisualField("metric", 0);
  const [focus, setFocus] = useVisualField("focus", 0);
  const [localEdits, editLocal] = useState<Record<number, number>>({});
  const [localLimit, limitLocal] = useState<string>();
  useRetainedTurn(localLimit !== undefined || Object.keys(localEdits).length > 0);
  const { edits, change, limit, setLimit } = budget ?? {
    edits: localEdits,
    change: editLocal,
    limit: localLimit,
    setLimit: limitLocal,
  };
  const studio = useStudio();
  const tools = useContext(AnswerToolsContext);
  const series = data.series[metric];
  const values = series?.values.map((v, i) => edits[i] ?? v) ?? [];
  const total = sumAmounts(values);
  const ceiling = series
    ? Math.max(100, Math.ceil((Math.max(...series.values) * 1.35) / 10) * 10)
    : 100;
  const originalLimit = series ? sumAmounts(series.values) : 0;
  const validLimit = validCap(limit);
  const target = limit && validLimit ? Number(limit) : originalLimit;
  const label = (n: number) =>
    series?.unit === "%" ? format(n) + "%" : (series?.unit ?? "") + format(n);
  const heading = data.budget
    ? "Budget planner"
    : data.timeline
      ? "Timeline"
      : series
        ? "Explore the numbers"
        : "Compare options";
  const describe = () =>
    [
      ...data.headers.map(
        (h, i) =>
          h +
          " · " +
          (data.budget && i === series?.column ? label(values[focus]) : data.rows[focus][i]),
      ),
    ].join("\n");
  const output =
    markdownTable(
      data.headers,
      data.rows.map((row, i) =>
        row.map((v, c) => (data.budget && c === series.column ? label(values[i]) : v)),
      ),
    ) + (data.budget ? "\n\nTotal " + label(total) + " · Limit " + label(target) : "");
  function actions(content: string, question: string, detail = content) {
    return (
      <>
        {report?.(content)}
        {tools?.append && !custom?.has("canvas") && (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            disabled={tools.busy}
            onClick={() => tools.append?.(source, content)}
          >
            <NotebookPen />
            Add to canvas
          </Button>
        )}
        {studio?.appendDraft && !custom?.has("followUp") && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => studio.appendDraft?.(question + "\n\n" + detail)}
          >
            Draft follow-up
            <ArrowUpRight />
          </Button>
        )}
      </>
    );
  }
  const gap = Math.round((target - total) * 100) / 100;
  return (
    <div className="space-y-3" data-rich-reply="table">
      <div data-quote-source hidden={!original}>
        {children}
      </div>
      <div hidden={original} data-visual-content className="space-y-3">
        {data.intro && <MarkdownMessage content={data.intro} />}
        {data.tool ? (
          <TableWorkshop data={data} actions={actions} />
        ) : (
          <section
            aria-label={heading}
            className="@container rounded-2xl border bg-card shadow-xs overflow-hidden text-foreground"
          >
            <header className="flex flex-wrap gap-2 items-center px-4 py-3 border-b bg-gradient-to-r from-primary/10 to-transparent">
              <ChartNoAxesCombined size={17} className="text-primary" />
              <strong className="text-sm">{heading}</strong>
              <span className="ml-auto text-xs text-muted-foreground">Local preview</span>
            </header>
            {data.budget && (
              <div className="flex items-center justify-between gap-3 flex-wrap px-5 pt-4">
                <div>
                  <p className="text-xs text-muted-foreground">
                    Planned total · {data.headers[series.column]}
                  </p>
                  <p className="text-2xl tabular-nums font-semibold tracking-tight">
                    {label(total)}
                  </p>
                </div>
                <div className="text-right">
                  {budget?.linked ? (
                    <p className="text-xs text-muted-foreground">Limit · {label(target)}</p>
                  ) : (
                    <label className="flex gap-2 items-center text-xs text-muted-foreground">
                      Limit
                      <Input
                        aria-label="Budget limit"
                        maxLength={64}
                        type="text"
                        inputMode="decimal"
                        className="w-24 h-8 rounded-lg px-2 py-1 border text-sm bg-background text-foreground"
                        value={limit ?? String(originalLimit)}
                        placeholder={String(originalLimit)}
                        aria-invalid={!validLimit}
                        onChange={(e) => setLimit(e.currentTarget.value)}
                      />
                    </label>
                  )}
                  <p
                    role="status"
                    className={
                      "mt-1 text-xs font-medium " + (gap < 0 ? "text-destructive" : "text-primary")
                    }
                  >
                    {validLimit
                      ? gap === 0
                        ? "On budget"
                        : label(Math.abs(gap)) + (gap < 0 ? " over budget" : " remaining")
                      : "Enter 0 to 99,999,999,999 with up to two decimals."}
                  </p>
                </div>
              </div>
            )}
            {data.budget && (
              <div className="mx-5 mt-3 flex gap-0.5 rounded-full h-2.5 overflow-hidden bg-muted">
                {values.map((v, i) => (
                  <span
                    key={i}
                    style={{
                      background: palette[i % 6],
                      width: (100 * v) / Math.max(1, total, target) + "%",
                    }}
                  />
                ))}
              </div>
            )}
            {data.series.length > 1 && (
              <div className="flex flex-wrap gap-1 px-3 pt-3">
                {data.series.map((s, i) => (
                  <Button
                    key={s.column}
                    size="xs"
                    variant={metric === i ? "secondary" : "ghost"}
                    aria-pressed={metric === i}
                    onClick={() => select(i)}
                  >
                    {data.headers[s.column]}
                  </Button>
                ))}
              </div>
            )}
            <div className="p-3 space-y-1">
              {data.rows.map((row, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-muted/60"
                >
                  {data.budget ? (
                    <>
                      <span
                        className="size-2 rounded-full shrink-0"
                        style={{ background: palette[i % 6] }}
                      />
                      <label className="flex flex-1 items-center gap-3 min-w-0 text-sm">
                        <span className="w-[34%] break-words">{row[0]}</span>
                        <Slider
                          aria-label={row[0]}
                          min={0}
                          step={
                            Number.isInteger(series.values[i]) && Number.isInteger(values[i])
                              ? 1
                              : 0.01
                          }
                          max={ceiling}
                          value={values[i]}
                          aria-valuetext={label(values[i])}
                          onValueChange={(n) => change({ ...edits, [i]: n })}
                          style={{ "--primary": palette[i % 6] } as CSSProperties}
                          className="min-w-0 flex-1 cursor-pointer"
                        />
                      </label>
                      <span className="text-right min-w-14 text-sm font-medium tabular-nums">
                        {label(values[i])}
                      </span>
                    </>
                  ) : (
                    <Button
                      variant="plain"
                      size="none"
                      type="button"
                      onClick={() => setFocus(i)}
                      aria-pressed={i === focus}
                      className="flex items-center w-full gap-3 text-left text-sm p-2 rounded-lg aria-pressed:bg-primary/10"
                    >
                      <span className="text-xs font-medium text-primary">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="min-w-0 flex-1 break-words">{row[0]}</span>
                      {series ? (
                        <>
                          <span className="w-[35%] bg-muted rounded-full">
                            <span
                              className="block rounded-full h-2.5"
                              style={{
                                background: palette[i % 6],
                                width: (100 * values[i]) / Math.max(1, ...values) + "%",
                              }}
                            />
                          </span>
                          <strong>{label(values[i])}</strong>
                        </>
                      ) : (
                        <span className="w-1/2 truncate">{row[1]}</span>
                      )}
                    </Button>
                  )}
                </div>
              ))}
              {!data.budget && (
                <p className="text-sm whitespace-pre-wrap bg-muted/60 rounded-xl px-4 py-3 break-words leading-6">
                  {describe()}
                </p>
              )}
            </div>
            <footer className="border-t flex items-center flex-wrap px-3 py-2 gap-1 empty:hidden">
              {data.budget && !report && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    change({});
                    setLimit(undefined);
                  }}
                >
                  <RotateCcw />
                  Reset
                </Button>
              )}
              {data.budget && !custom?.has("fit") && validLimit && gap < 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  title="Reduce all amounts proportionally to meet the limit"
                  onClick={() => change(Object.fromEntries(fitBudget(values, target).entries()))}
                >
                  Fit to limit
                </Button>
              )}
              {validLimit &&
                actions(
                  output,
                  data.budget
                    ? "Review this adjusted plan."
                    : "Explore this option in more detail.",
                  data.budget ? output : describe(),
                )}
            </footer>
          </section>
        )}
        {data.outro && <MarkdownMessage content={data.outro} />}
      </div>
      {!report && (
        <Button size="xs" variant="ghost" onClick={() => toggle(!original)}>
          <Table2 />
          {original ? "Show interactive view" : "Original text"}
        </Button>
      )}
    </div>
  );
}
