import { useRetainedTurn } from "@/hooks/chat/use-retained-turn";
import { useVisualField, VisualFields } from "./visual-field";
import { useState, useContext, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChefHat,
  ChevronRight,
  MapPinned,
  Scale,
  RotateCcw,
  Eye,
  Copy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { copyText } from "@/lib/clipboard";
import {
  timeOrder,
  ingredient,
  rankOptions,
  markdownTable,
  type VisualTable,
} from "@/lib/chat/visual-table";

type Props = { data: VisualTable; actions: (text: string, question: string) => ReactNode };
const titles = {
  itinerary: ["Timeline", MapPinned],
  recipe: ["Recipe scaler", ChefHat],
  study: ["Study deck", BookOpen],
  decision: ["Decision matrix", Scale],
} as const;
export function TableWorkshop({ data, actions }: Props) {
  const fields = useContext(VisualFields);
  const [version, reset] = useState(0);
  if (!data.tool) return null;
  const [title, Icon] = titles[data.tool];
  const Tool = { itinerary: Itinerary, recipe: Recipe, study: Study, decision: Decision }[
    data.tool
  ];
  return (
    <section
      aria-label={title}
      className="@container overflow-hidden rounded-2xl border bg-card text-foreground shadow-xs"
    >
      <header className="flex items-center gap-2 border-b bg-gradient-to-r from-primary/10 to-transparent px-4 py-3">
        <Icon size={18} className="text-primary" />
        <strong className="text-sm">{title}</strong>
        <Button className="ml-auto" size="xs" variant="ghost" onClick={() => fields ? fields.clear() : reset((n) => n + 1)}>
          <RotateCcw />
          Reset
        </Button>
      </header>
      <Tool
        key={version}
        data={data}
        actions={(text, question) => (
          <footer className="flex flex-wrap items-center gap-1 border-t p-2">
            <CopyTable text={text} key={text} />
            {actions(text, question)}
          </footer>
        )}
      />
    </section>
  );
}

function CopyTable({ text }: { text: string }) {
  const [label, set] = useState("Copy");
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={async () => set((await copyText(text)) ? "Copied" : "Copy failed")}
    >
      <Copy />
      {label}
    </Button>
  );
}

