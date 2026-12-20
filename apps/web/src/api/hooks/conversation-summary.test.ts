import { expect, test } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { conversationKeys } from "@/api/queryKeys";
import { syncConversationSummary } from "./conversation-summary";

test("generation refresh reorders one summary, preserving pins and excluding detail", () => {
  const cache = new QueryClient();
  const key = conversationKeys.list(false);
  const row = { id: "a", title: "draft", created_at: "2026-01-01", updated_at: "2026-01-01" };
  const sibling = { ...row, id: "b" };
  const pinned = { ...row, id: "c", pinned: true };
  cache.setQueryData(key, [pinned, sibling, row]);
  const updated = { ...row, title: "new", updated_at: "2026-01-02" };
  syncConversationSummary(cache, { ...updated, messages: [] }, false);
  syncConversationSummary(cache, { ...row, messages: [] }, false);
  expect(cache.getQueryData(key)).toEqual([pinned, updated, sibling]);
  expect(cache.getQueryState(key)?.isInvalidated).toBe(false);
  syncConversationSummary(cache, { ...row, archived: true, messages: [] }, false);
  expect(cache.getQueryState(key)?.isInvalidated).toBe(true);
});
