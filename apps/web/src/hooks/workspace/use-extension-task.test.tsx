// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import * as chrome from "@/api/chrome-extension";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { WorkspaceActiveContext } from "@/lib/workspace-active";
import { useExtensionTask } from "./use-extension-task";

const task = { conversationId: "a", text: "Reviewed excerpt" };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test.each(["resolve", "reject"])("leaving a chat invalidates a late claim even after returning (%s)", async outcome => {
  let resolve!: (value: typeof task) => void;
  let reject!: () => void;
  const pending = new Promise<typeof task>((ok, fail) => { resolve = ok; reject = fail; });
  const claim = vi.spyOn(chrome, "claimExtensionTask").mockReturnValue(pending);
  const feedback = vi.fn();
  const { result, rerender } = renderHook(id => useExtensionTask(id, feedback),
    { initialProps: "a", wrapper: StrictMode });
  act(() => result.current.openExtensionTask("a"));
  rerender("b");
  rerender("a");
  await act(async () => { if (outcome === "resolve") resolve(task); else reject(); });
  expect(claim).toHaveBeenCalledExactlyOnceWith("a");
  expect(result.current.extensionTask).toBeUndefined();
  expect(feedback).not.toHaveBeenCalled();
});

test("an expired claim reports how to retry in the current chat", async () => {
  vi.spyOn(chrome, "claimExtensionTask").mockRejectedValue(new Error("Expired"));
  const feedback = vi.fn();
  const { result } = renderHook(() => useExtensionTask("a", feedback));
  await act(async () => result.current.openExtensionTask("a"));
  expect(result.current.extensionTask).toBeUndefined();
  expect(feedback).toHaveBeenCalledExactlyOnceWith("Open the task again from Ask Cove in Chrome.");
});

test.each(["b", "apps"])("a lazy review cannot reopen after leaving for %s and coming back", async away => {
  vi.spyOn(chrome, "claimExtensionTask").mockResolvedValue(task);
  const feedback = vi.fn();
  const Review = () => <p>Review opened</p>;
  let finish!: (component: typeof Review) => void;
  const Panel = lazyPanel("review", () => new Promise<typeof Review>(resolve => { finish = resolve; }));
  function Host({ id }: { id: string }) {
    const state = useExtensionTask(id, feedback);
    return state.extensionTask ? <Panel /> : <button onClick={() => state.openExtensionTask(id)}>Open</button>;
  }
  const page = (location: string) => (
    <WorkspaceActiveContext value={location !== "apps"}>
      <Host id={location === "apps" ? "a" : location} />
    </WorkspaceActiveContext>
  );
  const view = render(page("a"));
  await act(async () => screen.getByRole("button").click());
  expect(screen.getByRole("status").textContent).toContain("Opening review");
  view.rerender(page(away));
  view.rerender(page("a"));
  await act(async () => finish(Review));
  expect(screen.queryByText("Review opened")).toBeNull();
  expect(feedback).not.toHaveBeenCalled();
});
