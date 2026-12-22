import { useState, type ReactNode } from "react";
import type { TableNode } from "@cove/api-contract";
import { Button } from "@/components/ui/button";
import { Disclosure, DisclosureTrigger, DisclosureContent } from "@/components/ui/disclosure";
import { ChartNoAxesCombined } from "lucide-react";
import type { VisualTable } from "@/lib/chat/visual-table";
import type { Edits } from "@/lib/chat/visual-runtime";
import { palette } from "./InteractiveTable";

const names = {
  line: "Line chart",
  radar: "Radar",
  heatmap: "Heat map",
  scatter: "Scatter plot",
  sankey: "Sankey",
};
const color = (i: number) => palette[i % palette.length];
const clip = (s: string, n = 10) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
type ChartProps = {
  node: TableNode;
  data: VisualTable;
  edit?: Edits;
  change: (value: Edits) => void;
  min?: number;
  report: (text: string) => ReactNode;
};

export function VisualChart({ node, data, edit, change, min, report }: ChartProps) {
  const [hover, point] = useState<number>();
  const kind = node.kind!;
  const { headers, rows, series } = data;
  const candidates =
    kind === "scatter" ? series.slice(1) : kind === "sankey" ? series.slice(-1) : series;
  const visible = candidates.filter((s) => !edit?.hidden?.includes(s.column));
  const indices = rows
    .map((_, i) => i)
    .filter((i) => min === undefined || candidates[0].values[i] >= min);
  const focus =
    hover !== undefined && indices.includes(hover)
      ? hover
      : indices.includes(edit?.focus ?? -1)
        ? edit!.focus!
        : indices[0];
  const max = Math.max(1, ...visible.flatMap((s) => indices.map((i) => s.values[i])));
  const describe = (i: number) =>
    [
      rows[i][0],
      ...headers
        .slice(1)
        .flatMap((h, j) => (edit?.hidden?.includes(j + 1) ? [] : [h + " " + rows[i][j + 1]])),
    ].join(" · ");
  const event = (i: number) => ({
    onMouseEnter: () => point(i),
    onClick: () => change({ focus: i }),
  });
  const left = 54;
  const span = 498;
  const x = (i: number) =>
    left +
    span *
      (kind === "scatter"
        ? series[0].values[i] / Math.max(1, ...series[0].values)
        : indices.length === 1
          ? 0.5
          : indices.indexOf(i) / (indices.length - 1));
  const y = (v: number) => 215 - (190 * v) / max;
  function cartesian() {
    return (
      <svg
        viewBox="0 0 592 255"
        className="w-full text-[17px] @min-[480px]:text-[12px] fill-muted-foreground"
        aria-hidden="true"
      >
        {[0, 1, 2, 3, 4].map((t) => (
          <g key={t}>
            <line
              x1={left}
              x2={left + span}
              y1={y((max * t) / 4)}
              y2={y((max * t) / 4)}
              stroke="currentColor"
              opacity=".11"
              strokeDasharray={t ? "3 4" : undefined}
            />
            <text x={left - 8} y={y((max * t) / 4) + 4} textAnchor="end">
              {Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(
                (max * t) / 4,
              )}
            </text>
            {kind === "scatter" && (
              <text x={left + (span * t) / 4} y={234} textAnchor="middle">
                {fmt((Math.max(1, ...series[0].values) * t) / 4)}
              </text>
            )}
          </g>
        ))}
        {kind === "scatter" ? (
          <text x={302} y={254} textAnchor="middle">
            {clip(headers[1], 40)}
          </text>
        ) : (
          indices.map(
            (i, j) =>
              j % Math.ceil(indices.length / 7) === 0 && (
                <text key={i} x={x(i)} y={239} textAnchor="middle">
                  {clip(rows[i][0], 8)}
                </text>
              ),
          )
        )}
        <line
          x1={x(focus)}
          y1={14}
          x2={x(focus)}
          y2={216}
          stroke="currentColor"
          opacity=".3"
          strokeDasharray="4 4"
        />
        {visible.map((s) => (
          <g key={s.column} fill={color(s.column - 1)}>
            {kind === "line" && (
              <polyline
                pathLength="1"
                points={indices.map((i) => x(i) + "," + y(s.values[i])).join(" ")}
                fill="none"
                stroke={color(s.column - 1)}
                strokeWidth="3"
                strokeLinejoin="round"
              />
            )}
            {indices.map((i) => (
              <g key={i} {...event(i)} className="cursor-pointer">
                <circle
                  cx={x(i)}
                  cy={y(s.values[i])}
                  r={i === focus ? 11 : 10}
                  opacity={i === focus ? 0.18 : 0}
                />
                <circle
                  cx={x(i)}
                  cy={y(s.values[i])}
                  r={i === focus ? 6 : kind === "line" ? 3.8 : 5}
                  className="stroke-card"
                  strokeWidth="1.6"
                />
              </g>
            ))}
          </g>
        ))}
      </svg>
    );
  }
  function radar() {
    const xy = (i: number, f: number) => {
      const a = (2 * Math.PI * indices.indexOf(i)) / indices.length;
      return [285 + f * 112 * Math.sin(a), 152 - f * 112 * Math.cos(a)];
    };
    return (
      <svg
        viewBox="0 0 570 310"
        aria-hidden="true"
        className="w-full text-[12px] fill-muted-foreground"
      >
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <polygon
            key={f}
            fill="none"
            stroke="currentColor"
            opacity=".14"
            points={indices.map((i) => xy(i, f).join(",")).join(" ")}
          />
        ))}
        {indices.map((i) => {
          const [x, y] = xy(i, 1.23);
          return (
            <text
              key={i}
              x={x}
              y={y + 4}
              textAnchor={Math.abs(x - 285) < 1 ? "middle" : x < 285 ? "end" : "start"}
              {...event(i)}
            >
              {clip(rows[i][0], 12)}
            </text>
          );
        })}
        {visible.map((s) => (
          <g key={s.column} fill={color(s.column - 1)}>
            <polygon
              points={indices.map((i) => xy(i, s.values[i] / max).join(",")).join(" ")}
              fillOpacity=".12"
              stroke={color(s.column - 1)}
              strokeWidth="2.5"
            />
            {indices.map((i) => {
              const [cx, cy] = xy(i, s.values[i] / max);
              return <circle key={i} cx={cx} cy={cy} r={i === focus ? 6 : 4} {...event(i)} />;
            })}
          </g>
        ))}
        <text x={14} y={297}>
          0 – {fmt(max)}
        </text>
      </svg>
    );
  }
  function heatmap() {
    return (
      <div className="overflow-x-auto">
        <div
          className="grid items-center gap-1.5 text-xs"
          style={{
            gridTemplateColumns:
              "minmax(72px,1.5fr) repeat(" + visible.length + ",minmax(60px,1fr))",
          }}
        >
          <span />
          {visible.map((s) => (
            <span key={s.column} className="text-center truncate">
              {headers[s.column]}
            </span>
          ))}
          {indices.flatMap((i) => [
            <span key={"h" + i} className="truncate">
              {rows[i][0]}
            </span>,
            ...visible.map((s) => (
              <Button
                key={i + "-" + s.column}
                size="sm"
                variant="plain"
                {...event(i)}
                aria-label={rows[i][0] + " " + headers[s.column] + " " + s.values[i]}
                className="min-w-0 overflow-hidden rounded-lg tabular-nums"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--primary) " +
                    (5 + Math.round((35 * s.values[i]) / max)) +
                    "%, var(--card))",
                }}
              >
                {fmt(s.values[i])}
              </Button>
            )),
          ])}
        </div>
      </div>
    );
  }
  return (
    <section
      aria-label={names[kind]}
      className="@container min-w-0 space-y-3 rounded-2xl border bg-card p-4 shadow-xs"
    >
      <header className="flex flex-wrap items-center gap-2 text-sm">
        <ChartNoAxesCombined className="size-4 text-primary" />
        <strong>{names[kind]}</strong>
        <span className="ml-auto text-xs text-muted-foreground">
          {min !== undefined ? headers[candidates[0].column] + " ≥ " + min + " · " : ""}
          {indices.length} of {rows.length}
        </span>
      </header>
      <div className="flex flex-wrap gap-2">
        {candidates.map((s) => {
          const hidden = edit?.hidden ?? [];
          const on = !hidden.includes(s.column);
          return (
            <Button
              key={s.column}
              size="xs"
              variant="outline"
              disabled={on && visible.length === 1}
              aria-pressed={on}
              onClick={() =>
                change({
                  hidden: on ? [...hidden, s.column] : hidden.filter((c) => c !== s.column),
                })
              }
              className="max-w-full gap-1.5 disabled:opacity-100 aria-[pressed=false]:opacity-50"
            >
              <span className="size-2 rounded-full" style={{ background: color(s.column - 1) }} />
              <span className="truncate">{headers[s.column]}</span>
            </Button>
          );
        })}
      </div>
      {indices.length > 0 && report(indices.map(describe).join("\n"))}
      {indices.length < (kind === "radar" ? 3 : 1) ? (
        <p role="status" className="p-4 text-sm">
          Lower the filter to show more data.
        </p>
      ) : (
        <>
          <div data-plot onMouseLeave={() => point(undefined)}>
            {kind === "radar" ? (
              radar()
            ) : kind === "heatmap" ? (
              heatmap()
            ) : kind === "sankey" ? (
              <FlowBands
                rows={rows}
                indices={indices}
                values={candidates[0].values}
                focus={focus}
                event={event}
              />
            ) : (
              cartesian()
            )}
          </div>
          <p className="rounded-xl bg-muted/70 px-3 py-2 text-xs font-medium tabular-nums">
            {describe(focus)}
          </p>
          <Disclosure>
            <DisclosureTrigger className="text-xs font-medium text-muted-foreground">
              Explore data
            </DisclosureTrigger>
            <DisclosureContent className="mt-2 space-y-1">
              {indices.map((i) => (
                <Button
                  key={i}
                  onFocus={() => point(i)}
                  onBlur={() => point(undefined)}
                  {...event(i)}
                  variant="plain"
                  size="sm"
                  aria-pressed={focus === i}
                  className="w-full h-auto whitespace-normal justify-start text-left text-xs aria-pressed:bg-muted"
                >
                  {describe(i)}
                </Button>
              ))}
            </DisclosureContent>
          </Disclosure>
        </>
      )}
    </section>
  );
}

