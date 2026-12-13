// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import * as api from "@/api/web-search";
import { useWebSearch } from "./use-web-search";
import type { WebSearchSettings } from "@cove/api-contract";
vi.mock("@/api/web-search", () => ({ getWebSearchSettings: vi.fn() }));
afterEach(() => { cleanup(); localStorage.clear(); vi.resetAllMocks(); });
const settings: WebSearchSettings = { policy: { provider: "tavily", max_searches: 3, max_pages: 5, max_rounds: 8, max_results: 5, timeout_seconds: 90, depth: "standard" }, providers: [{ provider: "tavily", configured: false }] };

test("unconfigured toggle opens setup and enables only the original conversation after save", async () => {
  vi.mocked(api.getWebSearchSettings).mockResolvedValue(settings);
  const open = vi.fn(), feedback = vi.fn();
  const { result, rerender } = renderHook(({ id }) => useWebSearch(id, open, feedback), { initialProps: { id: "chat-1" } });
  await act(() => result.current.toggle());
  expect(open).toHaveBeenCalledWith("web-search");
  expect(result.current.enabled).toBe(false);
  const configured: WebSearchSettings = { ...settings, providers: [{ provider: "tavily", configured: true }] };
  act(() => result.current.configured(configured));
  expect(result.current.enabled).toBe(true);
  expect(result.current.budgetLabel(4)).toContain("12 search requests");
  rerender({ id: "chat-2" }); expect(result.current.enabled).toBe(false);
  rerender({ id: "chat-1" }); expect(result.current.enabled).toBe(true);
  await act(() => result.current.toggle()); expect(result.current.enabled).toBe(false);
});

test("failed settings lookup preserves setup intent for the initiating conversation", async () => {
  vi.mocked(api.getWebSearchSettings).mockRejectedValue(new Error("Unavailable"));
  const open = vi.fn(), feedback = vi.fn();
  const { result } = renderHook(() => useWebSearch("chat-1", open, feedback));
  await act(() => result.current.toggle());
  expect(open).toHaveBeenCalledWith("web-search");
  act(() => result.current.configured({ ...settings, providers: [{ provider: "tavily", configured: true }] }));
  expect(result.current.enabled).toBe(true);
});

test.each(["resolve", "reject"])("a late settings %s cannot open setup in another conversation", async outcome => {
  let resolve!: (value: WebSearchSettings) => void, reject!: (reason: Error) => void;
  vi.mocked(api.getWebSearchSettings).mockReturnValue(new Promise((yes, no) => { resolve = yes; reject = no; }));
  const open = vi.fn(), feedback = vi.fn();
  const { result, rerender } = renderHook(({ id }) => useWebSearch(id, open, feedback), { initialProps: { id: "chat-1" } });
  let pending!: Promise<void>;
  act(() => { pending = result.current.toggle(); });
  rerender({ id: "chat-2" });
  await act(async () => { if (outcome === "resolve") resolve(settings); else reject(new Error("Unavailable")); await pending; });
  expect(open).not.toHaveBeenCalled();
  expect(feedback).not.toHaveBeenCalled();
  act(() => result.current.configured({ ...settings, providers: [{ provider: "tavily", configured: true }] }));
  expect(result.current.enabled).toBe(false);
});

test("restored search identifies its destination without opening setup or changing disabled chats", async () => {
  localStorage.setItem("cove.web-search-conversations.v1", JSON.stringify({ "chat-1": true }));
  vi.mocked(api.getWebSearchSettings).mockResolvedValue({
    ...settings,
    providers: [{ provider: "tavily", configured: true }],
  });
  const open = vi.fn();
  const feedback = vi.fn();
  const { result, rerender } = renderHook(
    (id: string) => useWebSearch(id, open, feedback),
    { initialProps: "chat-2" },
  );
  expect(api.getWebSearchSettings).not.toHaveBeenCalled();
  rerender("chat-1");
  await waitFor(() => expect(result.current.searchProvider).toBe("Tavily"));
  expect(result.current.enabled).toBe(true);
  expect(result.current.budgetLabel(2)).toContain("6 search requests");
  rerender("chat-2");
  expect(result.current.enabled).toBe(false);
  expect(api.getWebSearchSettings).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();
  expect(feedback).not.toHaveBeenCalled();
});
