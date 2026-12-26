// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import type { GenerationBatch } from "@cove/api-contract";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { setupControlTests } from "@/test/control-helpers";
import type { AppSuggestionInput } from "@/lib/chat/app-suggestions";
import { setAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import { ConversationPanel } from "./ConversationPanel";

setupControlTests();
afterEach(cleanup);
vi.mock("./SuggestedAppAction", () => ({
  SuggestedAppAction: ({ input }: { input: AppSuggestionInput }) => <button>{input.instruction}</button>,
}));

test("a suggestion uses the submitted batch prompt and the search policy for that turn", async () => {
  const { completedView, completedBatch } = createWorkspaceFixture();
  const cache = new QueryClient();
  const submitted = "Make a shopping list.";
  const batch = { ...completedBatch, submitted_prompt: submitted };
  const panel = (current: GenerationBatch) => (
    <QueryClientProvider client={cache}>
      <ConversationPanel
        view={completedView}
        generationBatches={[current]}
        webSearch={{ enabled: true, busy: false, toggle: vi.fn() }}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(panel(batch));
  expect(await screen.findByRole("button", { name: submitted })).toBeTruthy();
  rerender(panel({ ...batch, submitted_prompt: undefined }));
  expect(screen.queryByRole("button", { name: submitted })).toBeNull();
  rerender(
    panel({
      ...batch,
      web_search: {
        provider: "tavily",
        max_searches: 3,
        max_pages: 5,
        max_rounds: 8,
        max_results: 5,
        timeout_seconds: 90,
        depth: "standard",
      },
    }),
  );
  expect(screen.queryByRole("button", { name: submitted })).toBeNull();
});

test("an interactive answer does not hide a standalone request", async () => {
  const { completedView, completedBatch } = createWorkspaceFixture();
  const submitted = "Plan 3 reading sessions.";
  const view = {
    ...completedView,
    messages: completedView.messages.map(message => message.role === "assistant"
      ? { ...message, body: 'Answer\n```cove-ui\n{"title":"Generated UI"}\n```' }
      : message),
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConversationPanel
        view={view}
        generationBatches={[{ ...completedBatch, interactive: true, submitted_prompt: submitted }]}
      />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("button", { name: submitted })).toBeTruthy();
});

function renderFollowUp(prompt = "Compare trains and buses.") {
  const { completedView, completedBatch } = createWorkspaceFixture();
  const view = {
    ...completedView,
    messages: completedView.messages.map((message) =>
      message.role === "assistant"
        ? { ...message, body: "Trains are generally faster. Buses offer a wider choice of stops." }
        : message,
    ),
  };
  const batch = {
    ...completedBatch,
    selected_generation_id: completedBatch.targets[0].generation.id,
    submitted_prompt: prompt,
  };
  const change = vi.fn();
  const send = vi.fn();
  const cache = new QueryClient();
  const panel = (draft = "", sending = false) => (
    <QueryClientProvider client={cache}>
      <ConversationPanel
        view={view}
        generationBatches={[batch]}
        draft={draft}
        isSending={sending}
        onDraftChange={change}
        onSend={send}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(panel());
  const input = document.querySelector<HTMLTextAreaElement>("#generation-input")!;
  return { change, send, input, update: (draft: string, sending = false) => rerender(panel(draft, sending)) };
}

test("Tab inserts only the visible local suggestion without submitting or overwriting a draft", () => {
  const { input, change, send, update } = renderFollowUp();
  const text = input.placeholder;
  expect(text).toBe("Which would you choose and why?");
  expect(input.value).toBe("");
  expect(fireEvent.keyDown(input, { key: "Tab", shiftKey: true })).toBe(true);
  expect(fireEvent.keyDown(input, { key: "Tab", ctrlKey: true })).toBe(true);
  expect(fireEvent.keyDown(input, { key: "Tab", keyCode: 229 })).toBe(true);
  expect(change).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(false);
  expect(change).toHaveBeenCalledWith(text);
  update("My own question");
  expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
  expect(change).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
});

test.each(["escape", "composition", "typing"])("hide a follow-up for the turn after %s", (method) => {
  const { input, change, send, update } = renderFollowUp(
    "\u5e2e\u6211\u6bd4\u8f83\u8fd9\u4e24\u4e2a\u65b9\u6848",
  );
  expect(input.placeholder).toBe("\u4f60\u66f4\u63a8\u8350\u54ea\u4e2a\uff1f\u4e3a\u4ec0\u4e48\uff1f");
  if (method === "escape") fireEvent.keyDown(input, { key: "Escape" });
  if (method === "composition") {
    fireEvent.compositionStart(input);
    expect(fireEvent.keyDown(input, { key: "Tab", isComposing: true })).toBe(true);
    fireEvent.compositionEnd(input);
  }
  if (method === "typing") fireEvent.change(input, { target: { value: "draft" } });
  update("");
  expect(screen.queryByLabelText("Insert suggested reply")).toBeNull();
  expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
  expect(change).not.toHaveBeenCalledWith(
    "\u4f60\u66f4\u63a8\u8350\u54ea\u4e2a\uff1f\u4e3a\u4ec0\u4e48\uff1f",
  );
  expect(send).not.toHaveBeenCalled();
});

test("no placeholder action in small talk, while writing or while a reply is pending", () => {
  const { input, update } = renderFollowUp("Hello");
  expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
  update("work in progress");
  expect(screen.queryByLabelText("Insert suggested reply")).toBeNull();
  update("", true);
  expect(screen.queryByLabelText("Insert suggested reply")).toBeNull();
});

test("local follow-ups do not depend on Mini App suggestions", () => {
  setAppSuggestionsPreference(false);
  try {
    const { input, change, send } = renderFollowUp();
    expect(input.placeholder).toBe("Which would you choose and why?");
    fireEvent.keyDown(input, { key: "Tab" });
    expect(change).toHaveBeenCalledWith("Which would you choose and why?");
    expect(send).not.toHaveBeenCalled();
  } finally {
    cleanup();
    setAppSuggestionsPreference(true);
  }
});
