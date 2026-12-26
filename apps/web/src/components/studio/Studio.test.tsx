// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setupControlTests } from "@/test/control-helpers";
import * as api from "@/api/chat-library";
import * as projects from "@/api/projects";
import * as local from "@/api/hooks/useLocalModels";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import {
  useArenaState,
  ArenaContext,
  BlindReplies,
  Ranking,
  shuffleReplies,
  comparisonRequest,
  comparisonPassages,
} from "./Arena";
import { CanvasPreview } from "./CanvasPreview";
import { LibraryPanel } from "./LibraryPanel";
import { StudioContext } from "./StudioContext";
import { TemporaryChat, temporaryBudget } from "./TemporaryChat";
import { ContinueCard } from "./ContinueCard";
import { harborLight } from "../chat/SkinIllustration";
import { conversationTimeline } from "@/lib/chat/timeline";
import { readPosition, savePosition, removeReadingData } from "@/lib/chat/reading";
import { ModelComparisonResultGrid, useComparisonTabs, type Reply } from "../chat/ModelComparison";
import { englishConversationCopy } from "@/messages";

setupControlTests();
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

test("blind replies stay shuffled across streaming and saving, with a separate local vote", async () => {
  const user = userEvent.setup();
  const fixture = createWorkspaceFixture(2);
  const replies: Reply[] = fixture.completedBatch.targets.map((target, i) => ({
    key: target.id,
    position: i,
    providerId: target.provider_id,
    card: {
      targetId: target.id,
      modelId: target.model_id,
      providerName: "Harbor",
      phase: "completed",
      body: "Reply " + i,
      selected: false,
      answer: { messageId: "answer-" + i, conversationId: "example", body: "Reply " + i },
    },
  }));
  const ordered = shuffleReplies(replies, "batch", 43);
  expect(shuffleReplies(replies, "batch", 43)).toEqual(ordered);
  expect(replies[0].position).toBe(0);
  function Fixture() {
    const state = useArenaState();
    return (
      <ArenaContext.Provider value={state}>
        <Ranking />
        {state.hidden("batch") && <BlindReplies round="batch" replies={replies} terminal />}
      </ArenaContext.Provider>
    );
  }
  render(<Fixture />);
  await user.click(screen.getByRole("checkbox", { name: "Blind comparison" }));
  expect(screen.getByText("Reply 0")).toBeTruthy();
  expect(screen.queryByText(/Harbor/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Pick Answer B" }));
  expect(screen.getByText(/Harbor/)).toBeTruthy();
  expect(localStorage.getItem("cove.arena.vote.batch")).not.toContain("Reply");
  await user.click(screen.getByText("Compare by task"));
  expect(screen.getByText("General · 1 vote")).toBeTruthy();
  expect(localStorage.getItem("cove.arena.match.batch")).not.toContain("Reply");
  await user.click(screen.getByText("Reset picks"));
  await user.click(screen.getByText("Confirm reset"));
  expect(localStorage.getItem("cove.arena.vote.batch")).toBeNull();
  expect(localStorage.getItem("cove.arena.match.batch")).toBeNull();
});

test("delayed storage notifications preserve the current Arena vote and its exact reply badge", async () => {
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const key = "cove.arena.vote." + completedBatch.client_request_id;
  const notify = (key: string | null, newValue: string | null) =>
    fireEvent(window, new StorageEvent("storage", { key, newValue }));
  function Fixture() {
    const arena = useArenaState();
    const tabs = useComparisonTabs(completedView.id);
    return (
      <ArenaContext.Provider value={arena}>
        <ModelComparisonResultGrid tabs={tabs} batch={completedBatch}
          messages={completedView.messages} copy={englishConversationCopy} />
      </ArenaContext.Provider>
    );
  }
  render(<Fixture />);
  fireEvent.click(screen.getByRole("button", { name: "Arena" }));
  const pick = await screen.findByRole("button", { name: "Pick Answer A" });
  const target = pick.closest("article")!.dataset.generationTarget;
  localStorage.setItem(key, "Other window");
  fireEvent.click(pick);
  notify(key, "Other window");
  expect(screen.getByText("Your pick").closest("article")!.dataset.generationTarget).toBe(target);
  notify(key, null);
  expect(screen.getByText("Your pick")).toBeTruthy();
  notify(null, null);
  expect(screen.getByText("Your pick").closest("article")!.dataset.generationTarget).toBe(target);

  localStorage.setItem(key, "Other window");
  vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => { throw new Error("Unavailable"); });
  notify(key, "Other window");
  expect(screen.getByText("Your pick")).toBeTruthy();
  notify(key, "Other window");
  expect(screen.queryByText("Your pick")).toBeNull();
  expect(screen.getByText("Picked model · Other window")).toBeTruthy();
  localStorage.removeItem(key);
  notify(key, null);
  expect(screen.queryByText("Picked model · Other window")).toBeNull();
  localStorage.setItem(key, "New vote");
  notify(key, "New vote");
  expect(screen.getByText("Picked model · New vote")).toBeTruthy();
  localStorage.clear();
  notify(null, null);
  expect(screen.queryByText("Picked model · New vote")).toBeNull();
});

test("blind comparisons allow individual cancellation and do not count failed verification", async () => {
  const stop = vi.fn();
  const replies: Reply[] = ["streaming", "completed"].map((phase, position) => ({
    key: String(position),
    position,
    providerId: "private",
    cancelId: "stop-" + position,
    card: {
      targetId: String(position),
      modelId: "private",
      phase: phase as "streaming" | "completed",
      selected: false,
      body: "<think>hidden</think>Text " + position,
      answer: { messageId: "a" + position, conversationId: "chat", body: "Text " + position },
    },
  }));
  function Fixture({ terminal }: { terminal: boolean }) {
    const state = useArenaState();
    return (
      <ArenaContext.Provider value={state}>
        <BlindReplies replies={replies} round="round" terminal={terminal} stop={stop} />
      </ArenaContext.Provider>
    );
  }
  const { rerender } = render(<Fixture terminal={false} />);
  expect(screen.getByText("Text 0")).toBeTruthy();
  expect(screen.queryByText(/private|hidden/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Stop Answer/ }));
  expect(stop).toHaveBeenCalledWith("stop-0");
  replies[0].card.phase = "completed";
  replies[0].card.verification = { status: "failed" };
  rerender(<Fixture terminal />);
  expect(screen.getByText(/Verification failed/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Pick Answer/ })).toBeNull();
});

