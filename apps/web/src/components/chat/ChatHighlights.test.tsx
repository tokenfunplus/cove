// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ConversationView } from "@cove/api-contract";
import { quoteReference, readHighlights, removeHighlights, resolveQuote } from "@/lib/chat/answer-highlights";
import { AnswerActions, AnswerToolsContext } from "./AnswerActions";
import { MarkdownMessage } from "./MarkdownMessage";
import { SavedReply } from "./SavedReply";
import { ChatHighlightsButton, ChatHighlightsProvider, useHighlights } from "./ChatHighlights";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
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

test("text on either side of inline math is quotable but the formula is excluded", () => {
  const { container } = render(<MarkdownMessage content="Before $x_i$ after **math**." />);
  const paragraph = container.querySelector("p")!;
  const range = document.createRange();
  range.setStart(paragraph.firstChild!, 0);
  range.setEnd(paragraph.firstChild!, 6);
  const before = quoteReference(container, "reply", range)!;
  expect(before).toBeDefined();
  expect(resolveQuote(container, before)?.text).toBe("Before");
  range.selectNodeContents(screen.getByText("math"));
  const after = quoteReference(container, "reply", range)!;
  expect(resolveQuote(container, after)?.text).toBe("math");
  range.selectNodeContents(paragraph);
  expect(quoteReference(container, "reply", range)).toBeUndefined();
  expect(resolveQuote(container, { ...before, to: after.to })).toBeUndefined();
});

test("a quote from the original remains available in the visual view and after reload", async () => {
  const answer = "Options:\n\n1. **Sunrise** - A peaceful start.\n2. **Waves** - At the beach.";
  const view: ConversationView = {
    id: "chat", title: "", created_at: "", updated_at: "",
    messages: [{ id: "reply", body: answer, role: "assistant", conversation_id: "chat", created_at: "" }],
  };
  const draft = vi.fn();
  const content = (
    <ChatHighlightsProvider view={view} onDraft={draft}>
      <ChatHighlightsButton />
      <AnswerToolsContext.Provider value={{ ask: vi.fn(), edit: vi.fn(), busy: false }}>
        <SavedReply source={{ messageId: "reply", conversationId: "chat", body: answer }}
          visualReplies prompt="Suggest title ideas for a novel">
          <MarkdownMessage content={answer} />
        </SavedReply>
      </AnswerToolsContext.Provider>
    </ChatHighlightsProvider>
  );
  const chat = render(content);
  fireEvent.click(await screen.findByRole("button", { name: "Original text" }));
  const first = screen.getAllByRole("listitem")[0];
  const range = document.createRange();
  range.selectNodeContents(first);
  Object.defineProperty(range, "getBoundingClientRect", { value: () => ({ left: 10, bottom: 20 }) });
  window.getSelection()?.addRange(range);
  fireEvent.pointerUp(first);
  await act(async () => { fireEvent.click(button("Keep quote")); });
  fireEvent.click(button("Show ideas"));
  fireEvent.click(button("Quote in reply"));
  expect(draft).toHaveBeenCalledWith("> Sunrise - A peaceful start.\n\n");
  chat.unmount();
  render(content);
  const panel = await openHighlights();
  expect(panel.getByText("Sunrise - A peaceful start.")).toBeTruthy();
  expect(localStorage.getItem(key)).not.toContain("Sunrise");
});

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
  await act(async () => { fireEvent.click(button("Keep quote")); });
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
  await act(async () => { fireEvent.click(button("Save answer")); });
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
  await act(async () => { fireEvent.click(button("Save idea")); });
  expect(button("Save idea").getAttribute("aria-pressed")).toBe("true");
  expect(localStorage.getItem(key)).not.toContain("And");
  chat.rerender(<Chat id="other" />);
  expect(button("Save idea").getAttribute("aria-pressed")).toBe("false");
  chat.rerender(<Chat answer={answer} />);
  const panel = await openHighlights();
  expect(panel.getByText("And this one.")).toBeTruthy();
  expect(panel.queryByRole("button", { name: "Quote in reply" })).toBeNull();
});

