import { FrontSelect } from "@/components/ui/front-select";
import { Textarea } from "@/components/ui/textarea";
import { useMemo, useState } from "react";
import { modelMetadataForTarget } from "@/components/providers/model-selection";
import { Button } from "@/components/ui/button";
import { useActiveChat } from "./StudioContext";
import {
  compactHistory,
  repeatedMessages,
  condense,
  rates,
  tokens,
  type Mode,
  type Part,
} from "@/lib/chat/context-budget";
import { hasComposerCard } from "@/lib/chat/interactive-context";

export function DraftEstimate({ body }: { body: string }) {
  const w = useActiveChat();
  if (!w) return null;
  const count = tokens(body);
  const estimates = w.activeModelSet.map((target) => {
    const rate =
      rates(target.providerId, target.modelId)[0] ??
      modelMetadataForTarget(w.catalogs, target)?.input_price_per_million;
    return (
      target.modelId +
      " · " +
      (rate === undefined ? "No price" : "$" + ((rate * count) / 1e6).toFixed(5))
    );
  });
  return (
    <span
      className="hidden @min-[580px]:inline text-xs text-muted-foreground tabular-nums"
      title={["Draft only · estimated input cost", ...estimates].join("\n")}
    >
      ~{count.toLocaleString()} tokens
    </span>
  );
}

