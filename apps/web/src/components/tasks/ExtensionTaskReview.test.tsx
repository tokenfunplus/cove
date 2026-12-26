// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { localSuggestions } from "@/api/local-suggestions";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { ExtensionTaskReview } from "./ExtensionTaskReview";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function fixture() {
  return {
    extensionTask: {
      conversationId: "chrome",
      text: "Whenever I share a receipt, save a memory and summarize it.",
    },
    selectedId: "chrome",
    conversationView: {
      id: "chrome", kind: "browser" as const, title: "Ask Cove in Chrome",
      messages: [], created_at: "", updated_at: "",
    },
    projectPage: undefined,
    conversationError: null,
    isLoadingConversation: false,
    attachmentDraft: { attachments: [] } as unknown as AttachmentDraft,
    closeExtensionTask: vi.fn(),
    setFeedback: vi.fn(),
  };
}

test("Chrome text waits for the paired chat and opens as editable input, even when it describes a skill", async () => {
  const workspace = fixture();
  const append = vi.fn();
  const skills = vi.spyOn(localSuggestions, "skills").mockResolvedValue([]);
  const save = vi.spyOn(localSuggestions, "save");
  const view = render(<ExtensionTaskReview
    workspace={{ ...workspace, conversationView: undefined, isLoadingConversation: true }}
    append={append}
  />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(workspace.closeExtensionTask).not.toHaveBeenCalled();
  view.rerender(<ExtensionTaskReview workspace={workspace} append={append} />);
  const field = await screen.findByRole("textbox", { name: "Selected text" });
  expect((field as HTMLTextAreaElement).value).toBe(workspace.extensionTask.text);
  expect(skills).toHaveBeenCalledWith("chrome", undefined, expect.any(AbortSignal));
  expect(append).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "Edited in Cove" } });
  fireEvent.click(screen.getByRole("button", { name: "Add result to draft" }));
  expect(append).toHaveBeenCalledWith("Edited in Cove");
  expect(workspace.closeExtensionTask).toHaveBeenCalledOnce();
});

test("a busy chat keeps edits visible until text can be added", async () => {
  const workspace = fixture();
  const append = vi.fn();
  vi.spyOn(localSuggestions, "skills").mockResolvedValue([]);
  const view = render(<ExtensionTaskReview workspace={workspace} append={append} />);
  const field = await screen.findByRole("textbox", { name: "Selected text" });
  fireEvent.change(field, { target: { value: "Keep this edit" } });
  view.rerender(<ExtensionTaskReview workspace={workspace} />);
  expect(screen.getByRole("status").textContent).toContain("Chat is busy");
  const add = screen.getByRole("button", { name: "Add result to draft" });
  expect(add.hasAttribute("disabled")).toBe(true);
  expect(screen.getByDisplayValue("Keep this edit")).toBe(field);
  expect(workspace.closeExtensionTask).not.toHaveBeenCalled();
  view.rerender(<ExtensionTaskReview workspace={workspace} append={append} />);
  fireEvent.click(add);
  expect(append).toHaveBeenCalledExactlyOnceWith("Keep this edit");
});

test.each(["other", "missing", "archived"])("a %s destination discards the task without touching a draft", (reason) => {
  const workspace = fixture();
  const append = vi.fn();
  render(<ExtensionTaskReview
    workspace={{
      ...workspace,
      selectedId: reason === "other" ? "other" : "chrome",
      conversationView: reason === "missing" ? undefined : { ...workspace.conversationView, archived: reason === "archived" },
    }}
    append={append}
  />);
  expect(workspace.closeExtensionTask).toHaveBeenCalledOnce();
  expect(workspace.setFeedback).toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(append).not.toHaveBeenCalled();
});