test.each(["Save answer", "Save idea"])("a stale tab cannot recreate a deleted chat's highlights with %s", async name => {
  const chat = render(<Chat />);
  vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 404 }));
  await act(async () => { fireEvent.click(button(name)); });
  expect(localStorage.getItem(key)).toBeNull();
  expect(screen.queryByRole("button", { name: "Save answer" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Chat highlights" })).toBeNull();
  chat.rerender(<Chat id="other" />);
  expect(button("Save answer")).toBeTruthy();
});

test("a queued save checks the conversation after acquiring the cleanup lock", async () => {
  let release!: () => Promise<void>;
  const request = vi.fn(async (_name: string, write: () => Promise<void>) => { release = write; });
  vi.stubGlobal("navigator", { locks: { request } });
  localStorage.setItem(key, JSON.stringify([{ id: "reply", kind: "quote", from: 5, to: 14, length: 30 }]));
  render(<Chat />);
  fireEvent.click(button("Save answer"));
  expect(fetch).not.toHaveBeenCalled();
  // Another tab finishes deleting the chat before this tab receives a storage event.
  localStorage.removeItem(key);
  vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 404 }));
  await act(async () => { await release(); });
  expect(localStorage.getItem(key)).toBeNull();
  expect(fetch).toHaveBeenCalledWith("/api/conversations/chat", expect.objectContaining({
    method: "HEAD", cache: "no-store",
  }));
});

test.each([{ ids: ["chat"] }, { ids: ["chat", "other"] }, { ids: undefined }])("cleanup during a lockless first save invalidates a stale check (%j)", async ({ ids }) => {
  let finish!: (response: Response) => void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue(new Response(null, { status: 404 }));
  render(<Chat />);
  fireEvent.click(button("Save answer"));
  await act(async () => { await removeHighlights(ids); });
  await act(async () => { finish(new Response(null, { status: 200 })); });
  expect(localStorage.getItem(key)).toBeNull();
  expect(screen.queryByRole("button", { name: "Chat highlights" })).toBeNull();
});

test("deleting an unrelated conversation during a first save rechecks the live chat", async () => {
  let finish!: (response: Response) => void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(<Chat />);
  fireEvent.click(button("Save answer"));
  await act(async () => { await removeHighlights(["other"]); });
  await act(async () => { finish(new Response(null, { status: 200 })); });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(readHighlights(key)).toEqual([expect.objectContaining({ kind: "answer" })]);
});

test("an unavailable service keeps a first save in the window and retries on the next edit", async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new Error("Offline"));
  render(<Chat />);
  await act(async () => { fireEvent.click(button("Save answer")); });
  expect(localStorage.getItem(key)).toBeNull();
  expect(button("Remove saved answer")).toBeTruthy();
  await act(async () => { fireEvent.click(button("Save idea")); });
  expect(readHighlights(key)).toEqual([
    expect.objectContaining({ kind: "idea" }), expect.objectContaining({ kind: "answer" }),
  ]);
});

test("a failed save cannot be replayed after a deletion in another tab", async () => {
  render(<Chat />);
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  await act(async () => { fireEvent.click(button("Save idea")); });
  expect(button("Save idea").getAttribute("aria-pressed")).toBe("true");
  await act(async () => { fireEvent.click(button("Save answer")); });
  expect(localStorage.getItem(key)).toBeNull();
  expect(screen.queryByRole("button", { name: "Chat highlights" })).toBeNull();
});

