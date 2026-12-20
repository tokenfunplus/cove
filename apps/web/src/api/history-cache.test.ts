import { test, expect, vi } from "vitest";
import { createLocalServiceQueryClient } from "./queryClient";
import { conversationKeys } from "./queryKeys";

test("rapid conversation switches release inactive transcripts within 30 seconds", () => {
  vi.useFakeTimers();
  const cache = createLocalServiceQueryClient();
  try {
    for (let i = 0; i < 250; i++)
      cache.setQueryData(conversationKeys.detail(String(i)), { messages: ["x".repeat(16384)] });
    expect(cache.getQueryCache().getAll()).toHaveLength(250);
    vi.advanceTimersByTime(30_001);
    expect(cache.getQueryCache().getAll()).toHaveLength(0);
  } finally {
    cache.clear();
    vi.useRealTimers();
  }
});
