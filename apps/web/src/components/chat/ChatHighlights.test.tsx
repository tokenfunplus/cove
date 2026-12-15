// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ConversationView } from "@cove/api-contract";
import { quoteReference, readHighlights, resolveQuote } from "@/lib/chat/answer-highlights";
import { AnswerActions, AnswerToolsContext } from "./AnswerActions";
import { ChatHighlightsButton, ChatHighlightsProvider, useHighlights } from "./ChatHighlights";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const body = "Pick **this line**.\n\nAnd this one.";
const key = "cove.chat.highlights.chat";

function Idea() {
  const highlights = useHighlights();
  return <button aria-pressed={highlights?.isSaved("reply", "And this one.")}
    onClick={() => highlights?.toggle("reply", "And this one.")}>Save idea</button>;
}

function Chat({ id = "chat", answer = body, onDraft }: {
  id?: string;
  answer?: string;
  onDraft?: (text: string) => void;
}) {
  const view: ConversationView = {
    id, title: "", created_at: "", updated_at: "",
    messages: [{ id: "reply", body: answer, role: "assistant", conversation_id: id, created_at: "" }],
  };
  return (
    <ChatHighlightsProvider view={view} onDraft={onDraft}>
      <ChatHighlightsButton />
      <AnswerToolsContext.Provider value={{ ask: vi.fn(), edit: vi.fn(), busy: false }}>
        <AnswerActions source={{ messageId: "reply", conversationId: id, body: answer }} copyMode="interactive">
          <div className="message__markdown"><p>Pick <strong>this line</strong>.</p><p>And this one.</p></div>
          <Idea />
        </AnswerActions>
      </AnswerToolsContext.Provider>
    </ChatHighlightsProvider>
  );
}

const button = (name: string) => screen.getByRole("button", { name });

async function openHighlights() {
  fireEvent.click(button("Chat highlights"));
  return within(await screen.findByRole("dialog", { name: "Chat highlights" }));
}

test("Keep quote paints selected text and restores only its offsets after remount", async () => {
  const registry = new Map<string, Set<Range>>();
  vi.stubGlobal("CSS", { ...globalThis.CSS, highlights: registry });
  vi.stubGlobal("Highlight", class extends Set<Range> {});
  const chat = render(<Chat />);
  const strong = screen.getByText("this line");
  const range = document.createRange();
  range.setStart(strong.firstChild!, 0);
  range.setEnd(screen.getByText("And this one.").firstChild!, 8);
  Object.defineProperty(range, "getBoundingClientRect", { value: () => ({ left: 200, bottom: 30 }) });
  window.getSelection()?.addRange(range);
  fireEvent.pointerUp(strong);
  fireEvent.click(button("Keep quote"));
  expect(readHighlights(key)).toEqual([
    { id: "reply", kind: "quote", from: 5, to: 24, length: 30 },
  ]);
  expect(localStorage.getItem(key)).not.toContain("this");
  const paint = () => Array.from(registry.get("cove-chat-quote") ?? [], String);
  expect(paint()).toEqual(["this line.", "And this"]);
  chat.unmount();
  expect(registry.size).toBe(0);

  const draft = vi.fn();
  render(<Chat onDraft={draft} />);
  expect(paint()).toEqual(["this line.", "And this"]);
  const panel = await openHighlights();
  expect(draft).not.toHaveBeenCalled();
  fireEvent.click(panel.getByRole("button", { name: "Quote in reply" }));
  expect(draft).toHaveBeenCalledWith("> this line.\n> And this\n\n");
  await openHighlights();
  fireEvent.click(button("Remove highlight"));
  expect(registry.size).toBe(0);
  expect(localStorage.getItem(key)).toBeNull();
});

test("saved answers exclude private reasoning and interactive payloads", async () => {
  const draft = vi.fn();
  render(<Chat onDraft={draft}
    answer={'<think>Notes</think>**Answer**\n```cove-ui\n{"cove_ui":1,"children":[]}\n```'} />);
  fireEvent.click(button("Save answer"));
  expect(button("Remove saved answer").getAttribute("aria-pressed")).toBe("true");
  const panel = await openHighlights();
  expect(panel.getByText("**Answer**")).toBeTruthy();
  fireEvent.click(button("Quote in reply"));
  expect(draft).toHaveBeenCalledWith("> **Answer**\n\n");
});

test("answer highlights quote in reading order and can be managed from the answer", async () => {
  const draft = vi.fn();
  localStorage.setItem(key, JSON.stringify([
    { id: "reply", kind: "quote", from: 16, to: 29, length: 30 },
    { id: "reply", kind: "quote", from: 5, to: 14, length: 30 },
  ]));
  render(<Chat onDraft={draft} />);
  fireEvent.click(button("Quote in reply"));
  expect(draft).toHaveBeenCalledWith("> this line\n\n> And this one.\n\n");
  fireEvent.click(button("2 highlights"));
  const panel = within(await screen.findByRole("dialog", { name: "Answer highlights" }));
  fireEvent.click(panel.getAllByRole("button", { name: "Remove highlight" })[0]);
  expect(button("1 highlight")).toBeTruthy();
  fireEvent.click(panel.getByRole("button", { name: "Remove highlight" }));
  expect(screen.queryByRole("button", { name: "Quote in reply" })).toBeNull();
  expect(localStorage.getItem(key)).toBeNull();
});

test("saved ideas stay in their chat and quoting requires an editable draft", async () => {
  const answer = body + "\r\n";
  const chat = render(<Chat answer={answer} />);
  fireEvent.click(button("Save idea"));
  expect(button("Save idea").getAttribute("aria-pressed")).toBe("true");
  expect(localStorage.getItem(key)).not.toContain("And");
  chat.rerender(<Chat id="other" />);
  expect(button("Save idea").getAttribute("aria-pressed")).toBe("false");
  chat.rerender(<Chat answer={answer} />);
  const panel = await openHighlights();
  expect(panel.getByText("And this one.")).toBeTruthy();
  expect(panel.queryByRole("button", { name: "Quote in reply" })).toBeNull();
});

test("broken browser storage cannot inject excerpts or disable the current chat", async () => {
  localStorage.setItem(key, JSON.stringify([null, {}, {
    id: "reply", kind: "idea", from: -1, to: 3, length: 10, text: "Fake",
  }]));
  expect(readHighlights(key)).toEqual([]);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("No storage"); });
  const chat = render(<Chat />);
  fireEvent.click(button("Save answer"));
  chat.rerender(<Chat id="other" />);
  expect(button("Save answer")).toBeTruthy();
  chat.rerender(<Chat />);
  const panel = await openHighlights();
  expect(panel.getByText(/only available in this window/)).toBeTruthy();
  expect(panel.getByText("Answer")).toBeTruthy();
});

test("identical phrases keep their exact position and exclude reasoning", () => {
  const { container } = render(
    <>
      <div data-reasoning><div className="message__markdown"><p>Private</p></div></div>
      <div className="message__markdown"><p>Round</p><p><em>Round</em></p></div>
    </>,
  );
  const range = document.createRange();
  range.selectNodeContents(screen.getByText("Private"));
  expect(quoteReference(container, "reply", range)).toBeUndefined();
  const repeated = screen.getAllByText("Round")[1];
  range.selectNodeContents(repeated);
  const ref = quoteReference(container, "reply", range)!;
  expect(resolveQuote(container, ref)?.ranges[0].startContainer).toBe(repeated.firstChild);
});
