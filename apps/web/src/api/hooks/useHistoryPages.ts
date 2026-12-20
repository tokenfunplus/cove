import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import type { ConversationView, HistoryIndexEntry } from "@cove/api-contract";
import { getConversation, type HistoryPage } from "@/api";
import { conversationKeys } from "@/api/queryKeys";

export const historyPageSize = 40;

// Ordinal blocks are stable while new turns append. The complete last
// block always lives in the detail query, even when it overlaps another.
function pageStarts(total: number, positions: number[]) {
  return [...new Set(positions.filter(i => i >= 0 && i < total - historyPageSize)
    .map(i => String(Math.floor(i / historyPageSize) * historyPageSize)))];
}

// Cursor blocks end at an actual prompt, never at a mutable message offset.
// The oldest block can be shorter. Keep the latest block in the detail query.
export function historyCursors(index: HistoryIndexEntry[], positions: number[]) {
  const cursors = new Set<string>();
  for (const i of positions) {
    if (i < 0 || i >= index.length - historyPageSize) continue;
    const block = Math.floor((index.length - 1 - i) / historyPageSize);
    cursors.add(index[index.length - block * historyPageSize]!.id);
  }
  return [...cursors];
}

// Whole turns may overlap when a restored assistant ID lands between cursor
// boundaries. Never mix two versions of a turn or overwrite current metadata.
export function joinHistory(latest: ConversationView, pages: ConversationView[]) {
  if (!latest.history_index || !pages.length) return latest;
  const slots = new Map<number, HistoryIndexEntry>();
  const turns = new Map<string, ConversationView["messages"]>();
  const batches = new Map<string, NonNullable<ConversationView["generation_batches"]>>();
  for (const page of [...pages, latest]) {
    if (page.id !== latest.id) continue;
    if (latest.history_total) {
      for (const entry of page.history_index ?? []) {
        if (entry.position !== undefined && entry.position < latest.history_total)
          slots.set(entry.position, entry);
      }
    }
    const owners = new Map(page.generation_batches?.map(b => [b.id, b.user_message_id]));
    let messages: ConversationView["messages"] | undefined;
    for (const message of page.messages) {
      if (message.role === "user") {
        messages = [];
        turns.set(message.id, messages);
        batches.set(message.id, []);
      }
      const owner = message.generation_batch_id && owners.get(message.generation_batch_id);
      (owner ? turns.get(owner) : messages)?.push(message);
    }
    for (const batch of page.generation_batches ?? [])
      batches.get(batch.user_message_id ?? "")?.push(batch);
  }
  const index = latest.history_total
    ? Array.from(slots.values()).sort((a, b) => a.position! - b.position!)
    : latest.history_index;
  return {
    ...latest,
    history_index: index,
    messages: index.flatMap(entry => turns.get(entry.id) ?? []),
    generation_batches: index.flatMap(entry => batches.get(entry.id) ?? []),
  };
}

// Leaving full history can expose a turn that was never paged in. Seed just
// the visible/edited blocks before releasing the full snapshot, preserving
// their component identity without retaining all messages or making a request.
function savedBlock(full: ConversationView, index: HistoryIndexEntry[], cursor: { before: string } | { start: string }) {
  let segment: HistoryIndexEntry[] | undefined;
  if ("start" in cursor) {
    const offset = Number(cursor.start);
    segment = full.messages.filter(m => m.role === "user").slice(offset, offset + historyPageSize)
      .map((m, i) => ({ id: m.id, title: m.body.slice(0, 72), position: offset + i }));
  }
  const end = "before" in cursor ? index.findIndex(entry => entry.id === cursor.before) : segment!.length;
  if (end <= 0) return;
  const ids = new Set((segment ?? index.slice(Math.max(0, end - historyPageSize), end)).map(entry => entry.id));
  const batches = full.generation_batches?.filter(b => ids.has(b.user_message_id ?? ""));
  const batchIds = new Set(batches?.map(b => b.id));
  let include = false;
  const messages = full.messages.filter(message => {
    if (message.role === "user") include = ids.has(message.id);
    return message.generation_batch_id ? batchIds.has(message.generation_batch_id) : include;
  });
  return { ...full, messages, history_index: segment, generation_batches: batches };
}

type Window = { id?: string; before: string[]; preview?: string; around?: string; all?: boolean };
const empty: Window = { before: [] };
function combinePages(queries: UseQueryResult<ConversationView>[]) {
  return {
    data: queries.flatMap(q => q.data ? [q.data] : []),
    failed: queries.some(q => q.isError),
    pending: queries.some(q => q.isFetching),
  };
}