function Itinerary({ data, actions }: Props) {
  const fields = useContext(VisualFields);
  const [rows, edit] = useVisualField("rows", data.rows);
  const [order, reorder] = useVisualField("order", () => rows.map((_, i) => i));
  const [skipped, skip] = useVisualField<number[]>("skipped", []);
  useRetainedTurn(!fields && (rows !== data.rows || skipped.length > 0 || order.some((id, i) => id !== i)));
  const [day, setDay] = useVisualField("day", "");
  const [selected, select] = useVisualField("selected", 0);
  const dayColumn = data.headers.findIndex((h) => /^(day|date|\u65e5\u671f)$/iu.test(h));
  const days = dayColumn < 0 ? [] : [...new Set(data.rows.map((row) => row[dayColumn]))];
  const visible = order.filter((id) => !day || rows[id][dayColumn] === day);
  const active = order.filter((id) => !skipped.includes(id));
  const chronological = timeOrder(
    data.headers,
    rows,
    order,
    visible.filter((id) => !skipped.includes(id)),
  );
  const index = visible.indexOf(selected);
  function move(by: number) {
    const other = visible[index + by];
    if (other === undefined) return;
    reorder(order.map((id) => (id === selected ? other : id === other ? selected : id)));
  }
  const ready = active.length > 0 && active.every((id) => rows[id].every((v) => v.trim()));
  const output = markdownTable(
    data.headers,
    active.map((i) => rows[i]),
  );
  return (
    <>
      <div className="space-y-3 p-4 text-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {days.length > 1 &&
            ["", ...days].map((d) => (
              <Button
                key={d}
                size="xs"
                variant={day === d ? "secondary" : "ghost"}
                aria-pressed={day === d}
                onClick={() => {
                  setDay(d);
                  select(order.find((id) => !d || rows[id][dayColumn] === d)!);
                }}
              >
                {d || "All days"}
              </Button>
            ))}
          <span className="ml-auto text-xs text-muted-foreground">
            {active.length} of {rows.length} included
          </span>
        </div>
        <div className="max-h-72 overflow-y-auto space-y-1">
          {visible.map((id) => (
            <div key={id} className="flex items-center gap-2 pl-1">
              <Checkbox
                aria-label={"Include stop " + (id + 1)}
                checked={!skipped.includes(id)}
                onCheckedChange={(value) =>
                  skip((prev) => (value ? prev.filter((n) => n !== id) : [...prev, id]))
                }
              />
              <Button
                size="none"
                variant="plain"
                aria-label={"Edit stop " + (id + 1)}
                aria-pressed={id === selected}
                className={
                  "flex-1 min-w-0 rounded-xl gap-2 px-3 py-2 text-left aria-pressed:bg-primary/10 hover:bg-muted " +
                  (skipped.includes(id) ? "line-through text-muted-foreground" : "")
                }
                onClick={() => select(id)}
              >
                <span className="shrink-0 max-w-[35%] text-primary font-semibold text-xs tabular-nums break-words">
                  {rows[id]
                    .slice(0, dayColumn === 0 && data.headers.length > 2 ? 2 : 1)
                    .join(" · ")}
                </span>
                <span className="min-w-0 break-words">
                  {rows[id].slice(dayColumn === 0 && data.headers.length > 2 ? 2 : 1).join(" · ")}
                </span>
                <ChevronRight className="ml-auto text-muted-foreground" />
              </Button>
            </div>
          ))}
        </div>
        {chronological.some((id, i) => id !== order[i]) && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-400/10 px-3 py-2 text-xs">
            <span role="status">Some stops start before the previous stop on the same day.</span>
            <Button size="xs" variant="outline" onClick={() => reorder(chronological)}>
              Sort by time
            </Button>
          </div>
        )}
        <div className="rounded-xl bg-muted/60 p-3">
          <div className="flex items-center gap-1 mb-2">
            <b className="mr-auto text-xs">Edit stop {index + 1}</b>
            <Button
              variant="outline"
              size="icon-xs"
              aria-label="Move earlier"
              disabled={index <= 0}
              onClick={() => move(-1)}
            >
              <ArrowUp />
            </Button>
            <Button
              variant="outline"
              size="icon-xs"
              aria-label="Move later"
              disabled={index === visible.length - 1}
              onClick={() => move(1)}
            >
              <ArrowDown />
            </Button>
          </div>
          <div className="grid gap-2 grid-cols-[minmax(74px,1fr)_2fr]">
            {data.headers.map((h, c) =>
              c === dayColumn ? null : (
                <label key={c} className="min-w-0 break-words text-xs text-muted-foreground">
                  {h}
                  <Input
                    className="mt-1 rounded-lg h-9 bg-card"
                    aria-label={"Edit " + h}
                    maxLength={180}
                    value={rows[selected][c]}
                    onChange={(e) =>
                      edit(
                        rows.map((r, id) =>
                          id === selected
                            ? r.map((value, n) => (n === c ? e.target.value : value))
                            : r,
                        ),
                      )
                    }
                  />
                </label>
              ),
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            Order and times can be edited separately. Changes stay in this view.
          </p>
        </div>
      </div>
      {ready ? (
        actions(output, "Review the timing of this itinerary and flag any conflicts.")
      ) : (
        <p role="status" className="p-3 text-xs">
          Include at least one stop and complete its fields.
        </p>
      )}
    </>
  );
}

