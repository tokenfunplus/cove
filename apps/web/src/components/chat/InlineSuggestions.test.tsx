// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { InlineSuggestions as Results } from "@cove/api-contract";
import { localSuggestions } from "@/api/local-suggestions";
import { useSuggestionPreferences } from "@/lib/suggestion-preferences";
import { WorkspaceActiveContext } from "@/lib/workspace-active";
import { InlineSuggestions, useInlineSuggestions } from "./InlineSuggestions";

vi.mock("@/api/hooks/useIntentModel", () => ({
  useIntentModel: () => ({ model: { installed: true, revision: 1 } }),
}));

vi.mock("@/api/local-suggestions", () => ({ localSuggestions: { inline: vi.fn() } }));

const lookup = vi.mocked(localSuggestions.inline);
const scope = { draft: "Read my receipt", conversationId: "c1", projectId: "p1", paused: false };
const matches: Results = {
  matches: [{ kind: "skill", id: "ocr", name: "Extract text" }, { kind: "app", id: "log", name: "Ledger" }],
  memory_count: 2,
  proposals: [],
};
const advance = (ms = 400) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  lookup.mockResolvedValue(matches);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
  localStorage.clear();
});

test("waits for a pause and discards stale results after changes of draft, chat or project", async () => {
  let resolve!: (result: Results) => void;
  lookup.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const view = renderHook(props => useInlineSuggestions(props, props.paused), { initialProps: scope });
  await advance(399);
  expect(lookup).not.toHaveBeenCalled();
  const current = { ...scope, draft: "Read the screenshot" };
  view.rerender(current);
  await advance(399);
  expect(lookup).not.toHaveBeenCalled();
  await advance(1);
  expect(lookup).toHaveBeenCalledExactlyOnceWith("c1", "p1", current.draft, true, false, expect.any(AbortSignal));
  const signal = lookup.mock.calls[0][5];
  view.rerender({ ...current, conversationId: "c2" });
  expect(signal.aborted).toBe(true);
  await advance();
  expect(view.result.current.data).toEqual(matches);
  await act(async () => resolve({ ...matches, matches: [] }));
  expect(view.result.current.data).toEqual(matches);
  view.rerender({ ...current, conversationId: "c2", projectId: "p2" });
  expect(view.result.current.data).toBeUndefined();
  await advance();
  expect(lookup).toHaveBeenLastCalledWith("c2", "p2", current.draft, true, false, expect.any(AbortSignal));
  view.rerender({ ...current, paused: true });
  expect(view.result.current.data).toBeUndefined();
  expect(localStorage.length).toBe(0);
});

test("skips hidden and paused workspaces, explicit mentions, code and incomplete or long drafts", async () => {
  const view = renderHook(props => useInlineSuggestions(props, props.paused), { initialProps: scope });
  for (const draft of ["", " x  ", "@Ledger", "pick @tool now", "/search", "```go\nfoo", "a".repeat(513)]) {
    view.rerender({ ...scope, draft });
    await advance();
  }
  view.rerender({ ...scope, paused: true });
  await advance();
  view.unmount();
  renderHook(() => useInlineSuggestions(scope, false), {
    wrapper: ({ children }: { children: ReactNode }) =>
      <WorkspaceActiveContext value={false}>{children}</WorkspaceActiveContext>,
  });
  await advance();
  expect(lookup).not.toHaveBeenCalled();
});

test("keeps dismissal local to a draft, silently handles failed requests and aborts on unmount", async () => {
  const view = renderHook(props => useInlineSuggestions(props, props.paused), { initialProps: scope });
  await advance();
  act(() => view.result.current.dismiss());
  view.rerender({ ...scope, paused: true });
  view.rerender(scope);
  await advance();
  expect(lookup).toHaveBeenCalledOnce();
  expect(view.result.current.data).toBeUndefined();
  view.rerender({ ...scope, draft: scope.draft + "." });
  await advance();
  expect(lookup).toHaveBeenCalledOnce();
  expect(view.result.current.dismissed).toBe(true);
  view.rerender({ ...scope, draft: "" });
  expect(view.result.current.dismissed).toBe(false);
  lookup.mockRejectedValueOnce(new Error("Busy"));
  view.rerender({ ...scope, draft: scope.draft + " again" });
  await advance();
  expect(view.result.current.data).toBeUndefined();
  view.rerender(scope);
  await advance();
  expect(view.result.current.data).toEqual(matches);
  view.unmount();
  expect(lookup.mock.calls[2][5].aborted).toBe(true);
});

test("propagates opt-in and opt-out to open composers, retaining no draft in preferences", async () => {
  const preferences = renderHook(useSuggestionPreferences);
  const view = renderHook((paused: boolean) => useInlineSuggestions(scope, paused), { initialProps: false });
  act(() => preferences.result.current.setAutomatic(false));
  await advance();
  expect(lookup).not.toHaveBeenCalled();
  const proposal = "I prefer oat milk";
  lookup.mockResolvedValue({ matches: [], memory_count: 0, proposals: [proposal] });
  act(() => preferences.result.current.setExtraction(true));
  await advance();
  expect(lookup).toHaveBeenCalledExactlyOnceWith("c1", "p1", scope.draft, false, true, expect.any(AbortSignal));
  expect(view.result.current.proposals).toEqual([proposal]);
  view.rerender(true);
  act(() => view.result.current.ignore(proposal));
  view.rerender(false);
  await advance();
  expect(view.result.current.proposals).toEqual([]);
  act(() => {
    localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage"));
  });
  expect(view.result.current.extraction).toBe(false);
  expect(view.result.current.data).toBeUndefined();
  await advance();
  expect(lookup).toHaveBeenLastCalledWith("c1", "p1", scope.draft, true, false, expect.any(AbortSignal));
  expect(view.result.current.proposals).toEqual([]);
  expect(localStorage.length).toBe(0);
});

test("requires explicit selection and keeps proposal text out of the composer controls", () => {
  const onApp = vi.fn(), onSkill = vi.fn(), onOpen = vi.fn(), onDismiss = vi.fn();
  const props = { data: matches, onSkill, onApp, onOpen, onDismiss, proposals: ["My favorite color is green."] };
  const view = render(<InlineSuggestions {...props} />);
  expect(screen.queryByText(/green/)).toBeNull();
  expect(onOpen).not.toHaveBeenCalled();
  expect(onSkill).not.toHaveBeenCalled();
  expect(onApp).not.toHaveBeenCalled();
  for (const name of ["Open suggested tool: Extract text", "Open suggested app: Ledger",
    "2 memories", "Remember this?", "Suggestion settings", "Dismiss suggestions"]) {
    const control = screen.getByRole("button", { name });
    expect(control.getAttribute("type")).toBe("button");
    fireEvent.click(control);
  }
  expect(onSkill).toHaveBeenCalledExactlyOnceWith("ocr");
  expect(onApp).toHaveBeenCalledExactlyOnceWith("log");
  expect(onOpen.mock.calls).toEqual([["matches"], ["memories"], ["settings"]]);
  expect(onDismiss).toHaveBeenCalledOnce();
  view.rerender(<InlineSuggestions {...props} proposals={[]} data={{ matches: [], memory_count: 0, proposals: [] }} />);
  expect(screen.queryByRole("group")).toBeNull();
});
