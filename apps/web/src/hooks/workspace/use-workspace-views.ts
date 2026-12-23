import { useLayoutEffect, useRef, useState } from "react";
import { cardBlock, type ConversationView } from "@cove/api-contract";
import { useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { useCommittedEvent } from "@/hooks/use-committed-event";
import type { ChatWorkspace } from "./use-chat-workspace";

export type WorkspaceView = "chat" | "workbench" | "debate";

// A comparison needs an explicit answer choice. Never pick a model for the user.
function latestAnswer(chat?: ConversationView) {
  const message = chat?.messages.at(-1);
  const batch = chat?.generation_batches?.at(-1);
  if (!chat || !message || message.role !== "assistant" || message.body.length > 120000 ||
    batch?.state !== "completed" || batch.targets.length !== 1 ||
    (batch.interactive && cardBlock(message.body))) return;
  const generation = batch.targets[0]!.generation;
  if (generation.state !== "completed" || generation.assistant_message_id !== message.id ||
    generation.configuration_snapshot.mini_app || generation.verification?.status === "pending" ||
    generation.verification?.status === "failed") return;
  return {
    messageId: message.id,
    conversationId: chat.id,
    saveProjectId: chat.project_id ?? "",
    body: message.body,
    snapshot: message.provider_snapshot ?? generation.snapshot,
  };
}

export function useWorkspaceViews(workspace: ChatWorkspace, newDebate: () => void) {
  const { answerTools: tools, conversationView, conversations, selectedId } = workspace;
  const apps = useAppWorkspace()!;
  const inDebate = Boolean(conversationView?.debate_id);
  const inWorkbench = !inDebate && !apps.panel && tools.open && tools.tab === "write";
  const view: WorkspaceView = inDebate ? "debate" : inWorkbench ? "workbench" : "chat";
  const lastChat = useRef<string>(undefined);
  const [lastDebate, setLastDebate] = useState<string>();
  const [wideDebate, setWideDebate] = useState<string>();
  const [workbenchTarget, setWorkbenchTarget] = useState<string>();
  const [showHistory, setShowHistory] = useState(false);

  // Only return to sessions visited in this window that are still in the current list.
  useLayoutEffect(() => {
    if (!conversationView || conversationView.id !== selectedId) return;
    if (conversationView.debate_id) setLastDebate(selectedId);
    else lastChat.current = selectedId;
  }, [conversationView, selectedId]);
  useLayoutEffect(() => setShowHistory(false), [view]);
  const resume = conversations.find(item => item.id === lastDebate && item.debate_id);
  const fullWidth = inWorkbench || (inDebate && wideDebate === selectedId);
  const hideSidebar = fullWidth && !showHistory && !workspace.narrowLayout && !workspace.projectPage;

  // A draft confirmation can outlive the render that requested the switch.
  const openChat = useCommittedEvent((write: boolean) => {
    apps.close();
    if (write && !tools.documentSource && !tools.busy && !tools.externalBusy) {
      const answer = latestAnswer(conversationView);
      if (answer && tools.openEditor(answer)) return;
    }
    if (write && tools.tab !== "write") tools.setTab("write");
    tools.setOpen(write);
  });

  // Selection completes before the destination chat's saved messages are available.
  useLayoutEffect(() => {
    if (!workbenchTarget) return;
    if (workbenchTarget === selectedId) {
      if (workspace.isNavigating || workspace.isLoadingConversation) return;
      if (conversationView?.id === workbenchTarget && !inDebate) openChat(true);
    }
    setWorkbenchTarget(undefined);
  }, [workbenchTarget, selectedId, workspace.isNavigating, workspace.isLoadingConversation,
    conversationView?.id, inDebate, openChat]);

  function select(next: WorkspaceView) {
    if (next === "debate") {
      if (inDebate) return;
      if (!resume) return newDebate();
      void workspace.handleSelectConversation(resume.id, undefined, () => setWideDebate(resume.id));
      return;
    }
    const open = () => openChat(next === "workbench");
    if (!inDebate) {
      open();
      return;
    }
    const chat = conversations.find(item => item.id === lastChat.current && !item.debate_id)
      ?? conversations.find(item => !item.debate_id && !item.project_id);
    if (chat) void workspace.handleSelectConversation(chat.id, undefined, () => {
      if (next === "workbench") setWorkbenchTarget(chat.id);
      else openChat(false);
    });
    else void workspace.handleCreateConversation(undefined, undefined, open);
  }

  return {
    view, select, hideSidebar, setWideDebate,
    revealSidebar() {
      workspace.setSidebarCollapsed(false);
      setShowHistory(true);
    },
    resumeTitle: resume?.title,
    disabled: workspace.isNavigating || workspace.isLoadingConversation || workspace.connection !== "ready",
    disableDebate: workspace.isSending,
    disableWorkbench: tools.busy && tools.tab !== "write",
  };
}
