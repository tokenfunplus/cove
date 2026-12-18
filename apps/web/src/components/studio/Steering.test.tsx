// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, test, expect, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { ActiveChat } from "./StudioContext";
import { Steering } from "./Steering";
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
    draft: "",
    webSearch: { enabled: false },
    selectionStatus: "ready",
    connection: "ready",
    handleSend,
    pendingSubmissionRef: {},
    isSending: true,
  } as unknown as ChatWorkspace;
  function ui(workspace: ChatWorkspace) {
    return (
      <StrictMode>
        <ActiveChat.Provider value={workspace}>
          <Steering />
        </ActiveChat.Provider>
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
  return { finish, handleSend, profile };
}
test("a completed matching turn consumes the queued instruction exactly once", () => {
  const { finish, handleSend } = scenario();
  expect(handleSend).not.toHaveBeenCalled();
  finish();
  finish();
  expect(handleSend).toHaveBeenCalledTimes(1);
  expect(handleSend).toHaveBeenCalledWith(
    expect.objectContaining({ body: "One more question", conversationId: "conversation-one" }),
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
test("a new unsent draft prevents background submission", () => {
  const { finish, handleSend } = scenario();
  finish({ draft: "Changed draft" });
  expect(handleSend).not.toHaveBeenCalled();
});