test("selecting passages preserves blank lines inside fenced code", () => {
  const block = "~~~js\nconst a = 1;\n\nconst b = 2;\n~~~";
  expect(comparisonPassages("Intro\n\n" + block + "\n\nAfter")).toEqual(["Intro", block, "After"]);
});

test("temporary transcript limits include earlier replies and UTF-8 bytes", () => {
  expect(temporaryBudget(["\uD83C\uDF0A", "OK"]).bytes).toBe(131072 - 6);
  expect(temporaryBudget(Array(62).fill("a")).full).toBe(false);
  expect(temporaryBudget(Array(64).fill("a")).full).toBe(true);
});

test("comparison prompts are editable, attributed text", () => {
  const replies = [
    { name: "West", text: "Oak" },
    { name: "East", text: "Elm" },
  ];
  expect(comparisonRequest(replies, false)).toContain("Answer 2 (East)\nElm");
  expect(comparisonRequest(replies.slice(0, 1), true)).not.toContain("Elm");
});

test("HTML reading preview removes active content and external resources", () => {
  const { container } = render(
    <CanvasPreview
      body={
        '<main><h1>Plan</h1><script>bad()</script><img src="https://example.test/asset"><a href="https://example.test">More</a><table><tr><td style="color:red" onclick="bad()">Day one</td></tr></table></main>'
      }
    />,
  );
  expect(container.querySelector("td")?.textContent).toBe("Day one");
  expect(container.querySelector("img,script,a,iframe,[onclick],[style]")).toBeNull();
  expect(container.textContent).not.toContain("bad()");
});

