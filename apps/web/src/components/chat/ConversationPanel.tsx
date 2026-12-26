import type { HistoryPages } from "@/api/hooks/useHistoryPages";
import { HistoryModeButton, HistoryWindow } from "./HistoryWindow";
import { LiveStreamContext, useLiveFrame, type LiveStream } from "@/hooks/chat/use-live-stream";
import { useLayoutEffect } from "react";
import { LiveMessages } from "./LiveMessages";
import { isTerminalBatch } from "@/lib/chat/history-index";
import { useCommittedEvent } from "@/hooks/use-committed-event";
import { richCandidate } from "@/lib/chat/rich-candidate";
import { isLetterRequest, nextDraft } from "./reply-suggestions";
import { splitReasoning } from "@/lib/chat/reasoning";
import { savedSelections } from "./CurrentReply";
import { HistoryArticle } from "./HistoryArticle";
import { ArenaContext } from "../studio/ArenaState";
import { ContinueCard } from "../studio/ContinueCard";
import { useConversationPresentation } from "./use-conversation-presentation";
import {
  type CardContinue,
} from "@/components/interactive/InteractiveAnswer";
import AppWelcomeDiscovery from "./AppDiscovery";
import { useContext, useMemo, useRef, useState, useEffect, type ReactNode } from "react";
import { SpeechDock } from "./LocalSpeech";
import { ReplyLight } from "../studio/ReplyLight";
import { Steering } from "../studio/Steering";
import { useActiveChat, useStudio } from "../studio/StudioContext";
import { EditPromptDialog } from "./EditPromptDialog";
import {
  ChatExperienceContext,
  FailureActions,
} from "./ChatExperience";
import { useChatAppearance } from "@/theme/chat-appearance";
import { WebSearchTrace } from "./WebSearchTrace";
import { ChatComposer } from "@/components/chat/ChatComposer";
import { ConversationTimeline } from "@/components/chat/ConversationTimeline";
import {
  SourceDocuments,
} from "@/components/chat/SourceDocuments";
import { type AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { chatStyles } from "@/styles/chat";
import { welcomeStyles } from "@/styles/welcome";
import { baseStyles } from "@/styles/base";
import { primitivesStyles } from "@/styles/primitives";
import { messagesStyles } from "@/styles/messages";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CoveMark } from "@/components/ui/CoveMark";
import type { ChatSetupActions } from "./ChatSetup";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { generationFailureMessage } from "@/components/chat/generation-status";
import { SelectedTextToApp } from "./SelectedTextToApp";
import { MessageMeta } from "@/components/chat/MessageMeta";
import {
  ModelComparisonResultGrid,
  useComparisonTabs,
} from "@/components/chat/ModelComparison";
import {
  type ActiveModelSet,
  type ProviderSelectionStatus,
} from "@/components/providers/model-selection";
import { ProviderStatusNotice } from "@/components/providers/ProviderStatusNotice";
import { type LiveTurn } from "@/lib/chat/live-turn";
import { prepareConversationTimeline } from "@/lib/chat/timeline";
import { timelineStyles } from "@/styles/timeline";
import { type ApplicationCopy, englishConversationCopy } from "@/messages";
import {
  type ConversationView,
  type Generation,
  type GenerationBatch,
  type ProviderProfile,
  type VerificationEvidence,
} from "@cove/api-contract";
import { NextContext } from "./NextContext";
import { type ComposerDraft, useDraftPresence } from "@/hooks/chat/use-composer-draft";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { useConversationScroll } from "@/hooks/chat/use-conversation-scroll";
import type { ConversationNavigation } from "@/lib/workspace-types";

const noBatches: GenerationBatch[] = [];

// Measure the committed text in the layout phase without subscribing the
// entire panel to every token. Lifecycle changes are handled by the panel.
function StreamPosition({ stream, onFrame }: {
  stream: LiveStream;
  onFrame: (turn: LiveTurn) => void;
}) {
  const frame = useLiveFrame(stream);
  useLayoutEffect(() => {
    if (frame && frame !== stream.getStatus()) onFrame(frame);
  }, [frame]);
  return null;
}

// A plain history should not download onboarding, illustrated starter
// cards, or the sample chat.
const ChatSetup = lazyPanel("chat setup", async () => (await import("./ChatSetup")).ChatSetup);
const ConversationWelcome = lazyPanel("welcome", async () => (await import("./ConversationWelcome")).ConversationWelcome);
const SuggestedPrompts = lazyPanel("starter prompts", async () => (await import("./ConversationWelcome")).SuggestedPrompts);

