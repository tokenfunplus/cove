import { QualityStudy } from "./QualityStudy";
import { FrontSelect } from "@/components/ui/front-select";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChartNoAxesCombined } from "lucide-react";
import { getUsageReport } from "@/api/chat-library";
import { modelRates } from "@/lib/chat/context-budget";
import { useStudio, useActiveChat } from "./StudioContext";

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
export const price = (n: number) => (n > 0 && n < 0.0001 ? "<$0.0001" : "$" + n.toFixed(4));
export function Insights() {
  const w = useActiveChat()!;
  const studio = useStudio();
  const [day, setDay] = useState<number>();
  const [ref, setRef] = useState("");
  const report = useQuery({
    queryKey: ["studio", "insights"],
    queryFn: getUsageReport,
    retry: false,
    gcTime: 0,
  });
  if (!report.data)
    return (
      <p role="status">
        {report.isError ? "Could not load usage. Reopen to try again." : "Loading usage…"}
      </p>
    );
  const { days, models, today } = report.data;
  const last = sum(days.slice(-7)),
    prior = sum(days.slice(-14, -7)),
    total = sum(days);
  const rows = models.map((m) => {
    const p = w.catalogs[m.provider]?.metadata?.[m.model];
    const [input, output] = modelRates(m.provider, m.model, p);
    const local = m.provider === "cove-local";
    const cost =
      input !== undefined && output !== undefined
        ? (i: number, o: number) => (input * i + output * o) / 1e6
        : undefined;
    return {
      ...m,
      rateKey: JSON.stringify([m.provider, m.model]),
      local,
      cost,
      providerName:
        w.providerProfiles.find((v) => v.id === m.provider)?.name ?? "Previous provider",
    };
  });
  const local = rows.filter((r) => r.local && r.metered);
  const priced = rows.filter((r) => !r.local && r.cost);
  const reference = priced.find((r) => r.rateKey === ref);
  const selected = day ?? days.length - 1;
  const covered = sum(priced.map((r) => r.metered));
  const date = (index: number) => {
    const d = new Date(today + "T12:00:00");
    d.setDate(d.getDate() + index - days.length + 1);
    return d.toLocaleDateString("en", { day: "numeric", month: "short" });
  };
  const label = (i: number) => date(i) + " · " + days[i] + (days[i] === 1 ? " reply" : " replies");
  const max = Math.max(1, ...days);
  const metered = sum(rows.map((r) => r.metered));
  return (
    <div className="space-y-4 overflow-y-auto text-xs tabular-nums">
      <div className="flex items-center gap-2">
        <ChartNoAxesCombined className="text-primary" size={18} />
        <strong className="text-base">Personal insights</strong>
        <span className="ml-auto text-muted-foreground">12 weeks · On this Mac</span>
      </div>
      {studio && <Button size="xs" variant="outline" onClick={() => studio.open("arena", { byTask: true })}>View personal picks by task</Button>}
      <div className="grid grid-cols-3 gap-2">
        {[
          ["Replies", total.toLocaleString()],
          ["Tokens", metered ? sum(rows.map((r) => r.input + r.output)).toLocaleString() : "—"],
          ["Est. cost", covered ? price(sum(priced.map((r) => r.cost!(r.input, r.output)))) : "—"],
        ].map(([label, value]) => (
          <div className="rounded-2xl border bg-muted/40 p-3" key={label}>
            <div className="text-muted-foreground">{label}</div>
            <strong className="block mt-1 text-lg break-words">{value}</strong>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border p-4">
        <figure className="w-64 max-w-full mx-auto">
          <div
            className="grid grid-flow-col grid-rows-7 gap-[3px]"
            role="group"
            aria-label="Daily replies"
          >
            {days.map((count, i) => (
              <Button
                size="none"
                variant="plain"
                aria-label={label(i)}
                title={label(i)}
                aria-pressed={i === selected}
                tabIndex={i === selected ? 0 : -1}
                onClick={() => setDay(i)}
                onFocus={() => setDay(i)}
                onKeyDown={(e) => {
                  const to: Record<string, number> = {
                    ArrowRight: i + 7,
                    ArrowLeft: i - 7,
                    ArrowUp: i - 1,
                    ArrowDown: i + 1,
                    Home: 0,
                    End: days.length - 1,
                  };
                  if (to[e.key] === undefined) return;
                  e.preventDefault();
                  const target = Math.min(days.length - 1, Math.max(0, to[e.key]));
                  (e.currentTarget.parentElement?.children[target] as HTMLElement)?.focus();
                }}
                key={i}
                className={
                  "aspect-square w-full rounded-[3px] aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-1 aria-pressed:ring-offset-background " +
                  (count ? "bg-teal-600 dark:bg-teal-400" : "bg-muted")
                }
                style={{
                  opacity: count && i !== selected ? 0.3 + 0.7 * Math.sqrt(count / max) : 1,
                }}
              />
            ))}
          </div>
          <figcaption className="flex justify-between text-muted-foreground mt-2">
            <span>{date(0)}</span>
            <strong className="text-primary" aria-live="polite">
              {label(selected)}
            </strong>
            <span>{date(days.length - 1)}</span>
          </figcaption>
        </figure>
        <div className="min-w-40 flex-1 space-y-1.5">
          <strong className="text-sm">Last 7 days</strong>
          <p>
            Replies · {last} &nbsp; Active days · {days.slice(-7).filter(Boolean).length}
          </p>
          <p className="text-muted-foreground">Previous week · {prior}</p>
          {rows.length > 0 && (
            <p className="pt-2 text-primary break-words">
              Most used over 12 weeks · {rows[0].model}
            </p>
          )}
        </div>
      </div>
      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-right whitespace-nowrap">
            <thead>
              <tr className="text-muted-foreground">
                <th className="text-left">Model</th>
                <th>Replies</th>
                <th>First token</th>
                <th>Tokens/s</th>
                <th>Input / output</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr className="border-b" key={JSON.stringify([r.provider, r.model])}>
                  <td className="py-2 text-left max-w-48 whitespace-normal break-words">
                    <strong>{r.model}</strong>
                    <span className="block text-muted-foreground">{r.providerName}</span>
                  </td>
                  <td>{r.replies}</td>
                  <td>{r.timed ? (r.first_ms / r.timed / 1000).toFixed(2) + " s" : "—"}</td>
                  <td>
                    {r.output_ms ? ((1000 * r.streamed_tokens) / r.output_ms).toFixed(1) : "—"}
                  </td>
                  <td>
                    {r.metered ? r.input.toLocaleString() + " / " + r.output.toLocaleString() : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No completed replies in the past 12 weeks.</p>
      )}
      {!!local.length && !!priced.length && (
        <div className="block">
          Compare local tokens with{" "}
          <FrontSelect
            ariaLabel="Reference model"
            placeholder="Choose a rate"
            value={reference?.rateKey ?? ""}
            onValueChange={setRef}
            options={priced.map((r) => ({
              value: r.rateKey,
              label: r.providerName + " / " + r.model,
            }))}
          />
          {reference && (
            <span className="block mt-2">
              Estimated API spend avoided ·{" "}
              {price(sum(local.map((r) => reference.cost!(r.input, r.output))))} at current rates,
              excluding hardware and power.
              <Button variant="ghost" size="xs" onClick={() => setRef("")}>
                Clear rate
              </Button>
            </span>
          )}
        </div>
      )}
      <QualityStudy />
      <p className="text-muted-foreground leading-relaxed">
        Completed attempts in saved chats, excluding inherited branch copies. Token coverage ·{" "}
        {metered}/{total}. Current price coverage · {covered}/{total}. Missing data is shown as —.
      </p>
    </div>
  );
}
