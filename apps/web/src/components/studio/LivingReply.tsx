import { useHistoryReview } from "@/api/hooks/useHistoryPages";
import { useRetainedTurn } from "@/hooks/chat/use-retained-turn";
import { useId, useLayoutEffect, useMemo, useState, useRef } from "react";
import { keepPreviousData, useQuery, useQueries } from "@tanstack/react-query";
import {
  cardBlock,
  parseCardJSON,
  type ConversationView,
  type VisualResult,
} from "@cove/api-contract";
import { History, Undo2, GitCompareArrows } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FrontSelect } from "@/components/ui/front-select";
import { visualStorage } from "@/api/visual-storage";
import { restoreFrame } from "./visual-restore";
import { loadVisualReply } from "@/api/interactive";
import { prepareVisual, visualText } from "@/lib/chat/visual-runtime";
import type { AnswerSource } from "../chat/AnswerActions";
import { useActiveChat } from "./StudioContext";
import { VisualBoard, type VisualDraft } from "./VisualReply";
import { setInteractiveDraftDirty } from "@/lib/chat/interactive-drafts";

type Doc = VisualResult["visual"];
type Candidate = { id: string; source: AnswerSource };
const cache = new WeakMap<ConversationView, Map<string, Candidate[]>>();
// The raw marker is only an index hint. Every candidate must independently
// materialize and match the server-validated thread in this conversation.
export function visualThreads(view: ConversationView) {
  const prior = cache.get(view);
  if (prior) return prior;
  const result = new Map<string, Candidate[]>();
  const messages = new Map(view.messages.map((m) => [m.id, m]));
  for (const b of view.generation_batches ?? []) {
    const selected = b.selected_answer;
    if (
      !selected ||
      b.state !== "completed" ||
      !b.interactive ||
      b.context_skipped ||
      b.targets.length !== 1 ||
      b.web_search ||
      b.attachments?.some((a) => a.app_context)
    )
      continue;
    const g = b.targets[0].generation;
    const m = messages.get(selected.assistant_message_id);
    if (
      !m ||
      m.role !== "assistant" ||
      m.conversation_id !== view.id ||
      g.id !== selected.generation_id ||
      g.configuration_snapshot.mini_app ||
      g.verification?.status === "pending" ||
      g.verification?.status === "failed" ||
      !m.body.includes('"thread"')
    )
      continue;
    try {
      const block = cardBlock(m.body);
      if (!block?.complete) continue;
      const obj = parseCardJSON(block.json, true);
      if (
        !obj ||
        typeof obj !== "object" ||
        !("cove_ui" in obj) ||
        obj.cove_ui !== 2 ||
        !("thread" in obj) ||
        typeof obj.thread !== "string"
      )
        continue;
      const list = result.get(obj.thread) ?? [];
      list.push({
        id: g.id,
        source: {
          body: m.body,
          conversationId: view.id,
          messageId: m.id,
          snapshot: m.provider_snapshot ?? g.snapshot,
        },
      });
      result.set(obj.thread, list);
    } catch {
      continue;
    }
  }
  cache.set(view, result);
  return result;
}
function needsWarning({ frame, saved, note }: VisualDraft) {
  if (note.trim() || frame.scenarios !== saved?.scenarios) return true;
  return [frame.fields, saved?.fields].some(
    (fields) =>
      fields &&
      Object.entries(fields).some(
        ([key, edit]) =>
          (edit.text !== undefined || edit.slots?.rows !== undefined) &&
          frame.fields[key] !== saved?.fields[key],
      ),
  );
}
function changes(before: Doc, after: Doc) {
  const old = visualText(before).split("\n");
  const next = visualText(after).split("\n");
  const rows = Array.from({ length: Math.max(old.length, next.length) }, (_, i) => [
    old[i],
    next[i],
  ]).filter(([a, b]) => a !== b);
  if (!rows.length) return [["Original layout", "Updated layout or rules"]];
  return rows;
}
export function LivingReply({
  id,
  doc,
  source,
  onDraft,
}: {
  id: string;
  doc: Doc;
  source: AnswerSource;
  onDraft?: (s: string) => void;
}) {
  const chat = useActiveChat();
  const view = chat?.conversationView;
  const [reviewVersions, setReviewVersions] = useState(false);
  useHistoryReview(chat?.history, reviewVersions);
  const partialThread = view?.history_index && doc.thread && view.id === source.conversationId;
  const list =
    view && view.id === source.conversationId && doc.thread
      ? visualThreads(view).get(doc.thread)
      : undefined;
  const candidates = useMemo(
    () => (list?.some((n) => n.id === id) ? list.slice(-12) : []),
    [list, id],
  );
  const queries = useQueries({
    queries: candidates.map((c) => ({
      queryKey: ["visual-reply", c.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => loadVisualReply(c.id, signal),
      staleTime: Infinity,
      gcTime: 0,
      retry: false,
    })),
  });
  const versions = candidates.flatMap((entry, i) => {
    const value = queries[i].data;
    return value && value.thread === doc.thread && prepareVisual(value)
      ? [{ ...entry, doc: value }]
      : [];
  });
  if (!versions.some((v) => v.id === id)) versions.unshift({ id, doc, source });
  const [pick, choose] = useState<string>();
  const [diff, show] = useState(false);
  const frames = useRef(new Map<string, VisualDraft>());
  const [authored, setAuthored] = useState(false);
  useRetainedTurn(authored);
  const warning = useId();
  useLayoutEffect(() => () => setInteractiveDraftDirty(warning, false), [warning]);
  const latest = versions[versions.length - 1];
  const target = versions.find((v) => v.id === pick) ?? latest;
  // Keep the current card in place while loading the target snapshot. Never
  // apply a previous generation's values to a replacement document.
  const result = useQuery({
    queryKey: ["visual-state", target.id],
    queryFn: ({ signal }) => visualStorage.read(target.id, false, signal),
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const current = versions.find((v) => v.id === result.data?.id) ?? target;
  const record = result.data?.id === current.id ? result.data : undefined;
  const index = versions.indexOf(current);
  const prepared = useMemo(() => prepareVisual(current.doc)!, [current.doc]);
  const frame = useMemo(() => restoreFrame(record?.state, prepared), [record, prepared]);
  if (result.isPending || (result.isPlaceholderData && !record)) {
    return <p role="status">Opening visual reply…</p>;
  }
  const prev = versions[Math.max(0, index - 1)];
  const other = current === prev ? versions[1] : prev;
  return (
    <>
      {partialThread && (
        <Button size="xs" variant="ghost" disabled={reviewVersions && !chat?.history?.failed}
          onClick={() => reviewVersions ? chat?.history?.retry() : setReviewVersions(true)}>
          <History />{!reviewVersions ? "Load card versions" : chat?.history?.failed ? "Retry loading versions" : "Loading versions…"}
        </Button>
      )}
      {!partialThread && versions.length > 1 && (
        <div className="mb-3 space-y-2 rounded-xl border bg-muted/30 p-2.5" data-visual-versions>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <History className="size-4 text-primary" />
            <strong className="mr-auto">Living card</strong>
            <FrontSelect
              className="min-w-32 text-xs"
              ariaLabel="Card version"
              value={current.id}
              onValueChange={choose}
              options={versions.map((v, i) => ({
                value: v.id,
                label:
                  "Version " +
                  (i + 1) +
                  (v === latest ? " · Latest" : v.id === id ? " · Original" : ""),
              }))}
            />
            <Button size="xs" variant="ghost" aria-pressed={diff} onClick={() => show(!diff)}>
              <GitCompareArrows />
              Changes
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => choose(current === latest ? prev.id : undefined)}
            >
              <Undo2 />
              {current === latest ? "Undo update" : "Show latest"}
            </Button>
          </div>
          {diff && (
            <div className="max-h-48 overflow-auto rounded-lg border bg-card text-xs">
              <div className="grid grid-cols-2 gap-3 border-b p-2 font-medium">
                <span>Version {versions.indexOf(other) + 1}</span>
                <span>Version {index + 1}</span>
              </div>
              {changes(other.doc, current.doc).map(([from, to], i) => (
                <div
                  key={i}
                  className="grid grid-cols-2 gap-3 border-b p-2 [overflow-wrap:anywhere]"
                >
                  <span className="text-muted-foreground">{from ?? "—"}</span>
                  <span className="font-medium text-primary">{to ?? "—"}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {result.isError && (
        <p role="status" className="text-xs text-muted-foreground">
          Saved state is unavailable. Showing original values.
        </p>
      )}
      {!!record?.revision && !frame && (
        <p role="status" className="text-xs text-muted-foreground">
          These saved values are incompatible. Showing original values.
        </p>
      )}
      <div aria-busy={result.isPlaceholderData} inert={result.isPlaceholderData}>
        <VisualBoard
          key={current.id}
          stored={record}
          generationId={current.id}
          root={current.doc}
          prepared={prepared}
          source={current.source}
          onDraft={onDraft}
          initial={frame}
          draft={frames.current.get(current.id)}
          onFrame={(edit) => {
            if (edit) frames.current.set(current.id, edit);
            else frames.current.delete(current.id);
            // Protect authored text and pinned scenarios even on a different version.
            // Simply exploring a chart or paging through the view stays transient.
            const dirty = [...frames.current.values()].some(needsWarning);
            setInteractiveDraftDirty(warning, dirty);
            setAuthored(dirty);
            choose(current.id);
          }}
        />
      </div>
    </>
  );
}