export function ConversationPanel({
  history,
  interactive,
  execution,
  webSearch,
  focusMode = false,
  quickPanel = false,
  quickPanelModelControl,
  modelPickerRef,
  connectionReady = true,
  composerId,
  attachmentDraft,
  imageTargetWarning,
  view,
  copy = englishConversationCopy,
  isLoading = false,
  onSend,
  onCancel,
  onRetry,
  onCreateConversation,
  onOpenSettings,
  onChooseModel,
  onCompare,
  setup,
  onRetryCatalogs,
  refreshing,
  onEditPrompt,
  generationBatch,
  navigation,
  generationBatches = noBatches,
  activeModelSet = [],
  profiles = [],
  generation,
  liveAssistantBody = "",
  liveTurn,
  liveStream,
  draft = "",
  onDraftChange,
  onAppendDraft,
  privateMode = true,
  isSending = false,
  contextChangePending = false,
  retryContextRefresh,
  navigationBusy = false,
  providerStatus = "ready",
  onCancelTarget,
  onSelectAnswer,
  onSkipContext,
  onVerifyAgain,
}: {
  history?: HistoryPages;
  interactive?: { enabled: boolean; onContinue: CardContinue };
  execution?: Parameters<typeof ChatComposer>[0]["execution"];
  webSearch?: Parameters<typeof ChatComposer>[0]["webSearch"];
  focusMode?: boolean;
  quickPanel?: boolean;
  quickPanelModelControl?: ReactNode;
  modelPickerRef?: (node: HTMLDivElement | null) => void;
  connectionReady?: boolean;
  attachmentDraft?: AttachmentDraft;
  imageTargetWarning?: string;
  view: ConversationView | undefined;
  copy?: ApplicationCopy;
  composerId?: string;
  isLoading?: boolean;
  onSend?: (scope?: import("@cove/api-contract").MiniAppTurnScope, accepted?:()=>void) => void;
  onCancel?: () => void;
  onRetry?: (batchID: string, targetID: string) => void;
  onCreateConversation?: (body?: string) => void;
  onOpenSettings?: () => void;
  onChooseModel?: () => void;
  onCompare?: () => void;
  setup?: ChatSetupActions;
  onRetryCatalogs?: () => void;
  refreshing?: boolean;
  onEditPrompt?: (
    batchId: string,
    body: string,
    targets: ActiveModelSet,
    callbacks: { onAccepted: () => void; onFailure: (message: string) => void },
  ) => void;
  generationBatch?: GenerationBatch;
  navigation?: ConversationNavigation;
  generationBatches?: GenerationBatch[];
  /** @deprecated retained for one-target shell tests during the Batch migration. */
  generation?: Generation;
  liveAssistantBody?: string;
  liveTurn?: LiveTurn;
  liveStream?: LiveStream;
  draft?: string | ComposerDraft;
  onDraftChange?: (value: string) => void;
  onAppendDraft?: (value: string) => void;
  privateMode?: boolean;
  isSending?: boolean;
  contextChangePending?: boolean;
  retryContextRefresh?: () => void;
  navigationBusy?: boolean;
  providerStatus?: ProviderSelectionStatus;
  onCancelTarget?: (batchID: string, generationID: string) => void;
  onSelectAnswer?: (batchID: string, generationID: string) => void;
  onSkipContext?: (batchID: string) => void;
  onVerifyAgain?: (
    targetID: string,
    kind: "model" | "gateway",
  ) => Promise<VerificationEvidence | undefined> | void;
  activeModelSet?: ActiveModelSet;
  profiles?: ProviderProfile[];
}) {
  const draftPresence = useDraftPresence(draft);
  const { visualReplies, followUpSuggestions } = useChatAppearance();
  const comparisonTabs = useComparisonTabs(view?.id, navigation);
  const workspace = useActiveChat();
  const [changingRecipients, setChangingRecipients] = useState(false);
  const {
    allGenerationBatches, turns, turnByKey, messagesByID, batchesByID, detachedFailures,
    setShowAllFor, longHistory, windowed, lastBatch, lastAnswer, prompt, appSuggestion, userPrompts,
    batchTargetByAssistantMessageID, assistantMessageIDByTargetOrGenerationID,
    appSourceByBatch, userBatches, cardBatches, comparisonFirstAssistantMessageID,
  } = useConversationPresentation({
    view, generationBatches, generationBatch, history, quickPanel, isSending, navigationBusy,
  });
  const selections = useMemo(() => savedSelections(allGenerationBatches, turnByKey), [allGenerationBatches, turnByKey]);
  const verify = useCommittedEvent((id:string,kind:"model"|"gateway")=>onVerifyAgain?.(id,kind));
  const continueCard = useCommittedEvent((...args:Parameters<CardContinue>)=>interactive?.onContinue(...args));
  const destination = activeModelSet.map(t=>`${profiles.find(p=>p.id===t.providerId)?.name??t.providerId} / ${t.modelId}`).join(", ");
  const retryLocalOnly = Boolean(
    execution?.localOnly || attachmentDraft?.localOnly,
  );
  const [editing, setEditing] = useState<{
    batch: GenerationBatch;
    body: string;
  }>();
  const [editError, setEditError] = useState<string>();
  const blind = useContext(ArenaContext)?.hidden;
  const timeline = useMemo(
    () => prepareConversationTimeline(quickPanel ? undefined : view, blind),
    [view, blind, quickPanel],
  );
  const timelineEntries = useMemo(() => timeline(liveTurn), [timeline, liveTurn]);
  // A side conversation shares the workspace providers but owns neither
  // the main chat's steering queue nor its playback destination.
  const mainComposer = !quickPanel && composerId !== "side-generation-input";
  const branchEditor=useStudio()?.branchEditor;
  useEffect(() => {
    if (!branchEditor || quickPanel || !onEditPrompt || !view || view.archived || isSending ||
        navigationBusy || draftPresence === "text" || attachmentDraft?.attachments.length) return;
    branchEditor.current = (conversation, id) => {
      const batch = batchesByID.get(id);
      const body = userPrompts.get(batch?.user_message_id ?? "");
      if (view.id !== conversation || !batch || !isTerminalBatch(batch) || body === undefined) return;
      setEditError(undefined);
      setEditing({batch, body});
    };
    return () => { branchEditor.current = undefined; };
  }, [branchEditor, quickPanel, onEditPrompt, view, isSending, navigationBusy, draftPresence,
      attachmentDraft?.attachments.length, batchesByID, userPrompts]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const {
    messageListRef,
    historyRef,
    contentRef,
    updatedReplies,
    onLiveFrame,
    composerRef,
    footerRef,
    footerHeight,
    showReturnToLatest,
    handleMessageScroll,
    returnToLatest,
    scrollToMessage,
  } = useConversationScroll({
    view,
    liveTurn,
    generationBatch,
    generation,
    isLoading,
    navigation,
    quickPanel,
    windowed,
  });

  const navigateTimeline = useCommittedEvent(scrollToMessage);
  const active = useWorkspaceActive();
  useEffect(() => {
    if (!active || quickPanel || setup || isLoading || !view || view.messages.length || view.archived ||
        navigationBusy || navigation || document.activeElement !== document.body) return;
    composerRef.current?.focus({preventScroll: true});
  }, [active, quickPanel, setup, isLoading, view, navigationBusy, navigation, composerRef]);

  if (isLoading) {
    return (
      <section
        className={chatStyles.conversationPanel}
        data-workspace-chat-style="nearai"
      >
        <p className={chatStyles.conversationPanel_empty}>
          {copy.loadingConversation}
        </p>
      </section>
    );
  }
  if (setup && !quickPanel && providerStatus === "unconfigured") {
    return (
      <section className={cn(chatStyles.conversationPanel, "overflow-y-auto")} data-workspace-chat-style="nearai">
        <ChatSetup actions={setup} localOnly={execution?.localOnly} />
      </section>
    );
  }
  if (!view) {
    return (
      <section
        className={chatStyles.conversationPanel}
        data-workspace-chat-style="nearai"
      >
        <div
          className={welcomeStyles.conversationEmptyState}
          data-workspace-empty="true"
        >
          <div className={welcomeStyles.emptyState_mark} aria-hidden="true">
            <CoveMark />
          </div>
          <p className={baseStyles.eyebrow}>{copy.chatSurface}</p>
          <h2>{copy.noConversationSelected}</h2>
          <p>{copy.emptyConversationHint}</p>
          {onCreateConversation && !quickPanel && <AppWelcomeDiscovery startDraft={onCreateConversation} />}
          {onCreateConversation ? (
            <Button
              variant="default"
              className={primitivesStyles.emptyState_action}
              onClick={() => onCreateConversation()}
            >
              {copy.startConversation}
            </Button>
          ) : null}
        </div>
        {providerStatus !== "ready" && providerStatus !== "catalog-loading" ? (
          <ProviderStatusNotice
            onOpenLocalModels={execution?.openLocalModels}
            onRetry={onRetryCatalogs}
            refreshing={refreshing}
            onChooseModel={onChooseModel}
            onOpenSettings={onOpenSettings}
            status={providerStatus}
            copy={copy}
          />
        ) : null}
      </section>
    );
  }

  const showComposer =
    !view.archived &&
    onSend &&
    onDraftChange;
  const canStopFromComposer = showComposer && isSending && onCancel;
  const liveUserAlreadyPersisted = Boolean(
    liveTurn?.userMessageId &&
      messagesByID.has(liveTurn.userMessageId),
  );
  const rawLiveTargets = liveTurn?.targets?.length
    ? liveTurn.targets
    : generation
      ? [
          {
            key: generation.id,
            generationId: generation.id,
            providerId: generation.snapshot.provider_id,
            modelId: generation.snapshot.model_id,
            snapshot: generation.snapshot,
            assistantBody: liveAssistantBody || liveTurn?.assistantBody || "",
            phase: liveTurn?.phase ?? generation.state,
            errorCode: generation.error_code,
            errorMessage: generation.error_message,
          },
        ]
      : liveTurn
        ? [
            {
              key: "legacy-live",
              generationId: liveTurn.generationId,
              providerId: "",
              modelId: "",
              assistantBody: liveTurn.assistantBody ?? "",
              phase: liveTurn.phase ?? "pending",
            },
          ]
        : [];
  // Completed assistant bodies are authoritative Conversation History as soon
  // as they are saved. Keep only the non-persistent/failing cards in Live Turn
  // so a status refresh never shows the completed answer twice.
  const liveTargets = rawLiveTargets.filter((target) => {
    const assistantMessageID =
      target.assistantMessageId ??
      (target.targetId
        ? assistantMessageIDByTargetOrGenerationID.get(target.targetId)
        : undefined) ??
      (target.generationId
        ? assistantMessageIDByTargetOrGenerationID.get(target.generationId)
        : undefined);
    return (
      !assistantMessageID ||
      !messagesByID.has(assistantMessageID)
    );
  });
  const liveBatch = liveTurn?.batchId
    ? batchesByID.get(liveTurn.batchId)
    : generationBatch;
  const liveAppSource = liveTurn?.userBody ?? appSourceByBatch.get(liveBatch?.id ?? "");
  const generationActive =
    generationBatch?.state === "pending" ||
    generationBatch?.state === "streaming" ||
    generation?.state === "pending" ||
    generation?.state === "verifying_environment" ||
    generation?.state === "streaming" ||
    generation?.state === "verifying_response";
  // Recheck the context disposition after a selection or skip, even when
  // the refreshed view reuses the same history and target identifiers.
  const contextDispositionBatch = allGenerationBatches.find(batch =>
    isTerminalBatch(batch) && !batch.context_frozen &&
    !batch.selected_generation_id && !batch.context_skipped,
  );
  const liveComparison =
    liveTargets.length > 1 ||
    Boolean(liveBatch && liveBatch.targets.length > 1);
  const liveComparisonAlreadyInHistory = Boolean(
    liveBatch && comparisonFirstAssistantMessageID.has(liveBatch.id),
  );
  const hasMessages = view.messages.length > 0 || Boolean(liveTurn) || liveTargets.length > 0;
  const welcome = !quickPanel && !hasMessages && !view.archived;
  const showStarters = welcome && draftPresence === "empty" && !attachmentDraft?.attachments.length &&
    !navigationBusy && !isSending && onDraftChange;
  // Visual replies have their own follow-ups tied to the current selection.
  const completion =
    mainComposer && followUpSuggestions && !focusMode && !generationActive && !liveTurn &&
    !contextChangePending && !contextDispositionBatch && !webSearch?.enabled && prompt &&
    prompt.length <= 640 && !prompt.includes("cove://open/") && !prompt.includes("\n") && Array.from(prompt).length <= 320 &&
    lastAnswer && lastBatch && !lastBatch.attachments?.length &&
    !(visualReplies && (richCandidate(lastAnswer.body, lastBatch.submitted_prompt) ||
      isLetterRequest(lastBatch.submitted_prompt ?? ""))) &&
    lastBatch.targets[0]?.generation.verification?.status !== "pending"
      ? nextDraft(prompt, splitReasoning(lastAnswer.body).answer)
      : undefined;
  const latestButton = showReturnToLatest && (
    <Button
      variant={quickPanel ? "ghost" : "outline"}
      size={quickPanel ? "xs" : "default"}
      className={
        quickPanel
          ? "mx-3 self-end text-muted-foreground"
          : cn(chatStyles.conversationPanel_latest,
              "max-sm:left-auto max-sm:right-2 max-sm:size-9 max-sm:p-0 max-sm:[transform:none] max-sm:enabled:active:[transform:scale(.98)]")
      }
      style={quickPanel ? undefined : { bottom: footerHeight + 12 }}
      onClick={returnToLatest}
      type="button"
    >
      ↓ <span className={quickPanel ? "" : "max-sm:sr-only"}>{copy.returnToLatest}
      {updatedReplies > 0
        ? ` · ${updatedReplies} updated ${updatedReplies === 1 ? "answer" : "answers"}`
        : ""}</span>
    </Button>
  );

  const renderFailure = (batch: GenerationBatch) => {
    if (batch.targets.some(target => liveTargets.some(live => live.targetId === target.id))) return null;
    if (batch.targets.length > 1) return (
      <ModelComparisonResultGrid
        tabs={comparisonTabs}
        localOnly={retryLocalOnly}
        busy={isSending || contextChangePending}
        batch={batch}
        copy={copy}
        key={batch.id}
        messages={view.messages}
        messagesByID={messagesByID}
        onRetry={onRetry}
        onSelectAnswer={onSelectAnswer}
        onVerifyAgain={onVerifyAgain}
      />
    );
    const target = batch.targets[0]!;
    return (
      <article
        className={cn(
          messagesStyles.message,
          `message message--assistant message--live-assistant${target.generation.state === "stopped" ? " message--stopped" : ""}`,
        )}
        data-generation-target={target.id}
        key={`${batch.id}:${target.id}`}
      >
        <MessageMeta
          snapshot={target.generation.snapshot}
          metrics={target.generation.metrics}
          verification={target.generation.verification}
          copy={copy}
        />
        {target.generation.configuration_snapshot.web_search && (
          <WebSearchTrace info={target.generation.web_search} />
        )}
        <p className={messagesStyles.message_state}>
          {target.generation.state === "stopped"
            ? copy.generationStopped
            : generationFailureMessage(
                target.generation.error_code,
                copy,
                target.generation.error_message,
              )}
        </p>
        <FailureActions
          targetId={target.id}
          code={target.generation.error_code}
          busy={isSending}
        />
        {onRetry ? (
          <Button
            variant="outline"
            type="button"
            disabled={
              isSending ||
              (retryLocalOnly &&
                target.provider_id !== "cove-local")
            }
            onClick={() => onRetry(batch.id, target.id)}
          >
            {copy.retryGeneration}
          </Button>
        ) : null}
      </article>
    );
  };

  const renderMessage = (message: ConversationView["messages"][number]) => {
    const generationTarget =
      message.role === "assistant"
        ? batchTargetByAssistantMessageID.get(message.id)
        : undefined;
    const snapshot =
      message.provider_snapshot ?? generationTarget?.target.generation.snapshot;
    const userBatch = message.role === "user" ? userBatches.get(message.id) : undefined;
    const selectedCardBatch = cardBatches.get(message.id);
    const cardGenerationId =
      selectedCardBatch?.selected_answer?.generation_id ??
      (generationTarget?.batch.interactive &&
      generationTarget.batch.targets.length === 1
        ? generationTarget.target.generation.id
        : undefined);
    if (
      generationTarget?.batch.targets.length &&
      generationTarget.batch.targets.length > 1
    ) {
      if (
        comparisonFirstAssistantMessageID.get(
          generationTarget.batch.id,
        ) !== message.id
      )
        return null;
      return (
        <ModelComparisonResultGrid
          tabs={comparisonTabs}
          localOnly={retryLocalOnly}
          busy={isSending || contextChangePending}
          batch={generationTarget.batch}
          copy={copy}
          key={generationTarget.batch.id}
          liveTargets={
            generationTarget.batch.id === liveBatch?.id
              ? liveTargets
              : undefined
          }
          onCancelTarget={
            generationTarget.batch.id === liveBatch?.id
              ? onCancelTarget
              : undefined
          }
          appSourcePrompt={appSourceByBatch.get(generationTarget.batch.id)}
          messages={view.messages}
          messagesByID={messagesByID}
          onRetry={onRetry}
          onSelectAnswer={onSelectAnswer}
          onVerifyAgain={onVerifyAgain}
        />
      );
    }
    const batch = generationTarget?.batch;
    const generation = generationTarget?.target.generation;
    const canEnhance = !focusMode && !quickPanel && message.role === "assistant" &&
      batch?.state === "completed" && generation?.state === "completed" &&
      generation.verification?.status !== "failed" &&
      generation.verification?.status !== "pending" &&
      !generation.configuration_snapshot.mini_app && !batch.web_search &&
      !batch.attachments?.some((source) => source.app_context);
    const question = batch?.submitted_prompt;
    const savedSelection = message.role === "assistant" && batch ? selections.get(batch.id) : undefined;
    const liveSelection = attachmentDraft?.attachments.find(item =>
      item.snapshot && !item.error && item.selection?.messageId === message.id)?.selection;
    const canSuggest = canEnhance && followUpSuggestions &&
      showComposer && message.id === lastAnswer?.id && batch?.id === lastBatch?.id &&
      !batch?.context_skipped && !isSending && !generationActive && !liveTurn &&
      !contextChangePending && !contextDispositionBatch && !navigationBusy;
    return (
      <HistoryArticle key={message.id} message={message} generationTarget={generationTarget}
        snapshot={snapshot} userBatch={userBatch} cardGenerationId={cardGenerationId}
        viewId={view.id} archived={!!view.archived} quickPanel={quickPanel} copy={copy}
        onVerifyAgain={onVerifyAgain ? verify : undefined}
        prompt={canEnhance ? userPrompts.get(batch?.user_message_id ?? "") ?? batch?.submitted_prompt : undefined}
        visualReplies={!!canEnhance && visualReplies}
        onDraft={canSuggest && !completion ? onAppendDraft : undefined}
        suggestion={message.id === lastAnswer?.id ? appSuggestion : undefined}
        appDraft={generation?.configuration_snapshot.mini_app ? draft : ""}
        onDraftChange={generation?.configuration_snapshot.mini_app ? onDraftChange : undefined}
        retryLocalOnly={retryLocalOnly} busy={isSending || navigationBusy}
        singleModel={activeModelSet.length===1} destination={destination}
        onContinue={cardGenerationId && !view.archived && lastBatch?.selected_answer?.generation_id===cardGenerationId && interactive?.onContinue ? continueCard : undefined}
        appSource={appSourceByBatch.get(message.generation_batch_id ?? batch?.id ?? "")}
        savedSelection={savedSelection}
        liveSelection={liveSelection}
        localOnly={retryLocalOnly}
        stageReply={message.id === lastAnswer?.id && activeModelSet.length === 1
          ? attachmentDraft?.stageReply : undefined}
        sharePrompt={canEnhance && !savedSelection && showComposer && question && message.id === lastAnswer?.id &&
          batch?.id === lastBatch?.id && !batch?.attachments?.length && !batch?.context_skipped &&
          !view.archived && !view.debate_id && !isSending && !navigationBusy && !contextChangePending &&
          question === userPrompts.get(batch?.user_message_id ?? "") && !question.includes("cove://open/")
            ? question : undefined}
        editable={!!onEditPrompt && !!userBatch && isTerminalBatch(userBatch)}
        hasDraft={!!userBatch && (draftPresence === "text" || !!attachmentDraft?.attachments.length)}
        setEditError={setEditError} setEditing={setEditing} />
    );
  };

  return (
    <SourceDocuments batches={allGenerationBatches} messages={view.messages}>
      <ChatExperienceContext.Provider
        value={{
          chooseModel: onChooseModel,
          openSettings: onOpenSettings,
          busy: isSending || navigationBusy,
          editTarget:
            onEditPrompt &&
            draftPresence !== "text" &&
            !attachmentDraft?.attachments.length &&
            !view.archived
              ? (targetId) => {
                  const batch = allGenerationBatches.find((item) =>
                    item.targets.some((target) => target.id === targetId),
                  );
                  const message = messagesByID.get(batch?.user_message_id ?? "");
                  if (batch && message)
                    setEditing({ batch, body: message.body });
                }
              : undefined,
        }}
      >
        <section
          className={cn(
            chatStyles.conversationPanel,
            `conversation-panel${hasMessages ? "" : " conversation-panel--empty"}`,
            quickPanel && !hasMessages && "justify-center",
            welcome && "overflow-y-auto overscroll-contain pb-8 max-sm:pb-4",
          )}
          aria-label={view.title}
          data-workspace-chat-style="nearai"
          data-workspace-region="conversation"
          data-workspace-empty={hasMessages ? undefined : "true"}
          data-quick-panel-conversation={quickPanel || undefined}
        >
          <div className={longHistory ? "mx-auto flex w-full max-w-[940px] shrink-0 items-center justify-end gap-1 px-2 [&>section]:min-w-0 [&>section]:flex-1" : "contents"}>
            {composerId !== "side-generation-input" &&
              !isSending &&
              !focusMode &&
              !quickPanel &&
              timelineEntries.length >= 4 && (
                <ContinueCard
                  key={view.id}
                  id={view.id}
                  updated={view.updated_at}
                  entries={timelineEntries}
                  total={view.history_total}
                  preview={history?.preview}
                  searching={navigation?.conversationId === view.id}
                  go={scrollToMessage}
                  resume={() => {
                    returnToLatest();
                    composerRef.current?.focus({ preventScroll: true });
                  }}
                  branch={
                    onEditPrompt &&
                    !view.archived &&
                    !navigationBusy &&
                    draftPresence !== "text" &&
                    !attachmentDraft?.attachments.length &&
                    lastBatch &&
                    isTerminalBatch(lastBatch) &&
                    lastBatch.user_message_id === timelineEntries.at(-1)?.id
                      ? (id) => {
                          setEditError(undefined);
                          setEditing({ batch: lastBatch, body: userPrompts.get(id) ?? "" });
                        }
                      : undefined
                  }
                />
              )}
            {longHistory && (
              <HistoryModeButton key={view.id} windowed={windowed} pending={history?.pending}
                transcriptId={(view.history_total ?? turns.length) >= 5000 ? view.id : undefined}
                toggle={() => {
                  if (!windowed) historyRef.current?.beforeCompact();
                  if (history) history.toggle();
                  else setShowAllFor(windowed ? view.id : undefined);
                }} />
            )}
          </div>
          {history?.failed && (
            <div role="alert" className="flex items-center justify-center gap-2 px-3 py-1 text-xs">
              Some history could not be loaded.
              <Button type="button" size="xs" variant="outline" onClick={history.retry}>Retry</Button>
            </div>
          )}
          {view.branch && (
            <p
              className="mx-5 my-2 text-xs text-muted-foreground"
              role="status"
            >
              Branch of {view.branch.source_title}. Earlier messages are copied
              context from the edited turn.
            </p>
          )}
          {editing && onEditPrompt && (
            <EditPromptDialog
              key={editing.batch.id}
              batch={editing.batch}
              body={editing.body}
              targets={activeModelSet}
              profiles={profiles}
              busy={isSending || navigationBusy}
              error={editError}
              onCancelSubmission={onCancel}
              onClose={() => {
                setEditing(undefined);
                setEditError(undefined);
              }}
              onSubmit={(body, targets) => {
                setEditError(undefined);
                onEditPrompt(editing.batch.id, body, targets, {
                  onAccepted: () => setEditing(undefined),
                  onFailure: setEditError,
                });
              }}
            />
          )}
          {view.archived ? (
            <p className={chatStyles.conversationPanel_archived} role="status">
              {copy.archivedConversationNotice}
            </p>
          ) : connectionReady &&
            providerStatus !== "ready" &&
            providerStatus !== "catalog-loading" ? (
            <ProviderStatusNotice
              onOpenLocalModels={execution?.openLocalModels}
              onRetry={onRetryCatalogs}
              refreshing={refreshing}
              onChooseModel={onChooseModel}
              onOpenSettings={onOpenSettings}
              status={providerStatus}
              copy={copy}
            />
          ) : null}
          <div
            className={cn(
              timelineStyles.viewport,
              welcome && "mt-auto flex-none",
              quickPanel && !hasMessages && "hidden",
            )}
          >
            <div
              ref={messageListRef}
              onScroll={handleMessageScroll}
              className={cn(
                chatStyles.messageList,
                welcome && "overflow-visible px-3 pt-4 pb-0 max-[767px]:px-1 max-[767px]:pt-4 max-[767px]:pb-0",
                focusMode && chatStyles.focusMessages,
                quickPanel && "[&_.message]:mb-4",
                !quickPanel &&
                  timelineEntries.length > 0 &&
                  timelineStyles.messages,
                `message-list${view.messages.length === 0 && liveTargets.length === 0 && !liveTurn ? " message-list--empty" : ""}`,
              )}
              aria-label={copy.conversationMessages}
              role={quickPanel || longHistory ? "region" : undefined}
              tabIndex={(quickPanel || longHistory) && hasMessages ? 0 : undefined}
              data-workspace-region="messages"
            >
              <div
                ref={contentRef}
                className="flow-root min-w-0"
                data-message-content
              >
                <LiveStreamContext value={liveStream}>
                  {!hasMessages
                    ? !quickPanel && <ConversationWelcome copy={copy} />
                    : view.messages.length === 0
                      ? null
                      : (
                        <HistoryWindow
                          key={view.id}
                          history={history}
                          turns={turns}
                          turnByKey={turnByKey}
                          windowed={windowed}
                          historyRef={historyRef}
                        >
                          {turn => (
                            <>
                              {turn.messages.map(renderMessage)}
                              {turn.failure && renderFailure(turn.failure)}
                            </>
                          )}
                        </HistoryWindow>
                      )}
                  <LiveMessages
                    liveTurn={liveTurn}
                    liveBatch={liveBatch}
                    liveTargets={liveTargets}
                    liveUserAlreadyPersisted={liveUserAlreadyPersisted}
                    liveComparison={liveComparison}
                    liveComparisonAlreadyInHistory={liveComparisonAlreadyInHistory}
                    liveAppSource={liveAppSource}
                    copy={copy}
                    quickPanel={quickPanel}
                    comparisonTabs={comparisonTabs}
                    retryLocalOnly={retryLocalOnly}
                    isSending={isSending}
                    contextChangePending={contextChangePending}
                    canStopFromComposer={Boolean(canStopFromComposer)}
                    visualReplies={mainComposer && !focusMode && visualReplies}
                    interactive={interactive?.enabled}
                    onCancelTarget={onCancelTarget}
                    onRetry={onRetry}
                    onSelectAnswer={onSelectAnswer}
                    onVerifyAgain={onVerifyAgain}
                    onCancel={onCancel}
                  />
                  {detachedFailures.map(renderFailure)}
                  {liveStream && liveTurn && <StreamPosition stream={liveStream} onFrame={onLiveFrame} />}
                </LiveStreamContext>
              </div>
            </div>
            {!quickPanel && (
              <ConversationTimeline
                key={view.id}
                conversationId={view.id}
                entries={timelineEntries}
                total={view?.history_total}
                liveStream={liveStream}
                timeline={timeline}
                scrollRef={messageListRef}
                onNavigate={navigateTimeline}
                onPreview={history?.preview}
                copy={copy}
              />
            )}
          </div>
          {!quickPanel && latestButton}
          <p
            className={baseStyles.chatStatusLive}
            role="status"
            aria-live="polite"
          >
            {generationActive
              ? copy.generationStreaming
              : contextDispositionBatch
                ? copy.modelComparison
                : ""}
          </p>
          <div
            ref={footerRef}
            className={cn("flex shrink-0 flex-col", welcome && "mb-auto")}
            data-workspace-region="composer"
          >
            {showComposer && !isSending && !navigationBusy && onDraftChange && <SelectedTextToApp key={"selection-" + view.id} conversation={view.id} draft={draft ?? ""} change={onDraftChange} localRequired={retryLocalOnly} surface={quickPanel ? "panel" : "chat"}/>}
            {showComposer && !quickPanel && (
              <ReplyLight key={"light-"+view.id} batch={generationBatch?.conversation_id===view.id ? generationBatch : undefined}
                search={liveTurn?.targets?.some(t=>!t.assistantBody && /search|web|fetch|browse/i.test(t.activity??"") && !/complete|finished|preparing answer|failed|stopped/i.test(t.activity??"")) ?? false}/>
            )}
            {mainComposer && <SpeechDock/>}
            {showComposer && mainComposer && <Steering key={"steering-" + view.id} />}
            {quickPanel && latestButton}
            {retryContextRefresh ? (
              <div role="alert" className="flex flex-wrap items-center gap-2 px-4 py-1 text-xs">
                <span>Could not confirm the context for your next message. Refresh before sending.</span>
                <Button type="button" size="xs" variant="outline" disabled={isSending || navigationBusy} onClick={retryContextRefresh}>
                  Refresh context
                </Button>
              </div>
            ) : contextChangePending ? (
              <p role="status" className="px-4 py-1 text-xs text-muted-foreground">
                Saving context selection…
              </p>
            ) : (
              <NextContext
                batch={contextDispositionBatch ?? (showComposer && !isSending && lastBatch &&
                  lastBatch.targets.length > 1 && isTerminalBatch(lastBatch) ? lastBatch : undefined)}
                tabs={comparisonTabs}
                contentRef={contentRef}
                focusMode={focusMode}
                recipients={activeModelSet}
                changeRecipients={workspace && mainComposer && showComposer && connectionReady
                  ? async targets => {
                      setChangingRecipients(true);
                      try {
                        return await workspace.handleApplyModelSet(targets);
                      } finally {
                        setChangingRecipients(false);
                      }
                    }
                  : undefined}
                changingRecipients={changingRecipients}
                localOnly={retryLocalOnly}
                copy={copy}
                busy={isSending || navigationBusy || generationActive}
                onSkip={onSkipContext}
                onSelect={onSelectAnswer}
              />
            )}
            {showComposer ? (
              <ChatComposer
                completion={completion}
                interactive={interactive?.enabled}
                visualReplies={visualReplies && mainComposer && !focusMode && !webSearch?.enabled}
                execution={execution}
                webSearch={webSearch}
                composerId={composerId}
                compact={focusMode}
                quickPanel={quickPanel}
                quickPanelModelControl={quickPanelModelControl}
                modelPickerRef={modelPickerRef}
                connectionReady={connectionReady}
                attachmentDraft={attachmentDraft}
                fileInputRef={fileInputRef}
                imageTargetWarning={imageTargetWarning}
                view={view}
                copy={copy}
                activeModelSet={activeModelSet}
                profiles={profiles}
                draft={draft}
                onDraftChange={onDraftChange}
                onSend={onSend}
                onCancel={onCancel}
                isSending={isSending}
                navigationBusy={navigationBusy}
                catalogLoading={providerStatus !== "ready" || changingRecipients}
                changingRecipients={changingRecipients}
                onChooseModel={activeModelSet.length > 1 && onCompare ? onCompare : onChooseModel}
                privateMode={privateMode}
                composerRef={composerRef}
                requiresContextChoice={contextChangePending || Boolean(contextDispositionBatch)}
              />
            ) : null}
            {welcome && showComposer && (
              <div className={welcomeStyles.suggestionSlot}>
                {showStarters && (
                  <SuggestedPrompts
                    key={view.id}
                    onLocalText={workspace && attachmentDraft ? onDraftChange : undefined}
                    copy={copy}
                    visualDSL={interactive?.enabled && !webSearch?.enabled}
                    onCompare={onCompare}
                    onExplore={visualReplies && !focusMode && activeModelSet.length === 1
                      ? (prompt, topic) => {
                          onDraftChange(prompt);
                          requestAnimationFrame(() => {
                            const input = composerRef.current;
                            if (!input || input.value !== prompt) return;
                            const start = prompt.indexOf(topic);
                            input.focus();
                            input.setSelectionRange(start, start + topic.length);
                          });
                        }
                      : undefined}
                    onSelect={(task) => {
                      onDraftChange(task === "summarize"
                        ? "Summarize the attached document and list the next steps."
                        : "Polish the following text while keeping my meaning and tone.\n\n");
                      composerRef.current?.focus();
                      if (task === "summarize") fileInputRef.current?.click();
                    }}
                  />
                )}
              </div>
            )}
          </div>
        </section>
      </ChatExperienceContext.Provider>
    </SourceDocuments>
  );
}
