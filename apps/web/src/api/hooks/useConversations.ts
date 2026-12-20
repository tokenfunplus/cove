import { syncConversationSummary } from "./conversation-summary";
import { historyPageSize, useHistoryPages } from "./useHistoryPages";
import * as api from "@/api";
import { removeHighlights } from "@/lib/chat/answer-highlights";
import { projectKeys } from "@/api/projects";
import {
  conversationKeys,
  debateKeys,
  generationKeys,
  localDocumentsKey,
} from "@/api/queryKeys";
import type { ConversationUpdateInput } from "@cove/api-contract";
import { CancelledError, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

function conversationListOptions(archived = false, projectId?: string) {
  return {
    queryKey:
      projectId === undefined
        ? conversationKeys.list(archived)
        : [...conversationKeys.list(archived), projectId],
    queryFn: () => api.getConversations({ archived, projectId }),
    retry: false as const,
  };
}

export function useConversations(
  archived = false,
  projectId?: string,
  enabled = true,
) {
  const cache = useQueryClient();
  const previousActivity = useRef<string | undefined>(undefined);
  const query = useQuery({
    ...conversationListOptions(archived, projectId),
    queryFn: () => api.getConversations(projectId === undefined
      ? { archived, sidebarOffset: 0 }
      : { archived, projectId }),
    enabled,
    refetchOnWindowFocus: true,
    refetchInterval: ({ state: { data } }) => {
      if (!data) return false;
      if (data.some(item => item.debate_status === "running" || item.debate_status === "pausing")) return 3000;
      // The extension can create the first Browser thread while History is open.
      if (!archived && projectId === undefined) return 15000;
      return data.some(item => item.debate_id || item.kind === "browser") ? 15000 : false;
    },
  });
  const activity = query.data
    ?.filter((item) => item.debate_id || item.kind === "browser")
    .map(
      (item) =>
        `${item.id}:${item.kind}:${item.debate_status}:${item.debate_round}:${item.updated_at}`,
    )
    .join("|");
  useEffect(() => {
    if (activity === undefined) return;
    if (
      previousActivity.current !== undefined &&
      previousActivity.current !== activity
    ) {
      // A state or activity change can alter both badges and filtered membership.
      void cache.invalidateQueries({ queryKey: conversationKeys.searches });
    }
    previousActivity.current = activity;
  }, [cache, activity]);
  return query;
}

// Keep the first page under the normal list key so actions and generation
// reconciliation share one source. Only request later pages on user intent.
export function useSidebarPages(archived: boolean, enabled: boolean, complete: boolean) {
  const first = useConversations(archived, undefined, enabled);
  const cache = useQueryClient();
  const [pages, setPages] = useState([0, 0]);
  const slot = Number(archived);
  const size = 100;
  const paged = first.data?.length === size + 1;
  const edge = paged ? first.data?.[size]?.id : undefined;
  useEffect(() => {
    if (edge) void cache.invalidateQueries({ queryKey: [...conversationKeys.lists, "page", archived] });
  }, [edge, cache, archived]);
  const more = useQueries({ queries: Array.from({ length: paged && !complete ? pages[slot] : 0 }, (_, i) => ({
    queryKey: [...conversationKeys.lists, "page", archived, i + 1],
    queryFn: () => api.getConversations({ archived, sidebarOffset: (i + 1) * size }),
    retry: false, enabled,
  })) });
  const all = useQuery({
    queryKey: conversationKeys.completeList(archived),
    queryFn: () => api.getConversations({ archived }),
    enabled: enabled && complete,
    retry: false,
  });
  const failed = more.find(page => page.isError);
  const last = more.at(-1);
  const pending = more.some(page => page.isFetching);
  const rows = paged ? [first.data, ...more.map(page => page.data)].flatMap(items =>
    items?.slice(0, size) ?? []) : [];
  const data = complete && all.data ? all.data : paged
    ? [...new Map(rows.map(item => [item.id, item])).values()] : first.data;
  const hasMore = paged && (!last || failed || last.data?.length === size + 1 || pending);
  return {
    ...first, data,
    paging: !complete && hasMore ? {
      pending, failed: !!failed,
      load: () => {
        if (failed) void failed.refetch();
        else if (!pending) setPages(current => current.map((n, i) => i === slot ? n + 1 : n));
      },
    } : undefined,
  };
}

export function useConversation(id: string | undefined) {
  const latest = useQuery({
    queryKey: conversationKeys.detail(id),
    queryFn: ({ signal }) => api.getConversation(id!, { turns: historyPageSize }, signal),
    enabled: Boolean(id),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const { view, history } = useHistoryPages(latest.data);
  return { data: view, history, isPending: latest.isPending, error: latest.error };
}

export function useCreateConversation() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (
      input?:
        | string
        | {
            title?: string;
            project_id?: string;
            source_conversation_id?: string;
          },
    ) =>
      typeof input === "object"
        ? api.createConversation(input.title, input)
        : api.createConversation(input),
    retry: false,
    onSuccess: () =>
      cache.invalidateQueries({ queryKey: conversationKeys.lists }),
  });
}

