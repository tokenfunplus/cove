// @vitest-environment jsdom
import { createRef, useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { indexTurns, type HistoryHandle } from "@/lib/chat/history-index";
import { useRetainedTurn } from "@/hooks/chat/use-retained-turn";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { HistoryWindow } from "./HistoryWindow";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("one question owns comparison answers, target navigation, and failures without messages", () => {
  const { completedView, completedBatch, pendingBatch } = createWorkspaceFixture(2);
  const failed = {
    ...pendingBatch, id: "failed", user_message_id: "next", state: "failed" as const,
    targets: pendingBatch.targets.map(t => ({
      ...t, id: "failed-" + t.id, generation: { ...t.generation, state: "failed" as const },
    })),
  };
  const messages = [...completedView.messages, { ...completedView.messages[0]!, id: "next" }];
  const index = indexTurns(messages, [completedBatch, failed]);
  expect(index.turns).toHaveLength(2);
  expect(index.turns[0]!.messages).toEqual(completedView.messages);
  expect(index.turnByKey.get("target-1")).toBe(0);
  expect(index.turnByKey.get("answer-1")).toBe(0);
  expect(index.turnByKey.get("failed-target-1")).toBe(1);
  expect(index.turns[1]!.failure).toBe(failed);
  expect(indexTurns([], [failed]).detachedFailures).toEqual([failed]);
});

test("revealing a distant turn keeps edits and focus alive and releases clean rows on scroll", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-history-turn") ? 260 : 520;
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(600);
  const ref = createRef<HTMLDivElement>();
  const history = createRef<HistoryHandle>();
  const { completedView } = createWorkspaceFixture();
  const index = indexTurns(Array.from({ length: 130 }, (_, i) =>
    ({ ...completedView.messages[0]!, id: "q-" + i })), []);
  function Editor({ id }: { id: string }) {
    const [text, setText] = useState("");
    useRetainedTurn(!!text);
    return <input aria-label={id} value={text} onChange={e => setText(e.target.value)} />;
  }
  const ready = vi.fn();
  render(<>
    <div ref={ref} data-workspace-region="messages">
      <HistoryWindow turns={index.turns} turnByKey={index.turnByKey} windowed historyRef={history}>
        {turn => <Editor id={turn.id} />}
      </HistoryWindow>
    </div>
    <button onClick={() => history.current!.reveal("q-40", ready)}>Jump</button>
  </>);
  const move = (i: number) => {
    ref.current!.scrollTop = 260 * i;
    fireEvent.scroll(ref.current!);
  };
  move(0);
  const draft = await screen.findByLabelText("q-1");
  fireEvent.change(draft, { target: { value: "Unsaved title" } });
  const focused = screen.getByLabelText("q-2");
  focused.focus();
  expect(screen.queryByLabelText("q-40")).toBeNull();
  fireEvent.click(screen.getByText("Jump"));
  expect(ready).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("q-40")).toBeTruthy();
  move(40);
  await waitFor(() => expect(screen.queryByLabelText("q-0")).toBeNull());
  expect(document.activeElement).toBe(focused);
  expect(screen.getByDisplayValue("Unsaved title")).toBe(draft);
  focused.blur();
  fireEvent.change(draft, { target: { value: "" } });
  move(90);
  await waitFor(() => expect(screen.queryByLabelText("q-1")).toBeNull());
  expect(screen.queryByLabelText("q-2")).toBeNull();
  expect(screen.queryByLabelText("q-40")).toBeNull();
  expect(screen.getByLabelText("q-129")).toBeTruthy();
  expect(history.current!.reveal("missing", ready)).toBe(false);
});
