// @vitest-environment jsdom

import { clearChatData, getConversations } from "@/api";
import { useClearChatData, useConversations } from "@/api/hooks/useConversations";
import { conversationKeys } from "@/api/queryKeys";
import { localDocumentsKey, localModelKey } from "@/api/hooks/useLocalModels";
import { createLocalServiceQueryClient } from "@/api/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("@/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api")>(), clearChatData: vi.fn(), getConversations: vi.fn(),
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