export function useRenameConversation() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      api.renameConversation(id, title),
    retry: false,
    onSuccess: (_, { id }) =>
      Promise.all([
        cache.invalidateQueries({ queryKey: conversationKeys.lists }),
        cache.invalidateQueries({ queryKey: conversationKeys.detail(id) }),
      ]),
  });
}

export function useUpdateConversation() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: string;
      input: ConversationUpdateInput;
    }) => api.updateConversation(id, input),
    retry: false,
    onSuccess: (_, { id }) =>
      Promise.all([
        cache.invalidateQueries({ queryKey: conversationKeys.lists }),
        cache.invalidateQueries({ queryKey: conversationKeys.detail(id) }),
      ]),
  });
}

export function useDeleteConversation() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: api.deleteConversation,
    retry: false,
    onSuccess: async (_, id) => {
      await removeHighlights([id]);
      cache.removeQueries({ queryKey: conversationKeys.detail(id) });
      cache.removeQueries({ queryKey: conversationKeys.contextChange(id), exact: true });
      cache.removeQueries({ queryKey: ["interactive-card"] });
      cache.removeQueries({ queryKey: generationKeys.all });
      cache.removeQueries({ queryKey: debateKeys.session(id) });
      return cache.invalidateQueries({ queryKey: conversationKeys.lists });
    },
  });
}

export function useClearChatData() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: api.clearChatData,
    retry: false,
    onSuccess: async () => {
      await removeHighlights();
      await cache.cancelQueries({ queryKey: conversationKeys.all });
      await cache.cancelQueries({ queryKey: ["interactive-card"] });
      await cache.cancelQueries({ queryKey: generationKeys.all });
      await cache.cancelQueries({ queryKey: debateKeys.all });
      await cache.cancelQueries({ queryKey: localDocumentsKey });
      cache.removeQueries({ queryKey: conversationKeys.all });
      cache.removeQueries({ queryKey: ["interactive-card"] });
      cache.removeQueries({ queryKey: generationKeys.all });
      cache.removeQueries({ queryKey: debateKeys.all });
      cache.removeQueries({ queryKey: localDocumentsKey });
      cache.setQueryData(localDocumentsKey, []);
      cache.setQueryData(conversationKeys.list(false), []);
      cache.setQueryData(conversationKeys.list(true), []);
      await cache.invalidateQueries({ queryKey: projectKeys });
    },
  });
}

// Event-driven refreshes also populate the same keys used by mounted queries.
export function useConversationCache() {
  const cache = useQueryClient();
  return {
    loadConversation: async (id: string, {
      requireFresh = false, includeBatch = "", syncList,
    }: { requireFresh?: boolean; includeBatch?: string; syncList?: boolean } = {}) => {
      const queryKey = conversationKeys.detail(id);
      if (requireFresh) await cache.cancelQueries({ queryKey, exact: true });
      let readSignal: AbortSignal | undefined;
      const view = await cache.fetchQuery({
        queryKey,
        queryFn: (context) => {
          if (requireFresh) readSignal = context.signal;
          return api.getConversation(id, { turns: historyPageSize }, context.signal);
        },
        staleTime: 0,
        retry: false,
      });
      // A cancelled fetch can resolve with the previous cached view. Only a
      // read started here and completed without cancellation confirms a write.
      if (requireFresh && (!readSignal || readSignal.aborted)) throw new CancelledError();
      // fetchQuery returns the raw response, while structural sharing can
      // give the cache a different object. Use its canonical snapshot both
      // for list reconciliation and as the guard across the full read below.
      const snapshot = cache.getQueryData<typeof view>(queryKey);
      if (!snapshot) throw new CancelledError();
      if (syncList !== undefined) syncConversationSummary(cache, snapshot, syncList);
      // Refresh visible searches alongside authoritative detail reconciliation.
      void cache.invalidateQueries({ queryKey: conversationKeys.searches });
      // The optional complete view must not mask a completed turn or a
      // changed selection while a review tool or full history is open.
      if (snapshot.history_index || snapshot.generation_batches?.some(b => b.attachments?.some(doc => doc.deferred))) {
        const completeKey = [...queryKey, "history", "complete"];
        await cache.invalidateQueries({ queryKey: completeKey, exact: true });
      }
      // A retry may finish on a turn outside the latest page. Reconcile the
      // actual assistant message before dropping its live representation.
      // Callers also apply the returned view. Never hand back an older
      // response after another read or a deletion supersedes this one.
      if (cache.getQueryData(queryKey) !== snapshot) throw new CancelledError();
      if (includeBatch && snapshot.history_index && !snapshot.generation_batches?.some(b => b.id === includeBatch)) {
        const full = await api.getConversation(id);
        if (cache.getQueryData(queryKey) !== snapshot) throw new CancelledError();
        cache.setQueryData(queryKey, full);
        return full;
      }
      return snapshot;
    },
    loadConversations: (options: { archived?: boolean } = {}) =>
      cache.fetchQuery({
        ...conversationListOptions(options.archived),
        queryKey: conversationKeys.completeList(!!options.archived),
        staleTime: 0,
      }),
  };
}
