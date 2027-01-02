import { observeSubmission } from "@/lib/workspace-study";
import { prepareComposerCard } from "@/lib/chat/interactive-context";
import { useQueryClient } from "@tanstack/react-query";
import type { GenerationInput, ProjectExpectation } from "@cove/api-contract";
import { useLayoutEffect } from "react";
import { flushSync } from "react-dom";
import type { ActiveModelSet } from "@/components/providers/model-selection";
import { LocalServiceError, releaseWebSource } from "@/api";
import { useConversationCache } from "@/api/hooks/useConversations";
import { useAnswerSelection } from "./use-answer-selection";
import {
  useCancelGeneration,
  useCancelGenerationBatch,
  useCreateGenerationBatch,
  useGenerationCache,
  useRetryGenerationTarget,
} from "@/api/hooks/useGenerations";
import {
  inferenceModeForSnapshot,
  modelMetadataForTarget,
  targetsAllowImages,
  type ModelCatalogs,
  type ProviderSelectionStatus,
} from "@/components/providers/model-selection";
import { type BatchEvents } from "@/hooks/chat/use-batch-events";
import { terminalBatch, sameAttempts, type GenerationOperation } from "@/lib/chat/generation-flow";
import { type GenerationState } from "@/hooks/chat/use-generation-state";
import { type PrivateGeneration } from "@/hooks/chat/use-private-generation";
import { type ConversationActions } from "@/hooks/conversations/use-conversation-actions";
import { type WorkspaceState } from "@/hooks/workspace/use-workspace-state";
import { type WorkspaceUi } from "@/hooks/workspace/use-workspace-ui";
import {
  createLiveTurn,
  hydrateLiveTurnBatch,
  liveTurnFromBatch,
  replaceLiveTargetAttempt,
} from "@/lib/chat/live-turn";
import { generationErrorMessage } from "@/lib/error-messages";
import { replaceBatchGeneration } from "@/lib/generation";
import { type ApplicationCopy } from "@/messages";
import { type GenerationBatch } from "@cove/api-contract";
import { type AttachmentDraft } from "@/hooks/chat/use-attachment-draft";

type Dependencies = Pick<
  WorkspaceState,
  | "activeModelSet"
  | "providerProfiles"
  | "selectedId"
  | "selectedIdRef"
  | "setConversationView"
  | "conversationView"
> &
  Pick<
    GenerationState,
    | "flow"
    | "isSending"
    | "pendingSubmissionRef"
    | "draft"
    | "setDraft"
    | "setLiveTurn"
    | "setGenerationBatch"
    | "generationBatch"
    | "secureGenerationRunsRef"
    | "secureInferenceAbortRef"
    | "secureInferenceFinishedRef"
  > &
  Pick<WorkspaceUi, "setFeedback" | "showingArchived"> &
  Pick<PrivateGeneration, "streamSecureGeneration"> &
  Pick<BatchEvents, "streamGenerationBatch"> &
  Pick<ConversationActions, "refreshCurrentConversation"> & {
    selectionStatus: ProviderSelectionStatus;
    catalogs: ModelCatalogs;
    copy: ApplicationCopy;
    attachmentDraft: AttachmentDraft;
    interactiveEnabled?: boolean;
    visualReplies?: boolean;
    onPredictFollowUp?: GenerationOperation["onPredictFollowUp"];
    webSearchEnabled?: boolean;
    expectedWebSearch?: GenerationInput["expected_web_search"];
    invalidateWebSearch?: () => void;
    localOnly?: boolean;
    setSelectedId?: WorkspaceState["setSelectedId"];
  };