function Recipe({ data, actions }: Props) {
  const [scale, change] = useVisualField("scale", 1);
  const [done, mark] = useVisualField<number[]>("done", []);
  const rows = data.rows.map((row) => {
    const item = ingredient(row[1])!;
    const number = (item.quantity * scale).toLocaleString("en-US", {
      maximumSignificantDigits: 5,
      useGrouping: false,
    });
    return [
      row[0],
      scale === 1 ? row[1] : number + (item.unit ? " " + item.unit : ""),
      ...row.slice(2),
    ];
  });
  return (
    <>
      <div className="space-y-4 p-4">
        <div className="flex items-baseline gap-2">
          <strong className="text-2xl tabular-nums">{scale}×</strong>
          <span className="text-xs text-muted-foreground">original quantities</span>
          <span className="ml-auto text-xs">
            {done.length}/{rows.length} ready
          </span>
        </div>
        <div className="flex gap-3 items-center text-xs text-muted-foreground">
          <span>¼×</span>
          <Slider
            className="flex-1"
            aria-label="Recipe multiplier"
            min={0.25}
            max={4}
            step={0.25}
            value={scale}
            onValueChange={(n) => {
              change(n);
              mark([]);
            }}
          />
          <span>4×</span>
        </div>
        <div className="divide-y max-h-72 overflow-auto">
          {rows.map((row, i) => (
            <div key={i} className="flex items-center gap-3 py-2 text-sm">
              <Checkbox
                aria-label={"Prepared " + row[0]}
                checked={done.includes(i)}
                onCheckedChange={(checked) =>
                  mark((prev) => (checked ? [...prev, i] : prev.filter((n) => n !== i)))
                }
              />
              <span
                className={
                  "min-w-0 flex-1 break-words " +
                  (done.includes(i) ? "line-through text-muted-foreground" : "")
                }
              >
                {row[0]}
              </span>
              <b className="text-primary max-w-[50%] break-words tabular-nums">
                {row.slice(1).join(" ")}
              </b>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Only ingredient amounts scale. Changing the batch size clears checkmarks.
        </p>
      </div>
      {actions(
        "Batch size · " + scale + "×\n\n" + markdownTable(data.headers, rows),
        "Adapt the preparation steps to this batch size.",
      )}
    </>
  );
}

function Study({ data, actions }: Props) {
  const [ids, setIds] = useVisualField("ids", () => data.rows.map((_, i) => i));
  const [index, advance] = useVisualField("index", 0);
  const [revealed, reveal] = useVisualField("revealed", false);
  const [repeat, save] = useVisualField<number[]>("repeat", []);
  const finished = index >= ids.length;
  const card = data.rows[ids[index]];
  function next(again: boolean) {
    if (again) save([...repeat, ids[index]]);
    advance(index + 1);
    reveal(false);
  }
  const selected = finished ? (repeat.length ? repeat : ids) : [ids[index]];
  return (
    <>
      <div className="p-4 space-y-4 text-sm">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Round progress</span>
          <span className="ml-auto tabular-nums">
            {index} / {ids.length}
          </span>
        </div>
        <div className="flex gap-1">
          {ids.map((id, i) => (
            <span
              key={id}
              className={
                "flex-1 h-1 rounded-full " +
                (i >= index ? "bg-muted" : repeat.includes(id) ? "bg-amber-500" : "bg-teal-500")
              }
            />
          ))}
        </div>
        <div
          aria-live="polite"
          className="min-h-36 flex flex-col justify-center rounded-xl bg-gradient-to-br from-teal-500/10 via-muted/40 to-primary/10 text-center p-5"
        >
          {finished ? (
            <>
              <strong className="text-xl">Round complete</strong>
              <p className="mt-2">
                {ids.length - repeat.length} remembered · {repeat.length} to review
              </p>
            </>
          ) : (
            <>
              <span className="text-xs font-medium text-muted-foreground">
                {data.headers[0]} · {index + 1}
              </span>
              <strong className="text-xl my-2 break-words">{card[0]}</strong>
              {revealed && (
                <p className="mt-2 break-words border-t pt-3 leading-relaxed">{card[1]}</p>
              )}
            </>
          )}
        </div>
        <div className="flex justify-center gap-2">
          {finished ? (
            <Button
              size="sm"
              onClick={() => {
                setIds(repeat.length ? repeat : data.rows.map((_, i) => i));
                advance(0);
                save([]);
              }}
            >
              {repeat.length ? "Review missed cards" : "Practice again"}
            </Button>
          ) : revealed ? (
            <>
              <Button size="sm" variant="outline" onClick={() => next(true)}>
                <RotateCcw />
                Review again
              </Button>
              <Button size="sm" onClick={() => next(false)}>
                <Check />
                Got it
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => reveal(true)}>
              <Eye />
              Reveal answer
            </Button>
          )}
        </div>
      </div>
      {actions(
        markdownTable(
          data.headers,
          selected.map((i) => data.rows[i]),
        ),
        "Give me another practice question on this material.",
      )}
    </>
  );
}

function Decision({ data, actions }: Props) {
  const [criteria, update] = useVisualField("criteria", () =>
    data.series.map((s) => ({
      weight: 5,
      lower:
        /price|cost|latency|duration|travel time|expense|delay|\u4ef7\u683c|\u6210\u672c|\u5ef6\u8fdf/iu.test(
          data.headers[s.column],
        ),
    })),
  );
  const ranks = rankOptions(data.series, criteria);
  const output =
    markdownTable(data.headers, data.rows) +
    "\n\nPreferences\n" +
    criteria
      .map(
        (c, i) =>
          data.headers[data.series[i].column] +
          " · " +
          (c.lower ? "lower" : "higher") +
          " · weight " +
          c.weight,
      )
      .join("\n") +
    "\n\nRelative scores\n" +
    ranks.map((r) => data.rows[r.i][0] + " · " + r.score + "/100").join("\n");
  return (
    <>
      <div className="space-y-3 p-4 text-sm">
        <div className="space-y-3">
          {criteria.map((c, i) => {
            const label = data.headers[data.series[i].column];
            return (
              <div className="flex items-center gap-3" key={i}>
                <div className="w-1/3 min-w-0 text-xs font-medium break-words">{label}</div>
                <Slider
                  aria-label={label + " weight"}
                  className="flex-1 min-w-0"
                  value={c.weight}
                  min={0}
                  max={10}
                  onValueChange={(weight) =>
                    update(criteria.map((v, n) => (n === i ? { ...v, weight } : v)))
                  }
                />
                <span className="w-4 tabular-nums text-xs">{c.weight}</span>
                <Button
                  size="xs"
                  variant="outline"
                  aria-label={"Prefer " + (c.lower ? "higher " : "lower ") + label}
                  onClick={() =>
                    update(criteria.map((v, n) => (n === i ? { ...v, lower: !c.lower } : v)))
                  }
                >
                  {c.lower ? <ArrowDown /> : <ArrowUp />}
                  {c.lower ? "Lower" : "Higher"}
                </Button>
              </div>
            );
          })}
        </div>
        <div className="max-h-72 overflow-auto space-y-2 border-t pt-3">
          {ranks.map(({ i, score }) => (
            <div className="space-y-1.5 rounded-lg px-1 py-1" key={i}>
              <div className="flex gap-2 justify-between">
                <b className="min-w-0 break-words">{data.rows[i][0]}</b>
                <span className="font-medium text-primary tabular-nums">{score}/100</span>
              </div>
              <div className="h-2 rounded-full bg-muted">
                <div
                  className="rounded-full h-full bg-gradient-to-r from-teal-500 to-primary"
                  style={{ width: score + "%" }}
                />
              </div>
              <p className="text-xs text-muted-foreground break-words">
                {data.rows[i]
                  .slice(1)
                  .map((cell, c) => data.headers[c + 1] + " " + cell)
                  .join(" · ")}
              </p>
            </div>
          ))}
        </div>
        <p role="status" className="text-xs text-muted-foreground">
          {ranks.length
            ? "Relative to this set. Each numeric range is scaled from 0 to 100 and weighted. Equal values and text are ignored."
            : "Give a varying metric some weight to compare options."}
        </p>
      </div>
      {!!ranks.length && actions(output, "Check the trade-offs in this weighted comparison.")}
    </>
  );
}
