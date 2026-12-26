// @vitest-environment jsdom
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Conversation, LibraryItem } from "@cove/api-contract";
import * as api from "@/api";
import * as library from "@/api/chat-library";
import * as apps from "@/components/browserapps/AppWorkspaceContext";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { highlightPrefix, writeHighlights } from "@/lib/chat/answer-highlights";
import { setupControlTests } from "@/test/control-helpers";
import type { AnswerSource } from "@/components/chat/AnswerActions";
import { RecentWork } from "./RecentWork";
import { ActiveChat, StudioContext } from "./StudioContext";

setupControlTests();
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const canvas: LibraryItem = {
  kind: "canvas", project_id: "garden", id: "c1", revision: 4,
  title: "Planting plan", body: "", paused: false, updated_at: 1000,
};
const memory: LibraryItem = {
  kind: "memory", project_id: "garden", id: "m1", revision: 2,
  title: "Watering", body: "Private instructions", paused: true, updated_at: 2000,
};
const personal = { ...memory, id: "m2", title: "Travel ideas", project_id: "", paused: false };

function chat(id: string, extra: Partial<Conversation> = {}): Conversation {
  const created_at = "2026-01-01T00:00:00Z";
  return { id, title: id, created_at, updated_at: created_at, project_id: "garden", ...extra };
}

function panel(conversations: Conversation[] = [], draft = false) {
  vi.spyOn(browserApps, "list").mockResolvedValue({ enabled:true, apps:[] });
  const getConversations = vi.spyOn(api, "getConversations").mockImplementation(async (query) =>
    conversations.filter(item => !!item.archived === !!query?.archived &&
      (!query?.projectId || item.project_id === query.projectId)),
  );
  // The service includes personal items in project library responses.
  const getLibrary = vi.spyOn(library, "getLibrary").mockImplementation(async (project, kind) =>
    [canvas, memory, personal].filter(item => (!item.project_id || item.project_id === project) && item.kind === kind),
  );
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  const closeApp = vi.fn();
  vi.spyOn(apps, "useAppWorkspace").mockReturnValue({
    close: closeApp, open: vi.fn(), expand: vi.fn(), expanded: false, select: vi.fn(), review: vi.fn(),
  });
  const close = vi.fn();
  const open = vi.fn();
  const appendDraft = vi.fn();
  const documentSource: AnswerSource | undefined = draft
    ? { messageId: "draft", conversationId: "", body: "Unsent notes", canvas }
    : undefined;
  const workspace = {
    conversations: [],
    handleSelectConversation: vi.fn(),
    setProjectPage: vi.fn(),
    setDraft: vi.fn(),
    handleSend: vi.fn(),
    isNavigating: false,
    answerTools: { documentSource, openEditor: vi.fn(), busy: false, externalBusy: false },
  };
  function view(project: string) {
    return (
      <QueryClientProvider client={client}>
        <StudioContext.Provider value={{ project, open, appendDraft }}>
          <ActiveChat.Provider value={workspace as unknown as ChatWorkspace}>
            <RecentWork close={close} />
          </ActiveChat.Provider>
        </StudioContext.Provider>
      </QueryClientProvider>
    );
  }
  const { rerender } = render(view("garden"));
  return {
    user: userEvent.setup(), close, closeApp, open, getLibrary, getConversations, workspace,
    refresh: (project = "garden") => rerender(view(project)),
    expectNoInsertion() {
      expect(appendDraft).not.toHaveBeenCalled();
      expect(workspace.setDraft).not.toHaveBeenCalled();
      expect(workspace.handleSend).not.toHaveBeenCalled();
    },
  };
}

test("saved items open by ID in the active library without inserting or sending context", async () => {
  const p = panel();
  const note = await screen.findByRole("button", { name: /Watering.*Paused memory/ });
  const plan = await screen.findByRole("button", { name: /Planting plan.*Canvas.*v4/ });
  expect(p.getLibrary).toHaveBeenCalledWith("garden", "memory");
  expect(p.getLibrary).toHaveBeenCalledWith("garden", "canvas");
  expect(screen.queryByText(personal.title)).toBeNull();
  expect(screen.queryByText(memory.body)).toBeNull();
  await p.user.click(note);
  await p.user.click(plan);
  expect(p.open.mock.calls).toEqual([
    ["memory", { itemId: memory.id }],
    ["canvas", { itemId: canvas.id }],
  ]);
  expect(p.workspace.answerTools.openEditor).not.toHaveBeenCalled();
  expect(p.workspace.handleSelectConversation).not.toHaveBeenCalled();
  p.expectNoInsertion();

  p.refresh("");
  expect(screen.queryByText(memory.title)).toBeNull();
  expect(screen.queryByText(canvas.title)).toBeNull();
  expect(p.getLibrary).toHaveBeenCalledWith("", "memory");
  expect(p.getLibrary).toHaveBeenCalledWith("", "canvas");
  await p.user.click(await screen.findByRole("button", { name: /Travel ideas.*Memory/ }));
  expect(p.open).toHaveBeenLastCalledWith("memory", { itemId: personal.id });
  p.expectNoInsertion();
});

