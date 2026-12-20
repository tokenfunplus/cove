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

test("a generated title reaches complete history without refetching unrelated projects", () => {
  const cache = new QueryClient();
  const firstPage = conversationKeys.list(false);
  const complete = [...conversationKeys.lists, "complete", false];
  const project = [...firstPage, "project"];
  const other = [...firstPage, "other"];
  const row = { id: "a", title: "draft", created_at: "2026-01-01", updated_at: "2026-01-01", project_id: "project" };
  const changed = { ...row, title: "new", updated_at: "2026-01-02" };
  cache.setQueryData(firstPage, []);
  cache.setQueryData(complete, [row]);
  cache.setQueryData(project, [row]);
  cache.setQueryData(other, []);
  syncConversationSummary(cache, { ...changed, messages: [] }, false);
  expect(cache.getQueryData(complete)).toEqual([changed]);
  expect(cache.getQueryData(project)).toEqual([changed]);
  for (const key of [firstPage, complete, project, other]) {
    expect(cache.getQueryState(key)?.isInvalidated).toBe(false);
  }
});

test("a chat outside the first page refreshes page boundaries but updates complete history in place", () => {
  const cache = new QueryClient();
  const complete = [...conversationKeys.lists, "complete", false];
  const row = { id: "old", title: "draft", created_at: "2026-01-01", updated_at: "2026-01-01" };
  const changed = { ...row, title: "new", updated_at: "2026-01-02" };
  cache.setQueryData(conversationKeys.list(false), []);
  cache.setQueryData(complete, [row]);
  syncConversationSummary(cache, { ...changed, messages: [] }, false);
  expect(cache.getQueryState(conversationKeys.list(false))?.isInvalidated).toBe(true);
  expect(cache.getQueryData(complete)).toEqual([changed]);
  expect(cache.getQueryState(complete)?.isInvalidated).toBe(false);
});