test("project memory can pause, resume and enter a draft only on request", async () => {
  const user = userEvent.setup();
  let item = {
    id: "m",
    kind: "memory" as const,
    revision: 1,
    updated_at: 1,
    project_id: "p",
    title: "Language",
    body: "Use clear examples.",
    paused: false,
  };
  vi.spyOn(projects, "getProjects").mockResolvedValue([]);
  const list = vi.spyOn(api, "getLibrary").mockImplementation(async () => [item]);
  vi.spyOn(api, "saveItem").mockImplementation(
    async (next) =>
      (item = { ...next, kind: "memory", updated_at: 2, revision: item.revision + 1 }),
  );
  const appendDraft = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StudioContext.Provider value={{ project: "p", open: vi.fn(), appendDraft }}>
        <LibraryPanel kind="memory" close={vi.fn()} />
      </StudioContext.Provider>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole("button", { name: "Pause" }));
  expect(list).toHaveBeenCalledWith("p", "memory");
  await waitFor(() =>
    expect((screen.getByText("Add to draft") as HTMLButtonElement).disabled).toBe(true),
  );
  await user.click(await screen.findByText("Resume"));
  await waitFor(() =>
    expect((screen.getByText("Add to draft") as HTMLButtonElement).disabled).toBe(false),
  );
  expect(appendDraft).not.toHaveBeenCalled();
  await user.click(screen.getByText("Add to draft"));
  await waitFor(() =>
    expect(appendDraft).toHaveBeenCalledWith("[Project memory · Language]\nUse clear examples."),
  );
  item = { ...item, revision: item.revision + 1, paused: true };
  await user.click(screen.getByText("Add to draft"));
  await screen.findByText(/This memory changed/);
  expect(appendDraft).toHaveBeenCalledTimes(1);
});

test.each(["memory", "canvas"] as const)(
  "a refreshed %s revision requires new deletion consent",
  async (kind) => {
    const user = userEvent.setup();
    const cache = new QueryClient();
    const item = {
      id: "entry",
      revision: 1,
      kind,
      updated_at: 1,
      project_id: "",
      title: "Notes",
      body: "Text",
      paused: false,
    };
    vi.spyOn(api, "getLibrary").mockResolvedValue([item]);
    const deleted = vi.spyOn(api, "deleteItem").mockResolvedValue({});
    render(
      <QueryClientProvider client={cache}>
        <StudioContext.Provider value={{ project: "", open: vi.fn() }}>
          <LibraryPanel kind={kind} close={vi.fn()} />
        </StudioContext.Provider>
      </QueryClientProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "Delete Notes" }));
    expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
    const next = { ...item, revision: 2 };
    cache.setQueryData([...api.libraryKey, "", kind], [next]);
    await screen.findByText(/Review the latest version before deleting/);
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(deleted).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete Notes" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deleted).toHaveBeenCalledWith(next));
  },
);

test("temporary dialog owns the transcript and cancels work on close", async () => {
  const user = userEvent.setup();
  vi.spyOn(local, "useLocalModels").mockReturnValue({
    data: [{ role: "chat", state: "installed", runtime_ready: true, id: "managed" }],
  } as ReturnType<typeof local.useLocalModels>);
  const ask = vi
    .spyOn(api, "temporaryChat")
    .mockResolvedValueOnce({ answer: "Reply" })
    .mockImplementation(() => new Promise(() => {}));
  const { unmount } = render(<TemporaryChat discover={vi.fn()} />);
  const input = screen.getByRole("textbox");
  await user.type(input, "Hello{Enter}");
  await screen.findByText("Reply");
  await user.type(input, "Next{Enter}");
  expect(ask.mock.calls[1].slice(0, 2)).toEqual(["managed", ["Hello", "Reply", "Next"]]);
  unmount();
  expect(ask.mock.calls[1][2].aborted).toBe(true);
  expect(localStorage.length).toBe(0);
});

