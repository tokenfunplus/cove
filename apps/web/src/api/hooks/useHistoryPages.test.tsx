// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ConversationView } from "@cove/api-contract";
import { afterEach, expect, test, vi } from "vitest";
import { getConversation } from "@/api";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { conversationTimeline } from "@/lib/chat/timeline";
import { indexTurns } from "@/lib/chat/history-index";
import { privacyStatusFromConversation } from "@/lib/verification/privacy-status";
import { historyCursors, joinHistory, useHistoryPages, useHistoryReview } from "./useHistoryPages";

vi.mock("@/api", () => ({ getConversation: vi.fn() }));
const read = vi.mocked(getConversation);
const { completedView, completedBatch } = createWorkspaceFixture(2);
const index = Array.from({ length: 202 }, (_, i) => ({
  id: "q" + i, title: "Question " + i, gap: i === 3,
}));
function page(first: number, end: number): ConversationView {
  const messages = index.slice(first, end).map(entry => ({
    ...completedView.messages[0]!, id: entry.id, body: entry.title,
  }));
  return { ...completedView, messages, generation_batches: [] };
}
const latest = { ...page(162, 202), history_index: index };
function mount() {
  const client = new QueryClient();
  return renderHook(({ view, review }) => {
    const result = useHistoryPages(view);
    useHistoryReview(result.history, review);
    return result;
  }, {
    initialProps: { view: latest as ConversationView, review: false },
    wrapper: ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test("segmented history keeps absolute positions without building unloaded entries", () => {
  const segment = (first: number, end: number) => ({
    ...page(first, end), history_total: 202,
    history_index: index.slice(first, end).map((entry, i) => ({ ...entry, position: first + i })),
  });
  const merged = joinHistory(segment(162, 202), [segment(160, 200), segment(0, 40)]);
  expect(merged.history_index).toHaveLength(82);
  expect(merged.messages).toHaveLength(82);
  const { turns, turnByKey } = indexTurns(merged.messages, [], merged.history_index, merged.history_total);
  expect(turns).toHaveLength(202);
  expect(turns[90]).toBeUndefined();
  expect(turnByKey.size).toBe(82);
  expect(turns[162]?.messages[0]?.id).toBe("q162");
  expect(conversationTimeline(merged).at(-1)?.position).toBe(201);
});

test("short attachment threads hydrate only for explicit review", async () => {
  const { result, rerender } = mount();
  const view: ConversationView = { ...completedView, generation_batches: [
    { ...completedBatch, attachments: [{
      id: "a".repeat(64), name: "note.txt", media_type: "text/plain", size: 12,
      characters: 12, extraction_version: "v1", deferred: true, sections: [],
    }] },
  ] };
  read.mockResolvedValue(completedView);
  rerender({ view, review: false });
  expect(result.current.history?.paged).toBe(false);
  expect(read).not.toHaveBeenCalled();
  rerender({ view, review: true });
  await waitFor(() => expect(result.current.view).toEqual(completedView));
  expect(read).toHaveBeenCalledTimes(1);
});

test("turn cursors cover both sides of a boundary and the short first page", () => {
  expect(historyCursors(index, [0, 1, 2, 41, 42, 161, 162, 201])).toEqual(["q2", "q42", "q82", "q162"]);
  expect(historyCursors(index, [162, 201])).toEqual([]);
  const timeline = conversationTimeline(latest);
  expect(timeline).toHaveLength(202);
  expect(timeline[3]).toMatchObject({ id: "q3", title: "Question 3", chapter: 2, excerpt: "" });
  const { turns, turnByKey } = indexTurns(latest.messages, [], index);
  expect(turnByKey.get("q3")).toBe(3);
  expect(turns[3]?.messages).toHaveLength(0);
  expect(turns[162]?.messages[0]?.id).toBe("q162");
});

test("whole-turn merging keeps the authoritative selection and never joins another chat", () => {
  const view = { ...completedView, history_index: [index[0]!, { id: "user-one", title: "Last" }] };
  const stale = { ...completedView, generation_batches: [{ ...completedBatch, context_skipped: true }] };
  const merged = joinHistory(view, [page(0, 1), stale, { ...page(0, 2), id: "unrelated" }]);
  expect(merged.messages).toEqual([...page(0, 1).messages, ...completedView.messages]);
  expect(merged.generation_batches).toEqual([completedBatch]);
  expect(privacyStatusFromConversation(merged, undefined, []).status).toBe("paged");
});

test("rolling the window releases old pages, retains pinned turns and avoids duplicate reads", async () => {
  read.mockImplementation(async (_, options) => {
    const cursor = options?.cursor;
    if (!cursor || !("before" in cursor)) throw new Error("Missing cursor");
    const end = Number(cursor.before.slice(1));
    return page(Math.max(0, end - 40), end);
  });
  const { result } = mount();
  for (const i of [4, 5, 46, 90, 130]) {
    act(() => result.current.history!.show([4, i]));
    await waitFor(() => expect(result.current.view?.messages.some(m => m.id === "q" + i)).toBe(true));
  }
  expect(read).toHaveBeenCalledTimes(4);
  expect(result.current.view?.messages).toHaveLength(120);
  expect(result.current.view?.messages[0]?.id).toBe("q2");
  expect(result.current.view?.messages.some(m => m.id === "q46")).toBe(false);
});

test("failed page loads preserve the tail and can be retried", async () => {
  read.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(page(2, 42));
  const { result } = mount();
  act(() => result.current.history!.show([20]));
  await waitFor(() => expect(result.current.history!.failed).toBe(true));
  expect(result.current.view).toBe(latest);
  act(() => result.current.history!.retry());
  await waitFor(() => expect(result.current.view?.messages).toHaveLength(80));
  expect(result.current.history!.failed).toBe(false);
});

test("review and Full history share one read, then compact mode retains the newly visible block", async () => {
  read.mockResolvedValueOnce(page(0, 202));
  const { result, rerender } = mount();
  rerender({ view: latest, review: true });
  await waitFor(() => expect(result.current.view?.messages).toHaveLength(202));
  expect(result.current.history!.all).toBe(false);
  act(() => result.current.history!.toggle());
  rerender({ view: latest, review: false });
  expect(result.current.history!.all).toBe(true);
  act(() => {
    result.current.history!.show([50]);
    result.current.history!.toggle();
  });
  await waitFor(() => expect(result.current.view?.messages).toHaveLength(80));
  expect(result.current.view?.messages[0]?.id).toBe("q42");
  expect(read).toHaveBeenCalledTimes(1);
});

test("switching chats cancels an in-flight restoration and drops its cursor", async () => {
  read.mockImplementation(() => new Promise(() => {}));
  const { result, rerender } = mount();
  act(() => result.current.history!.around("old-answer"));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  const [, options, signal] = read.mock.calls[0]!;
  expect(options?.cursor).toEqual({ around: "old-answer" });
  rerender({ view: { ...latest, id: "second" }, review: false });
  await waitFor(() => expect(signal!.aborted).toBe(true));
  expect(result.current.view?.id).toBe("second");
  expect(read).toHaveBeenCalledTimes(1);
});