export function useGenerationCommands({
  localOnly = false,
  interactiveEnabled,
  visualReplies,
  onPredictFollowUp,
  webSearchEnabled,
  expectedWebSearch,
  invalidateWebSearch,
  attachmentDraft,
  setSelectedId,
  pendingSubmissionRef,
  flow,
  activeModelSet,
  providerProfiles,
  isSending,
  selectedId,
  draft,
  selectionStatus,
  setDraft,
  setFeedback,
  setLiveTurn,
  selectedIdRef,
  setGenerationBatch,
  showingArchived,
  setConversationView,
  catalogs,
  streamSecureGeneration,
  streamGenerationBatch,
  copy,
  generationBatch,
  secureGenerationRunsRef,
  secureInferenceAbortRef,
  secureInferenceFinishedRef,
  conversationView,
  refreshCurrentConversation,
}: Dependencies) {
  // Revoking permission while admission is pending is final for that send.
  // Turning predictions back on only applies to subsequent submissions.
  useLayoutEffect(() => {
    if (!onPredictFollowUp && pendingSubmissionRef.current) {
      pendingSubmissionRef.current.onPredictFollowUp = undefined;
    }
  }, [onPredictFollowUp, pendingSubmissionRef]);

  const cache = useQueryClient();
  const cancelGeneration = useCancelGeneration().mutateAsync;
  const cancelGenerationBatch = useCancelGenerationBatch().mutateAsync;
  const createGenerationBatch = useCreateGenerationBatch().mutateAsync;
  const retryGenerationTarget = useRetryGenerationTarget().mutateAsync;
  const { contextChange, ...contextActions } = useAnswerSelection({
    selectedId, selectedIdRef, isSending, pendingSubmissionRef, setFeedback, setGenerationBatch, copy,
  });
  const {
    loadConversation: getConversation,
  } = useConversationCache();
  const { loadBatch: getGenerationBatch } = useGenerationCache();
  function imageTargetWarning(targets: ActiveModelSet) {
    if (attachmentDraft.hasImage && !targetsAllowImages(targets, providerProfiles, catalogs)) {
      return "Choose a model that accepts images, or remove the image to send only the text.";
    }
  }

  async function handleSend(override?: {
    miniApp?: import("@cove/api-contract").MiniAppTurnScope;
    interactive?: boolean;
    interaction?: import("@cove/api-contract").CardSubmission;
    body: string;
    optimisticBody?: string;
    expectedProject?: ProjectExpectation;
    editOfBatchId?: string;
    steering?: GenerationInput["steering"];
    onAccepted?: () => void;
    onFailure?: (message: string) => void;
    targets?: ActiveModelSet;
    conversationId?: string;
    preserveDraft?: boolean;
    draftOnFailure?: string;
  }) {
    let conversationId = override?.conversationId ?? selectedId;
    if (conversationId && contextChange(conversationId)) {
      override?.onFailure?.("Wait for the context change to finish saving.");
      return;
    }
    const submittedBody = (override?.body ?? draft.get()).trim();
    const requestedTargets = override?.targets ?? activeModelSet;
    const selectedTargets = requestedTargets.filter((target) =>
      providerProfiles.some(
        (profile) =>
          profile.id === target.providerId &&
          profile.configured &&
          activeModelSet.some(
            (current) =>
              current.providerId === target.providerId &&
              current.modelId === target.modelId,
          ),
      ),
    );
    if (
      isSending ||
      flow.busy ||
      (!override?.interaction && !attachmentDraft.validateAttachments()) ||
      !conversationId ||
      (!submittedBody && !override?.interaction && (override?.editOfBatchId || !attachmentDraft.hasImage)) ||
      selectionStatus !== "ready" ||
      selectedTargets.length !== requestedTargets.length ||
      selectedTargets.length === 0
    ) {
      override?.onFailure?.(
        isSending ? copy.generationPending : copy.selectModel,
      );
      return;
    }
    // Card actions and prompt edits do not submit attachments from the current draft.
    const imageWarning = !override?.interaction && !override?.editOfBatchId && imageTargetWarning(selectedTargets);
    if (imageWarning) {
      setFeedback(imageWarning);
      override?.onFailure?.(imageWarning);
      return;
    }
    if (
      localOnly &&
      (webSearchEnabled ||
        selectedTargets.some((target) => target.providerId !== "cove-local"))
    ) {
      const message =
        "Only on this Mac requires a local answer model and Web search turned off.";
      setFeedback(message);
      override?.onFailure?.(message);
      return;
    }
    if (webSearchEnabled && !expectedWebSearch) {
      const message = "Check Web search settings or turn search off before sending.";
      setFeedback(message);
      override?.onFailure?.(message);
      return;
    }
    const interactive = override?.interactive ?? interactiveEnabled ?? false;
    if (
      (interactive || override?.interaction) &&
      selectedTargets.length !== 1
    ) {
      override?.onFailure?.("Interactive replies require one selected model.");
      setFeedback("Interactive replies require one selected model.");
      return;
    }
    const body = submittedBody;
    const originalAttachments = override?.editOfBatchId
      ? []
      : attachmentDraft.attachments;
    const submittedAttachments = override?.interaction
      ? []
      : originalAttachments;
    const clientRequestId = crypto.randomUUID();
    const submission = flow.begin("send", conversationId);
    if (!submission) return;
    submission.onPredictFollowUp = onPredictFollowUp;
    if (!override?.preserveDraft) setDraft("");
    setFeedback(undefined);
    setLiveTurn(
      createLiveTurn(
        conversationId,
        override?.optimisticBody ?? body,
        clientRequestId,
        selectedTargets,
      ),
    );
    let accepted = false;
    let sourcesRestored = false;
    let attachmentsCleared = false;
    let releaseCardReference: (() => void) | undefined;
    try {
      const preparedReference =
        !override?.interaction &&
        !override?.editOfBatchId &&
        interactive &&
        selectedTargets.length === 1
          ? await prepareComposerCard(conversationId)
          : undefined;
      const { release, ...cardReference } = preparedReference ?? {};
      releaseCardReference = release;
      if (submission.stop || !flow.owns(submission, selectedIdRef.current))
        throw new Error("Sending was cancelled before contacting the model.");
      const interaction =
        override?.interaction ??
        (preparedReference
          ? (cardReference as import("@cove/api-contract").CardSubmission)
          : undefined);
      const predictFollowUp = !!submission.onPredictFollowUp && selectedTargets.length === 1 &&
        !interaction && !override?.miniApp && !webSearchEnabled && !submittedAttachments.length &&
        !body.includes("cove://open/");
      const selection = {
        ...(predictFollowUp ? { predictFollowUp: true } : {}),
        ...(override?.steering ? { steering: override.steering } : {}),
        ...(override?.miniApp ? { miniApp:override.miniApp } : {}),
        ...(interactive ? { interactive: true } : {}),
        ...(interactive && visualReplies && !webSearchEnabled ? { visualReplies: true } : {}),
        ...(interaction ? { interaction } : {}),
        ...(localOnly ? { localOnly: true } : {}),
        ...(override?.expectedProject
          ? { expectedProject: override.expectedProject }
          : conversationView?.project_id ||
              conversationView?.membership_revision
            ? {
                expectedProject: {
                  project_id: conversationView.project_id ?? "",
                  project_revision: conversationView.project_revision ?? 0,
                  membership_revision:
                    conversationView.membership_revision ?? 0,
                },
              }
            : {}),
        ...(webSearchEnabled ? { webSearchEnabled: true, expectedWebSearch } : {}),
        ...(override?.editOfBatchId
          ? { editOfBatchId: override.editOfBatchId }
          : {}),
        clientRequestId,
        body,
        expectedTargets: selectedTargets.map((target) => ({
          provider_id: target.providerId,
          model_id: target.modelId,
          require_private_tee:
            providerProfiles.some(
              (profile) =>
                profile.id === target.providerId && profile.kind === "nearai",
            ) &&
            modelMetadataForTarget(catalogs, target)?.privacy_mode ===
              "private_tee",
        })),
        ...(submittedAttachments.length
          ? {
              attachments: submittedAttachments.flatMap((item) =>
                item.input ? [item.input] : [],
              ),
              webSourceTokens: submittedAttachments.flatMap((item) =>
                item.webSourceToken ? [item.webSourceToken] : [],
              ),
            }
          : {}),
      };
      let next: GenerationBatch;
      try {
        next = await createGenerationBatch({
          conversationId: conversationId,
          selection: selection,
        });
      } catch (error) {
        if (error instanceof LocalServiceError || submission.stop || !flow.owns(submission, selectedIdRef.current)) throw error;
        next = await createGenerationBatch({
          conversationId: conversationId,
          selection: selection,
        });
      }
      if (interaction)
        cache.setQueryData<import("@cove/api-contract").CardRun>(
          ["interactive-card", interaction.generation_id],
          (current) =>
            current
              ? {
                  ...current,
                  values: interaction.values,
                  checks: interaction.checks,
                  revision: Math.max(
                    current.revision,
                    interaction.revision + 1,
                  ),
                  submitted_batch_id: next.id,
                  can_continue: false,
                }
              : current,
        );
      const privacyMismatch = selection.expectedTargets.some(
        (target) =>
          target.require_private_tee &&
          !next.targets.some(
            (accepted) =>
              accepted.provider_id === target.provider_id &&
              accepted.model_id === target.model_id &&
              inferenceModeForSnapshot(accepted.generation.snapshot) ===
                "private_tee",
          ),
      );
      if (privacyMismatch) {
        await cancelGenerationBatch(next.id).catch(() => undefined);
        throw new LocalServiceError({
          error: {
            code: "private_tee_unavailable",
            message: copy.privateTEEUnavailable,
            details: null,
            request_id: "local",
          },
        });
      }
      if (!flow.owns(submission, selectedIdRef.current)) {
        await cancelGenerationBatch(next.id).catch(() => undefined);
        return;
      }
      const previous = generationBatch?.conversation_id === next.conversation_id
        ? generationBatch : conversationView?.generation_batches?.at(-1);
      observeSubmission(next.id, !override?.editOfBatchId && previous?.conversation_id === next.conversation_id
        ? previous.id : undefined);
      submission.admit(next.id);
      submission.conversationId = next.conversation_id;
      accepted = true;
      override?.onAccepted?.();
      if (override?.editOfBatchId && next.conversation_id !== conversationId) {
        if (!setSelectedId) {
          await cancelGenerationBatch(next.id);
          throw new Error("Branch navigation is unavailable.");
        }
        conversationId = next.conversation_id;
        flushSync(() => setSelectedId(conversationId));
        selectedIdRef.current = conversationId;
        setLiveTurn(
          createLiveTurn(
            conversationId,
            body,
            clientRequestId,
            selectedTargets,
          ),
        );
        setGenerationBatch(next);
        setLiveTurn((current) =>
          current ? hydrateLiveTurnBatch(current, next) : current,
        );
        let branchView;
        try {
          branchView = await getConversation(conversationId);
        } catch (error) {
          if (submission.stop || !flow.owns(submission, selectedIdRef.current)) return;
          const stopped = await cancelGenerationBatch(next.id);
          if (flow.owns(submission, selectedIdRef.current)) {
            setGenerationBatch(stopped);
            setLiveTurn((current) =>
              current ? hydrateLiveTurnBatch(current, stopped) : current,
            );
            setFeedback(generationErrorMessage(error, copy));
          }
          return;
        }
        if (!flow.owns(submission, selectedIdRef.current)) {
          if (!submission.stop) await cancelGenerationBatch(next.id);
          return;
        }
        setConversationView(branchView);
      }
      setGenerationBatch(next);
      if (!override?.interaction) {
        attachmentDraft.clearAttachments(false);
        attachmentsCleared = true;
      }
      setLiveTurn((current) =>
        current ? hydrateLiveTurnBatch(current, next) : current,
      );
      if (submission.stop && await submission.stop) return;
      if (!flow.owns(submission, selectedIdRef.current)) return;
      // A branch first changes the selection, which clears the previous chat's prediction.
      if (predictFollowUp && next.targets.length === 1) {
        submission.onPredictFollowUp?.(next.targets[0]!.generation.id);
      }
      void getConversation(conversationId, { syncList: showingArchived })
        .then((view) => {
          if (flow.owns(submission, selectedIdRef.current)) {
            setConversationView(view);
          }
        })
        .catch(() => undefined);
      await observeBatch(submission, next, body);
    } catch (error) {
      if (!flow.owns(submission, selectedIdRef.current)) return;
      if (!override?.preserveDraft && !override?.editOfBatchId) {
        const restored = override?.draftOnFailure ?? body;
        setDraft(current => current && restored ? `${restored}\n\n${current}` : restored || current);
      }
      if (!accepted) override?.onFailure?.(generationErrorMessage(error, copy));
      if (error instanceof LocalServiceError && error.envelope.error.code === "web_search_changed") {
        invalidateWebSearch?.();
      }
      if (attachmentsCleared) {
        attachmentDraft.restoreAttachments(originalAttachments);
        sourcesRestored = true;
      }
      if (error instanceof LocalServiceError && ["review_cancelled", "private_project", "review_required"].includes(error.envelope.error.code)) {
        if (error.envelope.error.code === "private_project") void cache.invalidateQueries({ queryKey: ["projects"] });
        setLiveTurn(undefined);
        setFeedback(generationErrorMessage(error, copy));
        return;
      }
      setLiveTurn((current) =>
        current
          ? {
              ...current,
              targets: (current.targets ?? []).map((target) => ({
                ...target,
                phase:
                  error instanceof LocalServiceError ? "failed" : "unknown",
              })),
            }
          : current,
      );
      setFeedback(generationErrorMessage(error, copy));
      if (
        error instanceof LocalServiceError &&
        error.envelope.error.code === "project_context_changed"
      ) {
        // Recovery of local input must not depend on a subsequent network read.
        const refreshed = await Promise.allSettled([
          refreshCurrentConversation(),
          cache.invalidateQueries({ queryKey: ["projects"] }),
        ]);
        if (
          flow.owns(submission, selectedIdRef.current) &&
          refreshed.some((result) => result.status === "rejected")
        ) {
          setFeedback(
            "Project context changed, but refreshed context could not be loaded. Your draft and attachments are preserved. Review context before sending again.",
          );
        }
      }
    } finally {
      releaseCardReference?.();
      if (accepted && !sourcesRestored) {
        for (const item of submittedAttachments) {
          if (item.webSourceToken) {
            void releaseWebSource(item.webSourceToken).catch(() => undefined);
          }
        }
      }
      flow.finish(submission);
    }
  }

  function observeBatch(operation: GenerationOperation, batch: GenerationBatch, body: string) {
    if (!operation.startBrowserInference) return streamGenerationBatch(operation, batch);
    const browserRuns = batch.targets.flatMap(target => {
      if (target.generation.state !== "pending" ||
          (operation.kind === "retry" && target.generation.id !== operation.retryGenerationId) ||
          !inferenceModeForSnapshot(target.generation.snapshot)) return [];
      const profile = providerProfiles.find(item => item.id === target.provider_id);
      return profile
        ? [() => streamSecureGeneration(operation, batch, target, profile, body)]
        : [];
    });
    return streamGenerationBatch(operation, batch, browserRuns);
  }

  async function handleCancel(): Promise<boolean> {
    if (secureInferenceAbortRef.current) {
      secureInferenceAbortRef.current.abort();
      try {
        await secureInferenceFinishedRef.current;
        return true;
      } catch (error) {
        setFeedback(generationErrorMessage(error, copy));
        return false;
      }
    }
    const operation = flow.current;
    if (!operation) {
      // The event channel may have gone away while Chat still owns work.
      const batch = flow.read().batch;
      if (!batch || terminalBatch(batch) || batch.conversation_id !== selectedIdRef.current) return true;
      try {
        const stopped = await cancelGenerationBatch(batch.id);
        if (!flow.current && flow.read().batch === batch) setGenerationBatch(stopped);
        return terminalBatch(stopped);
      } catch (error) {
        setFeedback(generationErrorMessage(error, copy));
        return false;
      }
    }
    if (flow.read().phase === "refreshing") return true;
    const admitting = flow.read().phase === "admitting";
    return flow.stop(operation, async () => {
      if (!operation.batchId) return true;
      const batchId = operation.batchId;
      const owns = () => flow.owns(operation, selectedIdRef.current);
      const runs = [...secureGenerationRunsRef.current.values()].filter(run => run.batchID === batchId);
      for (const run of runs) run.controller.abort();
      try {
        let stopped: GenerationBatch;
        if (admitting && operation.retryGenerationId) {
          // Stop precisely this attempt, even if another window has started
          // work on the same Batch since the retry response was sent.
          const result = await cancelGeneration(operation.retryGenerationId);
          const batch = flow.read().batch;
          const target = batch?.targets.find(t => t.generation.id === result.id);
          if (!batch || !target || !owns()) return false;
          stopped = replaceBatchGeneration(batch, target.id, result);
        } else {
          stopped = await cancelGenerationBatch(batchId);
        }
        await Promise.allSettled(runs.map(run => run.finished));
        if (!terminalBatch(stopped)) {
          if (owns()) setFeedback(copy.generationInProgress);
          return false;
        }
        if (owns()) {
          setGenerationBatch(stopped);
          setLiveTurn(current => current && hydrateLiveTurnBatch(current, stopped));
          flow.finish(operation);
          void getConversation(stopped.conversation_id, {
            includeBatch: batchId, requireFresh: true, syncList: showingArchived,
          }).catch(() => undefined);
        }
        return true;
      } catch (error) {
        if (owns()) setFeedback(generationErrorMessage(error, copy));
        return false;
      }
    });
  }

  async function handleCancelTarget(batchID: string, generationID: string) {
    const operation = flow.current;
    if (!operation || operation.batchId !== batchID) return;
    try {
      const secureRun = secureGenerationRunsRef.current.get(generationID);
      if (secureRun) {
        secureRun.controller.abort();
        await secureRun.finished;
        return;
      }
      await cancelGeneration(generationID);
      const batch = await getGenerationBatch(batchID, true);
      const current = flow.read().batch;
      if (!flow.owns(operation, selectedIdRef.current) || !current || !sameAttempts(current, batch)) return;
      setGenerationBatch(batch);
      setLiveTurn(turn => turn && hydrateLiveTurnBatch(turn, batch));
    } catch (error) {
      if (flow.owns(operation, selectedIdRef.current))
        setFeedback(generationErrorMessage(error, copy));
    }
  }

  async function handleRetry(batchID: string, targetID: string) {
    if (isSending || !selectedId || contextChange(selectedId)) return;
    const prior = [
      generationBatch,
      ...(conversationView?.generation_batches ?? []),
    ].find(batch => batch?.id === batchID && batch.conversation_id === selectedId);
    const target = prior?.targets.find(target => target.id === targetID);
    if (!prior || !target || selectedIdRef.current !== selectedId) return;
    if (localOnly && target.provider_id !== "cove-local") {
      setFeedback(
        "Only on this Mac cannot retry a remote model. Turn off the restriction to retry this answer.",
      );
      return;
    }
    const operation = flow.begin("retry", selectedId);
    if (!operation) return;
    setFeedback(undefined);
    const owns = () => flow.owns(operation, selectedIdRef.current);
    try {
      const next = await retryGenerationTarget({
        targetId: targetID,
        ...(localOnly ? { localOnly: true } : {}),
        clientRequestId: crypto.randomUUID(),
      });
      operation.admit(batchID, next.id);
      const admitted: GenerationBatch = {
        ...prior,
        state: "pending",
        targets: prior.targets.map(t => t === target ? { ...t, generation: next } : t),
      };
      if (owns()) setGenerationBatch(admitted);
      if (operation.stop && await operation.stop) return;
      if (!owns()) {
        await cancelGeneration(next.id).catch(() => undefined);
        return;
      }
      // Never replay a retry to recover the Batch or its submitted prompt.
      const snapshot = await getGenerationBatch(batchID, true)
        .catch(() => getGenerationBatch(batchID))
        .catch(() => undefined);
      if (operation.stop && await operation.stop) return;
      if (!owns()) return;
      if (!snapshot && inferenceModeForSnapshot(next.snapshot)) {
        // A history page can omit attachments and project context. A browser
        // request must never be reconstructed from a partial prompt.
        const stopped = await cancelGeneration(next.id);
        if (owns()) {
          setGenerationBatch(replaceBatchGeneration(admitted, targetID, stopped));
          setFeedback(copy.generationUnavailable);
        }
        return;
      }
      // Chat already launched ordinary work. It can still be observed by ID.
      const batch = snapshot ?? admitted;
      const retryTarget = batch.targets.find(item => item.id === targetID);
      if (batch.conversation_id !== selectedId || retryTarget?.generation.id !== next.id) {
        await refreshCurrentConversation();
        return;
      }
      const userBody = batch.submitted_prompt ?? conversationView?.messages.find(
        message => message.id === batch.user_message_id,
      )?.body ?? "";
      setLiveTurn(current => current?.batchId === batchID
        ? replaceLiveTargetAttempt(current, targetID, retryTarget.generation)
        : liveTurnFromBatch(selectedId, userBody, batch),
      );
      await observeBatch(operation, batch, userBody);
    } catch (error) {
      if (!owns()) return;
      if (error instanceof LocalServiceError && error.envelope.error.code === "private_project") {
        void cache.invalidateQueries({ queryKey: ["projects"] });
      }
      setFeedback(generationErrorMessage(error, copy));
    } finally {
      flow.finish(operation);
    }
  }

  return {
    imageTargetWarning: imageTargetWarning(activeModelSet),
    handleSend,
    handleCancel,
    handleCancelTarget,
    handleRetry,
    ...contextActions,
  };
}

export type GenerationCommands = ReturnType<typeof useGenerationCommands>;