// A two-stage Sankey uses a shared scale across both partitions and
// independent cursors for incoming and outgoing bands at each node.
function FlowBands({
  rows,
  indices,
  values,
  focus,
  event,
}: {
  rows: string[][];
  indices: number[];
  values: number[];
  focus: number;
  event: (i: number) => { onClick: () => void; onMouseEnter: () => void };
}) {
  const names = [0, 1].map((c) => Array.from(new Set(indices.map((i) => rows[i][c]))));
  const count = Math.max(...names.map((a) => a.length));
  const h = Math.max(240, count * 30);
  const scale = (h - 18 * (count - 1)) / indices.reduce((sum, i) => sum + values[i], 0);
  const sides = names.map((list, c) => {
    let top = 10 + 9 * (count - list.length);
    return list.map((label, j) => {
      const size = indices.reduce(
        (sum, i) => sum + (rows[i][c] === label ? values[i] * scale : 0),
        0,
      );
      const node = { label, size, top, cursor: top, fill: color(j + c + 1), x: c ? 464 : 125 };
      top += size + 18;
      return node;
    });
  });
  return (
    <svg
      viewBox={"0 0 600 " + (h + 20)}
      aria-hidden="true"
      className="w-full fill-foreground text-[12px]"
    >
      {indices.map((i) => {
        const [a, b] = sides.map((side, c) => side.find((n) => n.label === rows[i][c])!);
        const size = values[i] * scale;
        const y1 = a.cursor + size / 2,
          y2 = b.cursor + size / 2;
        a.cursor += size;
        b.cursor += size;
        return (
          <path
            key={i}
            d={"M135 " + y1 + " C300 " + y1 + " 300 " + y2 + " 464 " + y2}
            fill="none"
            stroke={a.fill}
            opacity={i === focus ? 0.82 : 0.32}
            strokeWidth={size}
            {...event(i)}
          />
        );
      })}
      {sides.map((list, c) =>
        list.map((n) => (
          <g key={c + n.label}>
            <rect x={n.x} y={n.top} width="11" height={n.size} rx="3" fill={n.fill} />
            <text x={c ? 483 : 116} y={n.top + n.size / 2 + 4} textAnchor={c ? "start" : "end"}>
              {clip(n.label, 11)}
            </text>
          </g>
        )),
      )}
    </svg>
  );
}