export function useHistoryPages(latest?: ConversationView) {
  const cache = useQueryClient();
  const [window, setWindow] = useState<Window>(empty);
  const [reviews, setReviews] = useState(0);
  const index = latest?.history_index;
  // Short threads can still have deferred provider input. Explicit review
  // tools need the original snapshot even without a second message page.
  const deferred = latest?.generation_batches?.some(batch => batch.attachments?.some(doc => doc.deferred));
  const id = index || deferred ? latest?.id : undefined;
  const total = latest?.history_total;
  const current = id && window.id === id ? window : empty;
  useEffect(() => {
    setWindow(previous => previous.id === id ? previous : { id, before: [] });
  }, [id]);

  const inspect = useCallback(() => {
    setReviews(n => n + 1);
    return () => setReviews(n => n - 1);
  }, []);
  const toggle = useCallback(() => setWindow(previous => ({
    ...(previous.id === id ? previous : empty), id, all: !(previous.id === id && previous.all),
  })), [id]);
  const around = useCallback((key: string) => setWindow(previous => ({
    ...(previous.id === id ? previous : empty), id, around: key,
  })), [id]);
  const preview = useCallback((position: number) => {
    if (!index) return;
    const [cursor] = total ? pageStarts(total, [position]) : historyCursors(index, [position]);
    setWindow(previous => previous.id === id && previous.preview === cursor
      ? previous : { ...(previous.id === id ? previous : empty), id, preview: cursor });
  }, [id, index, total]);
  const show = useCallback((positions: number[]) => {
    if (!index) return;
    const needed = total ? pageStarts(total, positions) : historyCursors(index, positions);
    setWindow(previous => {
      const prior = previous.id === id ? previous : empty;
      // Keep two recently viewed blocks warm. Rows pinned by an editor,
      // focus, or a selection are also included in the requested positions.
      const before = [...new Set([...needed, ...prior.before])].slice(0, Math.max(needed.length, 2));
      return prior.before.length === before.length && before.every((key, i) => prior.before[i] === key)
        ? previous : { ...prior, id, before };
    });
  }, [id, index, total]);

  const key = [...conversationKeys.detail(id), "history"];
  const options = (page?: HistoryPage) => ({
    queryKey: [...key, page?.cursor ?? "complete"],
    initialData: () => {
      const cursor = page?.cursor;
      if (cursor && !("around" in cursor) && index) {
        const full = cache.getQueryData<ConversationView>([...key, "complete"]);
        if (full) return savedBlock(full, index, cursor);
      }
    },
    queryFn: ({ signal }: { signal: AbortSignal }) => getConversation(id!, page, signal),
    retry: false as const,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const blocks = new Set(current.before);
  if (current.preview) blocks.add(current.preview);
  const pages = useQueries({
    queries: [
      ...[...blocks].map(before => options({ turns: historyPageSize, cursor: total ? { start: before } : { before } })),
      ...(current.around ? [options({ turns: historyPageSize, cursor: { around: current.around } })] : []),
    ],
    combine: combinePages,
  });
  // Full history and consumers that need a complete snapshot share a single
  // on-demand read. Releasing it restores the small working set immediately.
  const snapshots: ReturnType<typeof options>[] = id && (current.all || reviews > 0) ? [options()] : [];
  const complete = useQueries({
    queries: snapshots,
    combine: combinePages,
  });
  const full = complete.failed ? undefined : complete.data[0];
  const view = useMemo(() => full ?? (latest && joinHistory(latest, pages.data)), [full, latest, pages.data]);
  const history = id ? {
    show, preview, around, inspect, toggle, paged: !!index,
    all: Boolean(current.all && full),
    pending: Boolean(current.all && complete.pending),
    failed: complete.failed || (!full && pages.failed),
    retry: () => void cache.refetchQueries({ queryKey: key, predicate: q => q.state.status === "error" }),
  } : undefined;
  return { view, history };
}

export type HistoryPages = ReturnType<typeof useHistoryPages>["history"];

// Review tools need complete transcripts while open, even when the visible
// history stays virtualized. Multiple simultaneous reviewers share the read.
export function useHistoryReview(history: HistoryPages, open: boolean) {
  const inspect = history?.inspect;
  useEffect(() => {
    if (open) return inspect?.();
  }, [inspect, open]);
}
