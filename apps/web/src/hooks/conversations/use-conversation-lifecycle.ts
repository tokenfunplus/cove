import { useDraftProtection } from "@/hooks/chat/use-composer-draft";
import { generationSavePending } from "@/lib/error-messages";
import { terminalBatch } from "@/lib/chat/generation-flow";
import { useInteractiveDraftWarning } from "@/lib/chat/interactive-drafts";
import { useGenerationCache } from "@/api/hooks/useGenerations";
import {
  useClearChatData,
  useConversationCache,
  useDeleteConversation,
} from "@/api/hooks/useConversations";

import { type GenerationCommands } from "@/hooks/chat/use-generation-commands";
import { type GenerationState } from "@/hooks/chat/use-generation-state";
import { type AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { type ConversationActions } from "@/hooks/conversations/use-conversation-actions";
import { type WorkspaceState } from "@/hooks/workspace/use-workspace-state";
import { type WorkspaceUi } from "@/hooks/workspace/use-workspace-ui";
import {
  type ConversationExportFormat, type ExportOptions,
} from "@/lib/conversation-export";
import { type ApplicationCopy } from "@/messages";
import { getConversation as getCompleteConversation, getConversations as listForExport } from "@/api";
import { loadDebateForExport } from "@/api/debates";

type Dependencies = Pick<
  WorkspaceState,
  "selectedId" | "setSelectedId" | "setConversationView" | "selectedIdRef"
> &
  Pick<
    GenerationState,
    | "flow"
    | "isSending"
    | "secureInferenceAbortRef"
    | "secureGenerationRunsRef"
    | "setIsSending"
    | "setLiveTurn"
    | "setGenerationBatch"
    | "setDraft"
    | "draft"
  > &
  Pick<
    WorkspaceUi,
    | "setConfirmation"
    | "setMobileSidebarOpen"
    | "setFeedback"
    | "showingArchived"
    | "isClearingChatData"
    | "setIsClearingChatData"
    | "setShowingArchived"
    | "confirmation"
    | "setConversationNavigation"
    | "isNavigating"
    | "setIsNavigating"
    | "setProjectPage"
  > &
  Pick<GenerationCommands, "handleCancel"> &
  Pick<
    ConversationActions,
    | "handleCreateConversation"
    | "handleConversationListMode"
    | "handleUpdateConversation"
  > & {
    copy: ApplicationCopy;
    attachmentDraft: AttachmentDraft;
    onConversationDeleted?: (id: string) => void;
    onChatDataCleared?: () => void;
  };

export function useConversationLifecycle({
  onConversationDeleted,
  onChatDataCleared,
  selectedId,
  flow,
  isSending,
  setConfirmation,
  setSelectedId,
  setMobileSidebarOpen,
  setFeedback,
  showingArchived,
  copy,
  isClearingChatData,
  setIsClearingChatData,
  secureInferenceAbortRef,
  secureGenerationRunsRef,
  handleCancel,
  setShowingArchived,
  setConversationView,
  setGenerationBatch,
  setDraft,
  setIsSending,
  setLiveTurn,
  selectedIdRef,
  confirmation,
  setConversationNavigation,
  isNavigating,
  setIsNavigating,
  setProjectPage,
  draft,
  attachmentDraft,
  handleCreateConversation: createConversation,
  handleConversationListMode: changeListMode,
  handleUpdateConversation: updateConversation,
}: Dependencies) {
  const { loadBatch } = useGenerationCache();
  const clearChatData = useClearChatData().mutateAsync;
  const deleteConversation = useDeleteConversation().mutateAsync;
  const {
    loadConversations: getConversations,
  } = useConversationCache();
  const interactiveDirty = useInteractiveDraftWarning();
  const otherDirty = interactiveDirty || attachmentDraft.attachments.length > 0;
  useDraftProtection(draft, otherDirty);
  const hasDraft = () => otherDirty || Boolean(draft.get().trim());
  // A retry or send can start before React commits the next render.
  function activeGeneration() {
    const batch = flow.read().batch;
    return isSending || flow.busy || Boolean(batch && !terminalBatch(batch));
  }

  async function withNavigationBusy<T>(action: () => Promise<T>) {
    setIsNavigating(true);
    try {
      return await action();
    } finally {
      setIsNavigating(false);
    }
  }

  async function handleCreateConversation(
    projectId?: string,
    initialDraft?: string,
    onSelected?: () => void,
  ) {
    if (isNavigating) return;
    if (hasDraft() || activeGeneration()) {
      setConfirmation({
        kind: "new",
        projectId,
        initialDraft,
        onSelected,
        discardDraft: hasDraft(),
        stopGeneration: activeGeneration(),
      });
      return;
    }
    return withNavigationBusy(async () => {
      const created = await createConversation(projectId, initialDraft);
      if (created) onSelected?.();
      return created;
    });
  }

  async function guardNavigation(navigationAction: () => Promise<void>) {
    if (isNavigating) return;
    if (hasDraft() || activeGeneration()) {
      setConfirmation({
        kind: "navigate",
        discardDraft: hasDraft(),
        stopGeneration: activeGeneration(),
        navigationAction,
      });
    } else await withNavigationBusy(navigationAction);
  }

  async function handleConversationListMode(archived: boolean) {
    if (archived === showingArchived) return;
    await guardNavigation(() => changeListMode(archived));
  }

  async function handleUpdateConversation(
    id: string,
    input: { pinned?: boolean; archived?: boolean },
  ) {
    if (isNavigating) return;
    const changesSelection =
      id === selectedId &&
      input.archived !== undefined &&
      input.archived !== showingArchived;
    if (changesSelection && (hasDraft() || activeGeneration())) {
      setConfirmation({
        kind: "navigate",
        discardDraft: hasDraft(),
        stopGeneration: activeGeneration(),
        navigationAction: () => updateConversation(id, input),
      });
    } else if (!isSending) {
      if (changesSelection)
        await withNavigationBusy(() => updateConversation(id, input));
      else await updateConversation(id, input);
    }
  }

  function navigateToConversation(id: string, messageId?: string) {
    setProjectPage(undefined);
    setSelectedId(id);
    setConversationNavigation(
      messageId
        ? { conversationId: id, messageId, requestId: crypto.randomUUID() }
        : undefined,
    );
    setMobileSidebarOpen(false);
  }

  async function handleSelectConversation(id: string, messageId?: string, onSelected?: () => void) {
    if (isNavigating) return;
    if (id === selectedId) {
      navigateToConversation(id, messageId);
      onSelected?.();
      return;
    }
    if (activeGeneration() || hasDraft()) {
      setConfirmation({
        kind: "switch",
        conversationId: id,
        messageId,
        onSelected,
        discardDraft: hasDraft(),
        stopGeneration: activeGeneration(),
      });
      return;
    }
    navigateToConversation(id, messageId);
    onSelected?.();
  }

  function handleOpenProject(projectId?: string) {
    if (isNavigating) return;
    const open = async () => {
      setProjectPage(projectId ? { projectId } : {});
      setMobileSidebarOpen(false);
    };
    if (interactiveDirty) {
      setConfirmation({
        kind: "navigate",
        discardDraft: true,
        stopGeneration: activeGeneration(),
        navigationAction: open,
      });
      return;
    }
    void open();
  }

  function handleDeleteConversation(id: string) {
    if (activeGeneration()) return;
    setConfirmation({ kind: "delete", conversationId: id });
  }

  async function deleteConfirmedConversation(id: string) {
    setFeedback(undefined);
    try {
      await deleteConversation(id);
      onConversationDeleted?.(id);
      const refreshed = await getConversations({ archived: showingArchived });

      if (id === selectedId) {
        setSelectedId(
          refreshed.find((conversation) => !conversation.project_id)?.id,
        );
      }
    } catch (error) {
      setFeedback(generationSavePending(error) ? copy.generationSaving : copy.deleteFailed);
    }
  }

  function handleClearChatData() {
    if (!isClearingChatData) setConfirmation({ kind: "clear" });
  }

  async function clearConfirmedChatData() {
    setIsClearingChatData(true);
    setFeedback(undefined);
    try {
      if (
        activeGeneration() ||
        secureInferenceAbortRef.current ||
        secureGenerationRunsRef.current.size > 0
      ) {
        // Preserve the stop command's explanation, including a pending save.
        if (!(await handleCancel())) return;
        const generationBatch = flow.read().batch;
        if (generationBatch) {
          const stopped = await loadBatch(generationBatch.id);
          if (stopped.state === "pending" || stopped.state === "streaming")
            throw new Error("Generation has not stopped");
        }
      }
      selectedIdRef.current = undefined;
      await clearChatData();
      onChatDataCleared?.();

      setShowingArchived(false);
      setSelectedId(undefined);
      setConversationView(undefined);

      setGenerationBatch(undefined);
      setLiveTurn(undefined);
      setIsSending(false);
      setDraft("");
      setFeedback(copy.chatDataCleared, "success");
    } catch (error) {
      selectedIdRef.current = selectedId;
      setFeedback(generationSavePending(error) ? copy.generationSaving : copy.clearChatDataFailed);
    } finally {
      setIsClearingChatData(false);
    }
  }

  async function confirmRequestedAction() {
    const request = confirmation;
    if (!request || isNavigating) return;
    if (
      request.kind === "switch" ||
      request.kind === "new" ||
      request.kind === "navigate"
    ) {
      setIsNavigating(true);
      try {
        const needsStop = Boolean(
          secureInferenceAbortRef.current ||
            secureGenerationRunsRef.current.size > 0 ||
            activeGeneration(),
        );
        if (needsStop && !(await handleCancel())) return;
        if (request.kind === "navigate") await request.navigationAction?.();
        else if (request.kind === "new") {
          if (
            !(await createConversation(request.projectId, request.initialDraft))
          )
            return;
        } else if (request.conversationId) {
          navigateToConversation(request.conversationId, request.messageId);
        }
        request.onSelected?.();
        setConfirmation(undefined);
        setMobileSidebarOpen(false);
      } finally {
        setIsNavigating(false);
      }
      return;
    }
    setConfirmation(undefined);
    if (request.kind === "delete" && request.conversationId) {
      await deleteConfirmedConversation(request.conversationId);
      return;
    }
    if (request.kind === "clear") await clearConfirmedChatData();
  }

  async function handleExportChatData(format: ConversationExportFormat, options: ExportOptions) {
    const { streamWorkspaceExport } = await import("@/lib/conversation-export");
    await streamWorkspaceExport(format,
      archived => listForExport({ archived }, options.signal),
      async id => loadDebateForExport(await getCompleteConversation(id, undefined, options.signal), options.signal),
      options,
    );
  }

  return {
    guardNavigation,
    handleCreateConversation,
    handleConversationListMode,
    handleUpdateConversation,
    handleSelectConversation,
    handleOpenProject,
    handleDeleteConversation,
    deleteConfirmedConversation,
    handleClearChatData,
    clearConfirmedChatData,
    confirmRequestedAction,
    handleExportChatData,
  };
}