export function SmartContext({
  messages,
  selection,
  id,
  body,
  close,
}: {
  messages: Part[];
  selection?: string[];
  body: string;
  id: string;
  close: () => void;
}) {
  const w = useActiveChat();
  const [expanded, expand] = useState(false);
  const [override, setOverride] = useState<string>();
  const [modes, change] = useState<Mode[]>([]);
  const view = w?.conversationView;
  const history = useMemo(
    () => (view?.id === id ? compactHistory(view, messages, selection) : []),
    [view, id, messages, selection],
  );
  const duplicate = useMemo(() => repeatedMessages(history, modes), [history, modes]);
  const parts = useMemo(() => messages.map((m) => tokens(m.content)), [messages]);
  if (!w || !w.activeModelSet?.length || view?.id !== id || !messages.length) return null;
  const total = parts.reduce((a, b) => a + b, 0);
  const next = expanded ? (override ?? condense(history, modes, body)) : "";
  const draft = tokens(next);
  const excess = Array.from(next).length - 240000;
  const eligible =
    history.length > 0 &&
    messages.at(-1)?.role === "user" &&
    !view.project_id &&
    !view.debate_id &&
    !w.attachmentDraft.attachments.length &&
    !hasComposerCard(id) &&
    messages.at(-1)?.content.trim() === body.trim();
  const colors = ["bg-teal-500", "bg-indigo-400", "bg-amber-400"];
  const breakdown = [
    tokens(body),
    messages
      .slice(0, -1)
      .reduce((n, m, i) => n + (m.role === "user" || m.role === "assistant" ? parts[i] : 0), 0),
  ];
  breakdown.push(Math.max(0, total - breakdown[0] - breakdown[1]));
  return (
    <section className="shrink-0 space-y-3 rounded-2xl border bg-card p-4 text-xs">
      <div className="flex items-center gap-2">
        <strong className="text-base mr-auto">Input estimate</strong>
        <span className="text-base font-medium tabular-nums">~{total.toLocaleString()} tokens</span>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted">
        {breakdown.map((v, i) => (
          <span key={i} className={colors[i]} style={{ flexGrow: v }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {breakdown.map(
          (n, i) =>
            n > 0 && (
              <span className="flex gap-1.5 items-center" key={i}>
                <span className={"size-2 rounded-full " + colors[i]} />
                {["Draft", "History", "Other context"][i]} · {n.toLocaleString()}
              </span>
            ),
        )}
      </div>
      {w.activeModelSet.map((t) => {
        const meta = modelMetadataForTarget(w.catalogs, t);
        const rate = rates(t.providerId, t.modelId)[0] ?? meta?.input_price_per_million;
        const limit = meta?.context_length ?? (t.providerId === "cove-local" ? 4096 : 0);
        return (
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"
            key={JSON.stringify(t)}
          >
            <strong>{t.modelId}</strong>
            <span
              className={
                limit && total >= limit * 0.8 ? "text-destructive" : "text-muted-foreground"
              }
            >
              {limit
                ? Math.ceil((total / limit) * 100) + "% of " + limit.toLocaleString() + " · "
                : ""}
              {rate === undefined ? "Price unavailable" : "~$" + ((total * rate) / 1e6).toFixed(5)}
            </span>
          </div>
        );
      })}
      <p className="text-muted-foreground">
        Approximate text only. Formatting, tools, images and reply tokens may add to usage.
      </p>
      {eligible && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span>
              {duplicate.filter(Boolean).length
                ? "Repeated messages · " + duplicate.filter(Boolean).length
                : "Keep this chat intact"}
            </span>
            <Button size="sm" variant="outline" onClick={() => expand(!expanded)}>
              {expanded ? "Back to original" : "Compact history"}
            </Button>
          </div>
          {expanded && (
            <>
              <p>
                Only questions and answers transfer. Source text and system instructions are
                omitted. Answers can still quote sources. Shorten keeps the beginning and end. Pin
                keeps the full message in the new draft.
              </p>
              <div className="flex items-center justify-between gap-2">
                {override !== undefined ? (
                  <>
                    <span>Editing text directly locks message choices.</span>
                    <Button size="xs" variant="outline" onClick={() => setOverride(undefined)}>
                      Discard text edits
                    </Button>
                  </>
                ) : (
                  <>
                    <span>
                      {modes.filter((v) => v === "pin").length} pinned ·{" "}
                      {modes.filter((v) => v === "skip").length} excluded
                    </span>
                    {duplicate.some((v, i) => v && !modes[i]) && (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          const updated = modes.slice();
                          duplicate.forEach((repeat, i) => {
                            if (repeat && !updated[i]) updated[i] = "skip";
                          });
                          change(updated);
                        }}
                      >
                        Exclude repeats
                      </Button>
                    )}
                  </>
                )}
              </div>
              <div className="max-h-48 overflow-auto divide-y">
                {history.map((m, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-2 py-1.5"
                  >
                    <span className="truncate" title={m.content}>
                      <b className="capitalize">{m.role}</b>{" "}
                      {duplicate[i] && <span className="text-primary">· Repeated </span>}·{" "}
                      {m.content.slice(0, 100)}
                    </span>
                    <FrontSelect
                      ariaLabel={"Message " + (i + 1)}
                      className="shrink-0 text-xs w-28 h-8"
                      value={modes[i] ?? "short"}
                      disabled={override !== undefined}
                      onValueChange={(value) => {
                        const a = modes.slice();
                        a[i] = value as Mode;
                        change(a);
                      }}
                      options={[
                        { value: "short", label: "Shorten" },
                        { value: "pin", label: "Pin" },
                        { value: "skip", label: "Exclude" },
                      ]}
                    />
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap justify-between gap-1">
                <strong>Editable preview</strong>~{breakdown[0] + breakdown[1]} → {draft} tokens ·
                excludes system instructions
              </div>
              <Textarea
                aria-label="Compact draft"
                className="h-32 w-full resize-y rounded-lg bg-muted p-3 leading-relaxed"
                value={next}
                onChange={(e) => setOverride(e.target.value)}
              />
              {excess > 0 && (
                <p role="alert" className="text-destructive">
                  Shorten the preview by {excess.toLocaleString()} characters to start a new draft.
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    change([]);
                    setOverride(undefined);
                  }}
                >
                  Reset
                </Button>
                <Button
                  size="sm"
                  disabled={
                    !next.trim() || w.isSending || w.isNavigating || w.draft !== body || excess > 0
                  }
                  onClick={() => {
                    close();
                    void w.handleCreateConversation(undefined, next);
                  }}
                >
                  Start new draft
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
