// @vitest-environment jsdom

import { clearChatData, getConversation, getConversations } from "@/api";
import { useClearChatData, useConversationCache, useConversations } from "@/api/hooks/useConversations";
import { conversationKeys } from "@/api/queryKeys";
import { localDocumentsKey, localModelKey } from "@/api/hooks/useLocalModels";
import { createLocalServiceQueryClient } from "@/api/queryClient";
import { CancelledError, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("@/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api")>(), clearChatData: vi.fn(), getConversation: vi.fn(), getConversations: vi.fn(),
}));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); });

test("the first browser thread refreshes an open history list and its searches", async () => {
  vi.useFakeTimers();
  const client = createLocalServiceQueryClient();
  const search = conversationKeys.search("Chrome", false, { kind: "browser" });
  client.setQueryData(search, []);
  const now = new Date().toISOString();
  const thread = { id: "thread", title: "Ask Cove in Chrome", kind: "browser", created_at: now, updated_at: now } as const;
  vi.mocked(getConversations).mockResolvedValueOnce([]).mockResolvedValue([thread]);
  const hook = renderHook(() => useConversations(), {
    wrapper: ({children}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => vi.advanceTimersByTimeAsync(10));
  expect(hook.result.current.data).toEqual([]);
  expect(client.getQueryState(search)?.isInvalidated).toBe(false);
  await act(async () => vi.advanceTimersByTimeAsync(15010));
  expect(hook.result.current.data).toEqual([thread]);
  expect(client.getQueryState(search)?.isInvalidated).toBe(true);
  hook.unmount();
  client.clear();
});

test("clearing chat data also removes cached library names and cancels an older library read", async () => {
  const client = createLocalServiceQueryClient({defaultOptions:{queries:{retry:false,gcTime:Infinity}}});
  const oldLibrary = [{id:"fixture",name:"removed-private-document.txt"}];
  client.setQueryData(localDocumentsKey, oldLibrary);
  client.setQueryData(localModelKey, [{id:"qwen-small-chat",state:"installed"}]);
  let finish!: (value: typeof oldLibrary) => void;
  const staleRead = client.fetchQuery({queryKey:localDocumentsKey,queryFn:()=>new Promise(resolve=>{finish=resolve;})});
  void staleRead.catch(() => undefined);
  vi.mocked(clearChatData).mockResolvedValue(undefined);
  const hook = renderHook(() => useClearChatData(), {
    wrapper: ({children}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => { await hook.result.current.mutateAsync(); });
  await act(async () => finish(oldLibrary));
  expect(client.getQueryData(localDocumentsKey)).toEqual([]);
  expect(client.getQueryData(localModelKey)).toEqual([{id:"qwen-small-chat",state:"installed"}]);
  client.clear();
});

test("a structurally shared detail refresh updates the sidebar after generation", async () => {
  const client = createLocalServiceQueryClient();
  const row = { id: "a", title: "draft", created_at: "2026-01-01", updated_at: "2026-01-01" };
  const changed = { ...row, title: "final", updated_at: "2026-01-02" };
  client.setQueryData(conversationKeys.list(false), [row]);
  client.setQueryData(conversationKeys.detail(row.id), { ...row, messages: [] });
  vi.mocked(getConversation).mockResolvedValue({ ...changed, messages: [] });
  const hook = renderHook(() => useConversationCache(), {
    wrapper: ({children}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => {
    await hook.result.current.loadConversation(row.id, { requireFresh: true, syncList: false });
  });
  expect(client.getQueryData(conversationKeys.list(false))).toEqual([changed]);
  client.clear();
});

test.each(["replaced", "deleted"])("an old retry cannot reapply a %s detail", async (change) => {
  const client = createLocalServiceQueryClient();
  const row = { id: "a", title: "old", created_at: "2026-01-01", updated_at: "2026-01-01", messages: [] };
  const detail = conversationKeys.detail(row.id);
  const newer = { ...row, title: "newer" };
  vi.mocked(getConversation)
    .mockResolvedValueOnce({ ...row, history_index: [{ id: "latest", title: "latest" }] })
    .mockImplementationOnce(async () => {
      if (change === "deleted") client.removeQueries({ queryKey: detail });
      else client.setQueryData(detail, newer);
      return row;
    });
  const hook = renderHook(() => useConversationCache(), {
    wrapper: ({children}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await expect(hook.result.current.loadConversation(row.id, { includeBatch: "older" }))
    .rejects.toBeInstanceOf(CancelledError);
  expect(client.getQueryData(detail)).toEqual(change === "deleted" ? undefined : newer);
  client.clear();
});