test("Continue opens active project debates by recency and skips archived or unrelated chats", async () => {
  const p = panel([
    chat("Seed debate", { debate_id: "d1", debate_status: "paused" }),
    chat("Archive", { archived: true, debate_status: "running" }),
    chat("Personal", { project_id: "" }),
    chat("Other project", { project_id: "house", debate_status: "paused" }),
    chat("Soil debate", { debate_id: "d2", debate_status: "running", updated_at: "2026-01-02T00:00:00Z" }),
    chat("Completed", { debate_id: "d3", debate_status: "stopped" }),
  ]);
  const section = (await screen.findByRole("heading", { name: "Continue" })).closest("section")!;
  expect(p.getConversations).toHaveBeenCalledWith({ archived: false, projectId: "garden" });
  const rows = within(section).getAllByRole("button");
  expect(rows.map(row => row.textContent)).toEqual([
    expect.stringMatching(/Soil debate.*running/), expect.stringMatching(/Seed debate.*paused/),
  ]);
  expect(screen.queryByText(/Archive|Personal|Other project/)).toBeNull();
  expect(screen.getAllByText("Seed debate")).toHaveLength(1);
  expect(screen.getByText("Completed")).toBeTruthy();
  await p.user.click(rows[1]);
  expect(p.close).toHaveBeenCalledOnce();
  expect(p.workspace.handleSelectConversation).toHaveBeenCalledWith("Seed debate", undefined);
  p.expectNoInsertion();
});

test("personal recent work excludes project chats and drafts with unknown ownership", async () => {
  const p = panel([chat("Project chat"), chat("My chat", { project_id: "" })], true);
  const draft = p.workspace.answerTools.documentSource!;
  draft.conversationId = "missing";
  delete draft.canvas;
  p.refresh("");
  expect(await screen.findByText("My chat")).toBeTruthy();
  expect(screen.queryByText("Project chat")).toBeNull();
  expect(screen.queryByText("Working draft")).toBeNull();
});

test("debates beyond the Continue limit remain in recent conversations", async () => {
  panel(["First", "Second", "Third", "Fourth"].map(id => chat(id, { debate_status: "paused" })));
  const section = (await screen.findByRole("heading", { name: "Continue" })).closest("section")!;
  expect(within(section).getAllByRole("button")).toHaveLength(3);
  const recent = screen.getByRole("heading", { name: "Project conversations" }).closest("section")!;
  expect(within(recent).getByText("Fourth")).toBeTruthy();
});

test("a highlighted conversation navigates to the saved message without copying its contents", async () => {
  writeHighlights(highlightPrefix + "Harvest", [
    { id: "answer-7", kind: "answer", from: 0, to: 50, length: 50 },
  ]);
  const p = panel([chat("Harvest")]);
  await p.user.click(await screen.findByRole("button", { name: /Harvest.*Highlight/ }));
  expect(p.workspace.handleSelectConversation).toHaveBeenCalledWith("Harvest", "answer-7");
  expect(p.close).toHaveBeenCalledOnce();
  p.expectNoInsertion();
});

test("the window draft reopens the same document only when the editor is available", async () => {
  const p = panel([], true);
  const tools = p.workspace.answerTools;
  const button = screen.getByRole("button", { name: /Planting plan.*This window/ });
  tools.externalBusy = true;
  p.refresh();
  await p.user.click(button);
  expect(p.close).not.toHaveBeenCalled();
  expect(p.closeApp).not.toHaveBeenCalled();
  expect(tools.openEditor).not.toHaveBeenCalled();
  tools.externalBusy = false;
  p.refresh();
  await p.user.click(button);
  expect(p.close).toHaveBeenCalledOnce();
  expect(p.closeApp).toHaveBeenCalledOnce();
  expect(p.workspace.setProjectPage).toHaveBeenCalledWith(undefined);
  expect(tools.openEditor).toHaveBeenCalledOnce();
  expect(tools.openEditor.mock.calls[0][0]).toBe(tools.documentSource);
  expect(p.workspace.handleSelectConversation).not.toHaveBeenCalled();
  p.expectNoInsertion();

  p.refresh("another-project");
  expect(screen.queryByText("This window")).toBeNull();
  p.refresh("");
  expect(screen.queryByText("This window")).toBeNull();
});

test("Mini App activity is personal and ignores captions for replaced copies", async () => {
  const p = panel();
  const copy = { id:"11111111-1111-4111-8111-111111111111", generation:1, enabled:true, name:"Cue Room" } as BrowserApp;
  const stale = { ...copy, id:"22222222-2222-4222-8222-222222222222", generation:2, name:"Other copy" };
  vi.mocked(browserApps.list).mockResolvedValue({ enabled:true, apps:[copy, stale] });
  const result = { generation:1, background:0, waiting:0, failed:false, pendingUpgrade:false, approval:false, running:false, note:"One cue to review" };
  vi.spyOn(browserApps, "status").mockResolvedValue({ [copy.id]:result, [stale.id]:result });
  expect(browserApps.list).not.toHaveBeenCalled();
  p.refresh("");
  expect(await screen.findByText(result.note)).toBeTruthy();
  expect(screen.queryByText("Other copy")).toBeNull();
  p.refresh("garden");
  expect(screen.queryByText(result.note)).toBeNull();
  p.expectNoInsertion();
});
