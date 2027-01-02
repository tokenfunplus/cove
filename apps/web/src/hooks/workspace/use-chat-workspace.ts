import { observeReply } from "@/lib/workspace-study";
import { useHistoryReview } from "@/api/hooks/useHistoryPages";
import { useProjectLocalOnly } from "@/api/hooks/useProjectPolicy";
import { useChatAppearance } from "@/theme/chat-appearance";
import { useInteractiveDraftWarning } from "@/lib/chat/interactive-drafts";
import { modelMetadataForTarget } from "@/components/providers/model-selection";
import { useCreateConversation } from "@/api/hooks/useConversations";
import { useExtensionTask } from "@/hooks/workspace/use-extension-task";
import { type AppDraftTarget } from "@/lib/app-draft-bridge";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { privacyStatusFromConversation } from "@/lib/verification/privacy-status";
import { flushSync } from "react-dom";
import { useAnswerTools } from "@/hooks/chat/use-answer-tools";
import { useConversationSearch } from "@/api/hooks/useConversationSearch";
import { useProviderCatalogs } from "@/hooks/providers/use-provider-catalogs";

import { useBatchEvents } from "@/hooks/chat/use-batch-events";
import { FollowUpMemory } from "@/hooks/chat/use-follow-up-prediction";
import { useGenerationCommands } from "@/hooks/chat/use-generation-commands";
import { useGenerationState } from "@/hooks/chat/use-generation-state";
import { useAttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { usePrivateGeneration } from "@/hooks/chat/use-private-generation";
import { useConversationActions } from "@/hooks/conversations/use-conversation-actions";
import { useConversationLifecycle } from "@/hooks/conversations/use-conversation-lifecycle";
import { useModelSelection } from "@/hooks/providers/use-model-selection";
import { useProviderActions } from "@/hooks/providers/use-provider-actions";
import { useNarrowLayout } from "@/hooks/use-media-query";
import { usePrivateVerification } from "@/hooks/verification/use-private-verification";
import { useWorkspaceState } from "@/hooks/workspace/use-workspace-state";
import { useWorkspaceUi } from "@/hooks/workspace/use-workspace-ui";
import { useLauncherNavigation } from "@/hooks/workspace/use-launcher-navigation";
import { terminalBatch, sameAttempts } from "@/lib/chat/generation-flow";
import { liveTurnFromBatch } from "@/lib/chat/live-turn";
import { useWorkspaceCopy } from "@/messages/use-application-copy";
import { useDocumentTheme } from "@/theme/use-document-theme";
import { useWebSearch } from "@/hooks/chat/use-web-search";

export function useChatWorkspace({
  quickPanel = false,
  catalogsEnabled = true,
} = {}) {
  const createConversation = useCreateConversation().mutateAsync;
  const interactiveDirty = useInteractiveDraftWarning();

  const windowUi = useWorkspaceUi();
  const workspaceState = useWorkspaceState(
    windowUi.showingArchived,
    quickPanel,
    !!windowUi.settingsEntry || windowUi.historyFilters.kind !== "all" ||
      windowUi.historyFilters.activity !== "all",
  );
  const projectLocalOnly = useProjectLocalOnly(workspaceState.conversationView?.project_id);
  const workspaceUi = { ...windowUi, projectLocalOnly, localOnly: windowUi.localOnly || projectLocalOnly };
  const conversationSearch = useConversationSearch(
    workspaceUi.conversationSearchQuery,
    workspaceUi.showingArchived,
    workspaceState.connection === "ready",
    { ...workspaceUi.historyQueryFilters, projectId: "" },
  );
  const {
    selectedId,
    conversationView,
    conversationError,
    providerProfiles,
    activeModelSet,
    settings,
  } = workspaceState;
  const { setFeedback, setMobileSidebarOpen } = workspaceUi;
  const generationState = useGenerationState();
  useEffect(() => {
    observeReply(generationState.generationBatch);
  }, [generationState.generationBatch]);
  useHistoryReview(workspaceState.history, workspaceUi.privacyStatusOpen);
  const privacySummary = useMemo(
    () => privacyStatusFromConversation(conversationView, generationState.generationBatch, providerProfiles),
    [conversationView, generationState.generationBatch, providerProfiles],
  );
  const attachmentDraft = useAttachmentDraft(
    quickPanel ? undefined : selectedId,
    workspaceUi.localOnly,
  );
  const webSearch = useWebSearch(
    selectedId,
    workspaceUi.setSettingsEntry,
    workspaceUi.setFeedback,
  );
  const {
    flow,
    setDraft,
    setLiveTurn,
    setIsSending,
    secureInferenceAbortRef,
    secureGenerationRunsRef,
  } = generationState;

  const pendingDraftTransfer = useRef<{ id: string; body: string } | undefined>(
    undefined,
  );
  const quickChatDraftWasReset = useRef(false);
  const continuingProjectDraft = useRef(false);
  const creatingQuickChat = useRef(false);
  const narrowLayout = useNarrowLayout();

  const copy = useWorkspaceCopy(settings.locale);

  const appearance = useDocumentTheme(settings.theme);

  useEffect(() => {
    if (!narrowLayout) setMobileSidebarOpen(false);
  }, [narrowLayout]);

  const { catalogs, activeSelection, catalog, selectionStatus, retryCatalogs, refreshing } =
    useProviderCatalogs(
      providerProfiles,
      activeModelSet,
      workspaceUi.localOnly,
      catalogsEnabled,
    );
  const interactiveContext = activeModelSet[0]
    ? modelMetadataForTarget(catalogs, activeModelSet[0])?.context_length
    : undefined;
  const interactiveEnabled =
    activeModelSet.length === 1 &&
    activeModelSet[0].providerId !== "cove-local" &&
    (interactiveContext == null || interactiveContext >= 8192);

  useEffect(() => {
    // Keep the actionable operation error when a recovery read also fails.
    if (conversationError && workspaceUi.feedback?.tone !== "error")
      setFeedback(copy.unavailable);
  }, [conversationError, copy.unavailable]);

  useEffect(() => {
    // The first Quick Panel send attaches its in-memory draft to a new conversation.
    if (quickPanel && selectedId) return;
    // An edit command moves its owner to the new branch before navigation.
    if (flow.current && flow.current.conversationId === selectedId) return;
    flow.reset();
    setLiveTurn(undefined);
    if (!quickChatDraftWasReset.current) setDraft("");
    quickChatDraftWasReset.current = false;
    setIsSending(false);
  }, [quickPanel, selectedId]);

  useEffect(() => {
    if (
      pendingDraftTransfer.current?.id === selectedId &&
      pendingDraftTransfer.current
    ) {
      setDraft(pendingDraftTransfer.current.body);
      pendingDraftTransfer.current = undefined;
    }
  }, [selectedId]);

  useEffect(
    () => () => {
      flow.reset();
      secureInferenceAbortRef.current?.abort();
      for (const run of secureGenerationRunsRef.current.values())
        run.controller.abort();
      flushPendingBatchEvents();
    },
    [],
  );

  const conversationActions = useConversationActions({
    onConversationCreated: (id, body, projectId) => {
      pendingDraftTransfer.current = { id, body };
      if (projectId)
        workspaceUi.setProjectDrafts((current) => {
          const next = { ...current };
          delete next[projectId];
          return next;
        });
    },
    ...workspaceState,
    ...workspaceUi,
    ...generationState,
    copy,
  });
  const batchEvents = useBatchEvents({
    ...workspaceState,
    ...workspaceUi,
    ...generationState,
    copy,
  });
  const { flushPendingBatchEvents, streamGenerationBatch } = batchEvents;
  const activeBatch = conversationView?.active_generation_batch;
  const activeAttempts = activeBatch?.targets.map(target => target.generation.id).join(",");
  useEffect(() => {
    if (!selectedId || selectedId !== conversationView?.id) return;
    function restore(batch: typeof activeBatch) {
      if (!batch || flow.current || batch.conversation_id !== workspaceState.selectedIdRef.current) return;
      const previous = flow.read().batch;
      if (previous && sameAttempts(previous, batch) && terminalBatch(previous)) return;
      const operation = flow.begin("restore", batch.conversation_id);
      if (!operation) return;
      operation.admit(batch.id);
      const userBody = batch.submitted_prompt ?? conversationView?.messages.find(
        message => message.id === batch.user_message_id,
      )?.body ?? "";
      setLiveTurn({ ...liveTurnFromBatch(batch.conversation_id, userBody, batch), restored: true });
      // Only observe. Another window may own the private inference transport.
      void streamGenerationBatch(operation, batch);
    }
    restore(activeBatch);
    const resumeInterrupted = () => {
      const batch = flow.read().batch;
      if (batch && !terminalBatch(batch)) restore(batch);
    };
    window.addEventListener("focus", resumeInterrupted);
    window.addEventListener("online", resumeInterrupted);
    return () => {
      window.removeEventListener("focus", resumeInterrupted);
      window.removeEventListener("online", resumeInterrupted);
    };
  }, [selectedId, conversationView?.id, activeBatch?.id, activeAttempts]);

  const privateVerification = usePrivateVerification({
    ...workspaceState,
    ...workspaceUi,
    ...generationState,
    catalogs,
    activeSelection,
    copy,
  });

  const privateGeneration = usePrivateGeneration({
    ...batchEvents,
    ...workspaceState,
    ...workspaceUi,
    ...generationState,
    ...conversationActions,
  });

  const answerTools = useAnswerTools({
    localOnly: workspaceUi.localOnly,
    activeModelSet,
    providerProfiles,
    catalogs,
    selectionStatus,
    copy,
    externalBusy:
      generationState.isSending ||
      workspaceUi.isNavigating ||
      workspaceUi.isClearingChatData,
  });

  const { visualReplies, followUpSuggestions, modelPredictions } = useChatAppearance();
  const [predictionGenerationId, setPredictionGenerationId] = useState<string>();
  const [followUps] = useState(() => new FollowUpMemory());
  useEffect(() => {
    if (!modelPredictions || !followUpSuggestions) followUps.clear();
  }, [followUps, modelPredictions, followUpSuggestions]);
  const predict = modelPredictions && followUpSuggestions && !quickPanel && !workspaceUi.focusMode;
  // Never start billable work by reopening history or enabling a preference.
  useEffect(() => setPredictionGenerationId(undefined), [selectedId, predict]);
  const generationCommands = useGenerationCommands({
    onPredictFollowUp: predict ? setPredictionGenerationId : undefined,
    interactiveEnabled,
    visualReplies: visualReplies && !quickPanel && !workspaceUi.focusMode,
    webSearchEnabled: webSearch.enabled && !workspaceUi.localOnly,
    expectedWebSearch: webSearch.expectation,
    invalidateWebSearch: webSearch.invalidate,
    attachmentDraft,
    ...workspaceState,
    ...workspaceUi,
    ...generationState,
    ...conversationActions,
    ...batchEvents,
    ...privateGeneration,
    selectionStatus,
    catalogs,
    copy,
    isSending: generationState.isSending || answerTools.busy,
  });

  const modelSelection = useModelSelection({
    ...workspaceState,
    ...workspaceUi,
    ...generationState,
    catalogs,
    copy,
  });

  const localCatalog = catalogs["cove-local"];
  const localCandidates = localCatalog?.models.filter(id => !attachmentDraft.hasImage || localCatalog.metadata?.[id]?.capabilities?.includes("image_input"));
  const singleLocalModel = localCandidates?.length === 1 ? localCandidates[0] : undefined;
  const localChoice = singleLocalModel ? {
    name: localCatalog?.metadata?.[singleLocalModel]?.name ?? singleLocalModel,
    select: () => void modelSelection.handleApplyModelSet([{providerId: "cove-local", modelId: singleLocalModel}]),
  } : undefined;

  const conversationLifecycle = useConversationLifecycle({
    ...workspaceState,
    ...workspaceUi,
    ...generationState,
    ...generationCommands,
    ...conversationActions,
    attachmentDraft,
    copy,
    isSending: generationState.isSending || answerTools.busy,
    handleCancel: async () => {
      const sideStopped = await answerTools.cancel();
      return sideStopped && (await generationCommands.handleCancel());
    },
    onConversationDeleted: id => followUps.forget(id),
    onChatDataCleared: () => {
      followUps.clear();
      answerTools.clear();
    },
  });

  const { extensionTask, openExtensionTask, closeExtensionTask } = useExtensionTask(
    workspaceUi.projectPage || workspaceUi.isClearingChatData ? undefined : selectedId,
    setFeedback,
  );
  useLauncherNavigation({
    connection: quickPanel ? "loading" : workspaceState.connection,
    isNavigating: workspaceUi.isNavigating || workspaceUi.isClearingChatData,
    onNewChat: conversationLifecycle.handleCreateConversation,
    onOpenSettings: workspaceUi.setSettingsEntry,
    onDiscoverModels: purpose => {
      workspaceUi.setLocalCapabilityEntry({tab: "discover", purpose});
      workspaceUi.setSettingsEntry("local-models");
    },
    onOpenConversation: conversationLifecycle.handleSelectConversation,
    onOpenExtensionTask: id => {
      void conversationLifecycle.handleSelectConversation(id, undefined, () => openExtensionTask(id));
    },
  });

  const providerActions = useProviderActions({
    ...workspaceState,
    ...workspaceUi,
    ...modelSelection,
  });

  async function handleQuickPanelSend() {
    if (
      creatingQuickChat.current ||
      workspaceUi.isNavigating ||
      workspaceState.connection !== "ready"
    )
      return;
    const body = generationState.draft.get();
    if (selectedId) {
      await generationCommands.handleSend({ body, draftOnFailure: body });
      return;
    }
    if (
      (!body.trim() && !attachmentDraft.hasImage) ||
      generationCommands.imageTargetWarning ||
      selectionStatus !== "ready" ||
      !attachmentDraft.validateAttachments()
    )
      return;
    creatingQuickChat.current = true;
    workspaceUi.setIsNavigating(true);
    let conversationId: string;
    try {
      const conversation = await createConversation();
      conversationId = conversation.id;
      workspaceState.setConversationView({ ...conversation, messages: [] });
      flushSync(() => workspaceState.setSelectedId(conversation.id));
    } catch {
      setFeedback(copy.createFailed);
      return;
    } finally {
      creatingQuickChat.current = false;
      workspaceUi.setIsNavigating(false);
    }
    await generationCommands.handleSend({
      conversationId,
      body,
      draftOnFailure: body,
    });
  }

  function resetQuickChat(body = "") {
    quickChatDraftWasReset.current = Boolean(selectedId);
    setDraft(body);
    attachmentDraft.clearAttachments();
    workspaceState.setSelectedId(undefined);
    setFeedback(undefined);
  }

  function startBlankQuickChat() {
    replaceQuickChat();
  }

  function replaceQuickChat(body = "", onReset?: () => void) {
    const reset = async () => {
      resetQuickChat(body);
      onReset?.();
    };
    if (
      generationState.draft.get().trim() ||
      attachmentDraft.attachments.length ||
      interactiveDirty
    ) {
      workspaceUi.setConfirmation({
        kind: "navigate",
        discardDraft: true,
        navigationAction: reset,
      });
    } else {
      void reset();
    }
  }

  async function continueProjectDraft() {
    if (
      continuingProjectDraft.current ||
      workspaceUi.isNavigating ||
      generationState.isSending ||
      attachmentDraft.invalid
    )
      return;
    continuingProjectDraft.current = true;
    workspaceUi.setIsNavigating(true);
    const body = generationState.draft.get();
    const items = [...attachmentDraft.attachments];
    try {
      const next = await createConversation({
        project_id: conversationView?.project_id,
      });
      workspaceUi.setShowingArchived(false);
      pendingDraftTransfer.current = { id: next.id, body };
      attachmentDraft.transferToConversation(next.id, items);
      workspaceState.setSelectedId(next.id);
      workspaceUi.setProjectPage(undefined);
      return next.id;
    } catch {
      setFeedback(
        "The new conversation could not be created. Your draft is preserved.",
      );
    } finally {
      continuingProjectDraft.current = false;
      workspaceUi.setIsNavigating(false);
    }
  }
  // Read the live composer only through a window-owned binding. Navigation
  // remains under the workspace's control; a blocked handoff never discards it.
  const appDraftClaim = useRef<{ destination?: string } | undefined>(undefined);
  const appDraftState = useRef({
    selectedId,
    conversationView,
    draft: generationState.draft,
    attachments: attachmentDraft.attachments,
    interactiveDirty,
    navigating: workspaceUi.isNavigating,
    busy: false,
  });
  useLayoutEffect(() => {
    if (appDraftClaim.current?.destination && appDraftClaim.current.destination === selectedId) appDraftClaim.current = undefined;
    appDraftState.current = {
      selectedId,
      conversationView,
      draft: generationState.draft,
      attachments: attachmentDraft.attachments,
      interactiveDirty,
      navigating: workspaceUi.isNavigating,
      busy:
        generationState.isSending ||
        answerTools.busy ||
        workspaceUi.isClearingChatData ||
        !!workspaceUi.confirmation ||
        conversationView?.active_generation_batch?.state === "pending" ||
        conversationView?.active_generation_batch?.state === "streaming",
    };
  });
  const emptyGlobal = (state: typeof appDraftState.current) =>
    !!state.selectedId &&
    state.conversationView?.id === state.selectedId &&
    !state.conversationView.archived &&
    !state.conversationView.debate_id &&
    !state.conversationView.project_id &&
    !state.conversationView.messages.length &&
    !state.conversationView.debate_status;
  function bindStandaloneAppDraft(): AppDraftTarget {
    const opening = appDraftState.current;
    const target = opening.selectedId;
    const wasEmptyGlobal = emptyGlobal(opening);
    return async (body, isCurrent, reference) => {
      const current = appDraftState.current;
      const sameDestination = () => isCurrent() && appDraftState.current.selectedId === target &&
        emptyGlobal(appDraftState.current) === wasEmptyGlobal;
      if (!sameDestination())
        throw new Error(
          "The destination changed. Reopen the app to add this reference.",
        );
      if (appDraftClaim.current) throw new Error("An App reference handoff is already in progress");
      if (current.busy || current.navigating)
        throw new Error(
          "Chat is busy. Wait for it to finish, then reopen the app.",
        );
      if (wasEmptyGlobal) {
        if (reference) {
          const claim = {};
          appDraftClaim.current = claim;
          try {
            await attachmentDraft.addAppContext(reference, () =>
              sameDestination() && !appDraftState.current.busy && !appDraftState.current.navigating,
            );
            workspaceUi.setProjectPage(undefined);
          } finally {
            if (appDraftClaim.current === claim) appDraftClaim.current = undefined;
          }
          return;
        }
        setDraft((previous) => (previous ? previous + "\n\n" + body : body));
        workspaceUi.setProjectPage(undefined);
        return;
      }
      if (current.interactiveDirty)
        throw new Error("Your current answer has unsaved changes. Save it before adding this App reference.");
      if (current.draft.get().trim() || current.attachments.length)
        throw new Error(
          "Your current chat has an unsent draft. Open the app from that composer's Tools menu to append without discarding it.",
        );
      const claim: { destination?: string } = {};
      appDraftClaim.current = claim;
      let adopted = false;
      // This handoff owns the navigation flag while preparing the new draft.
      function checkDestination() {
        const live = appDraftState.current;
        if (!sameDestination() || live.busy || live.interactiveDirty || live.draft.get().trim() || live.attachments.length)
          throw new Error("The destination changed. Reopen the app to add this reference.");
      }
      workspaceUi.setIsNavigating(true);
      try {
        const source = reference ? await attachmentDraft.prepareAppContext(reference) : undefined;
        checkDestination();
        const next = await createConversation();
        checkDestination();
        pendingDraftTransfer.current = { id: next.id, body };
        if (source) attachmentDraft.transferToConversation(next.id, [source]);
        claim.destination = next.id;
        adopted = true;
        workspaceState.setSelectedId(next.id);
        workspaceUi.setShowingArchived(false);
        workspaceUi.setProjectPage(undefined);
      } finally {
        if (!adopted && appDraftClaim.current === claim) appDraftClaim.current = undefined;
        workspaceUi.setIsNavigating(false);
      }
    };
  }
  return {
    bindStandaloneAppDraft,
    extensionTask,
    closeExtensionTask,
    privacySummary,
    appDraftReady:
      workspaceState.initialSelectionReady &&
      workspaceState.connection === "ready" &&
      !workspaceState.isLoadingConversation &&
      (!selectedId || conversationView?.id === selectedId),
    interactiveEnabled,
    handleQuickPanelSend,
    replaceQuickChat,
    interactiveDirty,
    startBlankQuickChat,
    continueProjectDraft,
    webSearch: {
      ...webSearch,
      enabled: webSearch.enabled && !workspaceUi.localOnly,
    },
    answerTools,
    conversationSearch,
    attachmentDraft,
    ...providerActions,
    ...workspaceState,
    ...workspaceUi,
    followUps,
    predictionGenerationId,
    ...generationState,
    ...conversationActions,
    ...batchEvents,
    ...privateVerification,
    ...privateGeneration,
    ...generationCommands,
    ...modelSelection,
    ...conversationLifecycle,
    isSending: generationState.isSending || answerTools.busy,
    handleCancel: async () => {
      const sideStopped = await answerTools.cancel();
      return sideStopped && (await generationCommands.handleCancel());
    },
    activeSelection,
    appearance,
    narrowLayout,
    copy,
    catalogs,
    catalog,
    selectionStatus,
    localChoice, retryCatalogs, refreshing,
  };
}

export type ChatWorkspace = ReturnType<typeof useChatWorkspace>;