test("restarting a temporary chat clears the draft and previous transcript", async () => {
  vi.spyOn(local, "useLocalModels").mockReturnValue({
    data: [{ role: "chat", state: "installed", runtime_ready: true, id: "managed" }],
  } as ReturnType<typeof local.useLocalModels>);
  const ask = vi.spyOn(api, "temporaryChat").mockResolvedValue({ answer: "Reply" });
  render(<TemporaryChat discover={vi.fn()} />);
  const input = screen.getByRole("textbox") as HTMLTextAreaElement;
  const user = userEvent.setup();
  await user.type(input, "First{Enter}");
  await screen.findByText("Reply");
  await user.type(input, "Unsent");
  await user.click(screen.getByText("Clear chat and restart"));
  expect(input.value).toBe("");
  expect(screen.queryByText("Reply")).toBeNull();
  await user.type(input, "Fresh{Enter}");
  expect(ask.mock.calls[1][1]).toEqual(["Fresh"]);
});

test("pagehide discards temporary work and late completion cannot unlock a new request", async () => {
  vi.spyOn(local, "useLocalModels").mockReturnValue({
    data: [{ role: "chat", state: "installed", runtime_ready: true, id: "managed" }],
  } as ReturnType<typeof local.useLocalModels>);
  let reply!: (result: { answer: string }) => void;
  const ask = vi
    .spyOn(api, "temporaryChat")
    .mockResolvedValueOnce({ answer: "First answer" })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = resolve;
        }),
    )
    .mockImplementation(() => new Promise(() => {}));
  render(<TemporaryChat discover={vi.fn()} />);
  const input = screen.getByRole("textbox") as HTMLTextAreaElement;
  const user = userEvent.setup();
  await user.type(input, "First{Enter}");
  await screen.findByText("First answer");
  await user.type(input, "Second{Enter}");
  fireEvent(window, new Event("pagehide"));
  expect(ask.mock.calls[1][2].aborted).toBe(true);
  expect(input.value).toBe("");
  expect(screen.queryByText("First answer")).toBeNull();
  await user.type(input, "New{Enter}");
  expect(ask.mock.calls[2][1]).toEqual(["New"]);
  await act(async () => reply({ answer: "Old answer" }));
  expect(screen.queryByText("Old answer")).toBeNull();
  expect(input.disabled).toBe(true);
  await user.click(screen.getByLabelText("Stop temporary chat"));
  expect(ask.mock.calls[2][2].aborted).toBe(true);
});

test("outlines use local chapter breaks and reset references on chat deletion", () => {
  const entries = conversationTimeline({
    ...createWorkspaceFixture().conversation,
    messages: Array.from({ length: 7 }, (_, i) => ({
      role: "user" as const,
      body: "Question " + i,
      id: String(i),
      conversation_id: "thread",
      created_at: new Date(i < 6 ? i * 1000 : 7200000).toISOString(),
    })),
  });
  expect(entries.filter((e) => e.chapter).map((e) => e.id)).toEqual(["0", "5", "6"]);
  const go = vi.fn();
  render(
    <ContinueCard
      id="thread"
      entries={entries}
      updated="2020-01-01"
      go={go}
      searching={false}
      resume={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Mark decision .*Question 2/ }));
  fireEvent.click(screen.getByText("Decisions · 1"));
  fireEvent.click(screen.getByText("Question 2"));
  expect(go).toHaveBeenCalledWith("2");
  savePosition("thread", { key: "2", index: 1, offset: -20 });
  expect(readPosition("thread")?.offset).toBe(-20);
  expect(JSON.stringify(localStorage)).not.toContain("Question");
  removeReadingData(["thread"]);
  expect(readPosition("thread")).toBeUndefined();
  expect(localStorage.getItem("cove.decisions.thread")).toBeNull();
});
test("harbor light follows the local time", () => {
  expect([3, 7, 12, 18, 21].map(harborLight)).toEqual(["night", "dawn", "day", "sunset", "night"]);
});