test("a queued save reads inside the chat lock and cannot replace another chat's entries", async () => {
  let release!: () => Promise<void>;
  const request = vi.fn(async (_name: string, write: () => Promise<void>) => { release = write; });
  vi.stubGlobal("navigator", { locks: { request } });
  const chat = render(<Chat />);
  fireEvent.click(button("Save answer"));
  expect(request).toHaveBeenCalledWith("cove.chat.highlights.", expect.any(Function));
  expect(readHighlights(key)).toEqual([]);

  const quote = { id: "reply", kind: "quote", from: 5, to: 14, length: 30 };
  localStorage.setItem(key, JSON.stringify([quote]));
  chat.rerender(<Chat id="other" />);
  await act(async () => { await release(); });
  expect(readHighlights(key)).toEqual([expect.objectContaining({ kind: "answer" }), quote]);
  expect(button("Save answer").getAttribute("aria-pressed")).toBe("false");
  chat.rerender(<Chat />);
  expect(button("Remove saved answer")).toBeTruthy();
});

test("repeating another window's save or removal before synchronization is idempotent", () => {
  render(<Chat />);
  const answer = { id: "reply", kind: "answer", from: 0, to: body.length, length: body.length };
  localStorage.setItem(key, JSON.stringify([answer]));
  fireEvent.click(button("Save answer"));
  expect(readHighlights(key)).toEqual([answer]);
  localStorage.removeItem(key);
  fireEvent.click(button("Remove saved answer"));
  expect(readHighlights(key)).toEqual([]);
});

test("the next edit retries a failed save without undoing another window's edits", async () => {
  const old = { id: "reply", kind: "quote", from: 5, to: 14, length: 30 };
  const added = { ...old, from: 16, to: 29 };
  localStorage.setItem(key, JSON.stringify([old]));
  const chat = render(<Chat />);
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("Quota"); });
  fireEvent.click(button("Save answer"));
  expect(readHighlights(key)).toEqual([old]);
  expect(button("Remove saved answer")).toBeTruthy();

  localStorage.setItem(key, JSON.stringify([added]));
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key })); });
  fireEvent.click(button("Save idea"));
  expect(readHighlights(key)).toEqual([
    expect.objectContaining({ kind: "idea" }), expect.objectContaining({ kind: "answer" }), added,
  ]);
  chat.rerender(<Chat id="other" />);
  chat.rerender(<Chat />);
  const panel = await openHighlights();
  expect(panel.queryByText(/only available in this window/)).toBeNull();
});

test("a failed removal survives another failed edit and is retried after storage recovers", async () => {
  const chat = render(<Chat />);
  await act(async () => { fireEvent.click(button("Save answer")); });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementationOnce(() => { throw new Error("Busy"); });
  fireEvent.click(button("Remove saved answer"));
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("Busy"); });
  fireEvent.click(button("Save idea"));
  expect(readHighlights(key)).toEqual([expect.objectContaining({ kind: "answer" })]);
  chat.rerender(<Chat id="other" />);
  chat.rerender(<Chat />);
  expect(button("Save answer")).toBeTruthy();
  expect(button("Save idea").getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(button("Save idea"));
  expect(localStorage.getItem(key)).toBeNull();
});

test("a failed read does not overwrite another window's stored highlights", () => {
  render(<Chat />);
  const quote = { id: "reply", kind: "quote", from: 5, to: 14, length: 30 };
  localStorage.setItem(key, JSON.stringify([quote]));
  vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => { throw new Error("Busy"); });
  fireEvent.click(button("Save answer"));
  expect(readHighlights(key)).toEqual([quote]);
  fireEvent.click(button("Save idea"));
  expect(readHighlights(key)).toEqual([
    expect.objectContaining({ kind: "idea" }), expect.objectContaining({ kind: "answer" }), quote,
  ]);
});

test("broken browser storage cannot inject excerpts or disable the current chat", async () => {
  localStorage.setItem(key, JSON.stringify([null, {}, {
    id: "reply", kind: "idea", from: -1, to: 3, length: 10, text: "Fake",
  }]));
  expect(readHighlights(key)).toEqual([]);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("No storage"); });
  const chat = render(<Chat />);
  await act(async () => { fireEvent.click(button("Save answer")); });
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
