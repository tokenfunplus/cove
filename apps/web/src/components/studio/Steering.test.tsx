// @vitest-environment jsdom
import { WorkspaceActiveContext } from "@/lib/workspace-active";
import { StrictMode } from "react";
import { createComposerDraft } from "@/hooks/chat/use-composer-draft";
import { afterEach, test, expect, vi } from "vitest";
import { cleanup, render, renderHook, screen, fireEvent, act } from "@testing-library/react";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { ActiveChat } from "./StudioContext";
import { Steering } from "./Steering";
import {
  setInteractiveDraftDirty,
  useInteractiveDraftWarning,
} from "@/lib/chat/interactive-drafts";
afterEach(cleanup);

function scenario() {
  const { profile, conversation, pendingBatch, completedBatch, completedView, models } =
    createWorkspaceFixture();
  const handleSend = vi.fn();
  const w = {
    selectedId: conversation.id,
    conversationView: conversation,
    providerProfiles: [profile],
    activeModelSet: [{ providerId: profile.id, modelId: models[0] }],
    generationBatch: { ...pendingBatch, submitted_prompt: "Original" },
    liveTurn: { batchId: pendingBatch.id, userBody: "Original" },
    attachmentDraft: { attachments: [] },
    draft: createComposerDraft(),
    webSearch: { enabled: false },
    selectionStatus: "ready",
    connection: "ready",
    handleSend,
    pendingSubmissionRef: {},
    isSending: true,
  } as unknown as ChatWorkspace;
  function ui(workspace: ChatWorkspace, visible = true) {
    return (
      <StrictMode>
        <WorkspaceActiveContext.Provider value={visible}>
          <ActiveChat.Provider value={workspace}>
            <Steering />
          </ActiveChat.Provider>
        </WorkspaceActiveContext.Provider>
      </StrictMode>
    );
  }
  const app = render(ui(w));
  fireEvent.click(screen.getByText("Steer reply"));
  fireEvent.change(screen.getByLabelText("Steering instruction"), {
    target: { value: "One more question" },
  });
  fireEvent.click(screen.getByText("Send next"));
  const finish = (changes: Partial<ChatWorkspace> = {}) =>
    app.rerender(
      ui({
        ...w,
        isSending: false,
        generationBatch: completedBatch,
        conversationView: completedView,
        ...changes,
      }),
    );
  return { finish, handleSend, profile, completedView, hide: () => app.rerender(ui(w, false)) };
}
test("a completed matching turn consumes the queued instruction exactly once", () => {
  const { finish, handleSend } = scenario();
  expect(handleSend).not.toHaveBeenCalled();
  finish();
  finish();
  expect(handleSend).toHaveBeenCalledTimes(1);
  expect(handleSend).toHaveBeenCalledWith(
    expect.objectContaining({
      body: "One more question",
      conversationId: "conversation-one",
      steering: { generation_id: "generation-0", provider_updated_at: expect.any(String) },
    }),
  );
});
test("a changed destination leaves the instruction unsent even when changed back", () => {
  const { finish, handleSend, profile } = scenario();
  finish({ providerProfiles: [{ ...profile, endpoint: "https://changed.example" }] });
  finish();
  expect(handleSend).not.toHaveBeenCalled();
  expect(screen.getByText("Add to draft")).toBeTruthy();
});
test("cancelling a queue prevents delivery on completion", () => {
  const { finish, handleSend } = scenario();
  fireEvent.click(screen.getByText("Cancel queue"));
  expect((screen.getByLabelText("Steering instruction") as HTMLTextAreaElement).value).toBe(
    "One more question",
  );
  finish();
  expect(handleSend).not.toHaveBeenCalled();
});
test("a hidden chat workspace cannot dispatch a queued follow-up on return", () => {
  const { finish, handleSend, hide } = scenario();
  hide();
  finish();
  expect(handleSend).not.toHaveBeenCalled();
  expect(screen.getByText("Add to draft")).toBeTruthy();
});
test.each(["retry", "verification"])(
  "a changed or unconfirmed attempt holds the instruction (%s)",
  (reason) => {
    const { finish, handleSend, completedView } = scenario();
    const generation = completedView.generation_batches![0].targets[0].generation;
    if (reason === "retry") generation.id = "other-attempt";
    else generation.verification = { status: "pending" };
    finish();
    expect(handleSend).not.toHaveBeenCalled();
    expect(screen.getByText("Add to draft")).toBeTruthy();
  },
);
test("navigation protects a cancelled note until dismissal", () => {
  const { result } = renderHook(() => useInteractiveDraftWarning());
  const { finish, handleSend } = scenario();
  expect(result.current).toBe(true);
  fireEvent.click(screen.getByText("Cancel queue"));
  finish();
  expect(result.current).toBe(true);
  fireEvent.click(screen.getByText("Dismiss"));
  expect(result.current).toBe(false);
  expect(handleSend).not.toHaveBeenCalled();
});

test("a navigation confirmation holds the queue even when dismissed", () => {
  const { finish, handleSend } = scenario();
  finish({ confirmation: { kind: "new", stopGeneration: true, discardDraft: true } });
  finish();
  expect(handleSend).not.toHaveBeenCalled();
  expect(screen.getByText("Add to draft")).toBeTruthy();
});

test("a separate interactive draft still prevents a queued send", () => {
  const { finish, handleSend } = scenario();
  try {
    act(() => setInteractiveDraftDirty("separate", true));
    finish();
    expect(handleSend).not.toHaveBeenCalled();
  } finally {
    act(() => setInteractiveDraftDirty("separate", false));
  }
});

test("a new unsent draft prevents background submission", () => {
  const { finish, handleSend } = scenario();
  finish({ draft: createComposerDraft("Changed draft") });
  expect(handleSend).not.toHaveBeenCalled();
});
