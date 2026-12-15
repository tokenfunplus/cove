// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AnswerActions, AnswerToolsContext } from "@/components/chat/AnswerActions";

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  vi.unstubAllGlobals();
});

test("Copy answer keeps Markdown and excludes legacy reasoning and interactive data", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const body = '<think>Notes</think>**Answer** $x_1$\n```cove-ui\n{"cove_ui":1,"children":[]}\n```';
  const source = { messageId: "answer", conversationId: "main", body };
  const ask = vi.fn();
  render(
    <AnswerToolsContext.Provider value={{ ask, edit: vi.fn(), busy: false }}>
      <AnswerActions source={source} copyMode="interactive">
        <p>Answer</p>
      </AnswerActions>
    </AnswerToolsContext.Provider>,
  );
  const button = screen.getByRole("button", { name: "Copy answer" });
  fireEvent.click(button);
  expect((await screen.findByRole("status")).textContent).toBe("Copied");
  expect(writeText).toHaveBeenCalledWith("**Answer** $x_1$\n");
  expect(ask).not.toHaveBeenCalled();
  writeText.mockRejectedValueOnce(new Error("Clipboard denied"));
  fireEvent.click(button);
  expect((await screen.findByRole("alert")).textContent).toBe("Could not copy");
});

test("selecting rendered answer text opens a follow-up anchored to that answer", () => {
  const ask = vi.fn();
  const source = { messageId: "answer", conversationId: "main", body: "A detailed answer." };
  render(<AnswerToolsContext.Provider value={{ ask, edit: vi.fn(), busy: false }}><AnswerActions source={source}><p>A detailed answer.</p></AnswerActions></AnswerToolsContext.Provider>);
  const paragraph = screen.getByText("A detailed answer.");
  const range = document.createRange();
  range.selectNodeContents(paragraph);
  Object.defineProperty(range, "getBoundingClientRect", { value: () => ({ left: 20, bottom: 30 }) });
  window.getSelection()?.addRange(range);
  fireEvent.pointerUp(paragraph);
  expect(screen.getByRole("toolbar", { name: "Selected text actions" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Explain" }));
  expect(ask).toHaveBeenCalledWith(source, "A detailed answer.", "Explain this passage.");
});
