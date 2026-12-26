import { LoadingStatus } from "@/components/ui/loading-status";
import { useDraftPresence } from "@/hooks/chat/use-composer-draft";
import { useCommittedEvent } from "@/hooks/use-committed-event";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ContextType } from "react";
import { Studio } from "@/components/studio/Studio";
import { ArenaContext } from "@/components/studio/ArenaState";
import { useNarrowLayout } from "@/hooks/use-media-query";
import { TaskSelection } from "@/components/tasks/TaskSelection";
import { AnswerToolsContext } from "@/components/chat/AnswerActions";
import { LocalSpeechProvider } from "@/components/chat/LocalSpeech";
import { answerToolsStyles } from "@/styles/answer-tools";
import { ChatHighlightsProvider, ChatHighlightsButton } from "@/components/chat/ChatHighlights";
import { ChatHeaderActions } from "@/components/layout/ChatHeaderActions";
import { WorkspaceViews } from "@/components/layout/WorkspaceViews";
import { useWorkspaceViews } from "@/hooks/workspace/use-workspace-views";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { workspaceStyles } from "@/styles/workspace";
import { cn } from "@/lib/utils";
import { ConversationPanel } from "@/components/chat/ConversationPanel";
import { WorkspaceToast } from "@/components/layout/WorkspaceToast";
import { WorkspaceHeader } from "@/components/layout/WorkspaceHeader";
import { WorkspaceOverlays } from "@/components/layout/WorkspaceOverlays";
import { WorkspaceSidebar } from "@/components/layout/WorkspaceSidebar";
import { secureInferenceTargetSelected } from "@/components/providers/model-selection";

import { useWorkspaceActive } from "@/lib/workspace-active";
import { useChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { useDebateTopic } from "@/api/hooks/useDebates";
import {
  AppWorkspaceProvider,
  useAppWorkspace,
  AppDraftScope,
} from "@/components/browserapps/AppWorkspaceContext";
import { type AppDraftBridge } from "@/lib/app-draft-bridge";
import { useAppRoute } from "@/hooks/workspace/use-app-route";
import { useAppDraftTarget } from "@/components/browserapps/use-app-draft-target";
import { lazyPanel } from "@/components/ui/lazy-panel";

const AppSidePanel = lazy(() =>
  import("@/components/browserapps/AppSidePanel").then((module) => ({
    default: module.AppSidePanel,
  })),
);
const PrivateConnectionProgress = lazyPanel(
  "connection progress",
  async () => (await import("@/components/verification/PrivateConnectionProgress")).PrivateConnectionProgress,
);
const ExtensionTaskReview = lazyPanel(
  "Local tasks",
  async () => (await import("@/components/tasks/ExtensionTaskReview")).ExtensionTaskReview,
  ({ workspace }) => workspace.setExtensionTask(undefined),
);
const ProjectControls = lazyPanel(
  "project controls",
  async () => (await import("@/components/projects/ProjectControls")).ProjectControls,
);
const ProjectDialogs = lazyPanel(
  "project tools",
  async () => (await import("@/components/projects/ProjectControls")).ProjectDialogs,
  ({ workspace }) => {
    workspace.setProjectMoveTarget(undefined);
    workspace.setProjectEditor(undefined);
    workspace.setProjectRemoval(undefined);
    workspace.setProjectContextPreview(undefined);
  },
);
const ProjectsPage = lazyPanel(
  "projects",
  async () => (await import("@/components/projects/ProjectsPage")).ProjectsPage,
  ({ workspace }) => workspace.setProjectPage(undefined),
);
const DebateWorkspace = lazyPanel(
  "debate",
  async () => (await import("@/components/debate/DebateWorkspace")).DebateWorkspace,
);
const DebateSetupDialog = lazyPanel(
  "debate setup",
  async () => (await import("@/components/debate/DebateSetupDialog")).DebateSetupDialog,
  props => props.onClose(),
);
const AnswerToolsPanel = lazyPanel(
  "workbench",
  async () => (await import("@/components/chat/AnswerToolsPanel")).AnswerToolsPanel,
  ({ tools }) => tools.setOpen(false),
);

function ChatWorkspacePage({
  registerAppDraftBridge,
}: {
  registerAppDraftBridge?: (bridge: AppDraftBridge | undefined) => void;
} = {}) {
  const appWorkspace = useAppWorkspace()!;
  const [modelPickerHost, setModelPickerHost] = useState<HTMLDivElement | null>(null);
  const [debateSetupOpen, setDebateSetupOpen] = useState(false);
  const workspace = useChatWorkspace();
  const openSavedAnswer = useCommittedEvent((messageId: string) => {
    if (workspace.selectedId) void workspace.handleSelectConversation(workspace.selectedId, messageId);
  });
  useLayoutEffect(() => {
    registerAppDraftBridge?.(
      workspace.appDraftReady
        ? { bindStandalone: workspace.bindStandaloneAppDraft }
        : undefined,
    );
    return () => registerAppDraftBridge?.(undefined);
  }, [
    registerAppDraftBridge,
    workspace.appDraftReady,
    workspace.bindStandaloneAppDraft,
  ]);
  const narrowAnswerTools = useNarrowLayout("(width <= 900px)");
  const {
    appearance,
    connection,
    conversationView,
    conversationNavigation,
    isLoadingConversation,
    providerProfiles,
    activeModelSet,
    settings,
    feedback,
    setFeedback,
    setWorkspaceVerification,
    privateConnectionProgress,
    setPrivateConnectionProgress,
    setPrivacyStatusOpen,
    setSettingsEntry,
    sidebarCollapsed,
    focusMode,
    enterFocusMode,
    exitFocusMode,
    setMobileSidebarOpen,
    generationBatch,
    privacySummary,
    draft,
    setDraft,
    liveTurn,
    liveStream,
    isSending,
    isNavigating,
    secureInferenceAbortRef,
    handleCreateConversation,
    handleVerifyPrivateConnection,
    handleVerifyAgain,
    handleVerifySelectedModel,
    handleSend,
    handleCancel,
    handleCancelTarget,
    handleRetry,
    handleSelectAnswer,
    handleSkipContext,
    handleProviderChange,
    handleModelChange,
    handleTargetModelChange,
    handleAddModel,
    handleRemoveModel,
    handleToggleTheme,
    activeSelection,
    narrowLayout,
    copy,
    catalogs,
    catalog,
    selectionStatus,
  } = workspace;
  // Complete only a setup started from this empty workspace. Never switch
  // conversations if the user navigated away while the model was loading.
  const active = useWorkspaceActive();
  const startingChat = useRef<"connection" | "local" | undefined>(undefined);
  useEffect(() => {
    if (!startingChat.current) return;
    if (!active || workspace.selectedId || workspace.projectPage || workspace.showingArchived || isNavigating || isSending) {
      startingChat.current = undefined;
    } else if (selectionStatus === "ready" && !workspace.settingsEntry) {
      startingChat.current = undefined;
      void handleCreateConversation();
    } else if (startingChat.current === "connection" && !workspace.settingsEntry && !activeModelSet.length) {
      startingChat.current = undefined;
    }
  }, [active, workspace.selectedId, workspace.projectPage, workspace.showingArchived, workspace.settingsEntry,
      selectionStatus, activeModelSet.length, isNavigating, isSending, handleCreateConversation]);
  const appendAction = conversationView && !conversationView.archived &&
    !conversationView.debate_id && !isNavigating && !isLoadingConversation && !isSending &&
    !workspace.isClearingChatData
    ? (text: string) => {
        if (!text.trim()) return;
        setDraft((current) => current ? current + "\n\n" + text : text);
        const input = document.getElementById("generation-input");
        requestAnimationFrame(() => {
          if (!(input instanceof HTMLTextAreaElement) || !input.isConnected) return;
          input.focus({ preventScroll: true });
          input.setSelectionRange(input.value.length, input.value.length);
          input.scrollTop = input.scrollHeight;
        });
      }
    : undefined;
  const appendEvent = useCommittedEvent((text: string) => appendAction?.(text));
  const appendToDraft = appendAction && appendEvent;
  const noConnections = !providerProfiles.some(profile => profile.configured);
  const setupEligible = connection === "ready" && workspace.initialSelectionReady &&
    !activeModelSet.length && !workspace.showingArchived && !workspace.conversationError &&
    !conversationView?.archived && !conversationView?.messages.length &&
    !workspace.attachmentDraft.attachments.length && !isSending;
  const setupDraft = useDraftPresence(setupEligible ? draft : "");
  const firstSetup = setupEligible && setupDraft === "empty";
  const bindMainAppDraft = useAppDraftTarget({
    id: conversationView?.id ?? "new",
    draft,
    busy: isSending || isNavigating || isLoadingConversation,
    change: setDraft,
    addContext: workspace.attachmentDraft.addAppContext,
  });
  const tools = workspace.answerTools;
  const bindSideAppDraft = useAppDraftTarget({
    id: tools.sideConversation?.id ?? "side",
    draft: tools.state.draft,
    busy: tools.busy || tools.externalBusy,
    change: tools.state.setDraft,
    addContext: tools.attachments.addAppContext,
  });
  const answerBusy = isSending || isNavigating || tools.busy || tools.externalBusy;
  const ask = useCommittedEvent((...args: Parameters<typeof tools.openAsk>) => {
    appWorkspace.close();
    tools.openAsk(...args);
  });
  const append = useCommittedEvent((source: Parameters<typeof tools.appendToCanvas>[0], text: string) => {
    appWorkspace.close();
    return tools.appendToCanvas({ ...source, saveProjectId: conversationView?.project_id ?? "" }, text);
  });
  const edit = useCommittedEvent((source: Parameters<typeof tools.openEditor>[0]) => {
    appWorkspace.close();
    tools.openEditor({ ...source, saveProjectId: conversationView?.project_id ?? "" });
  });
  const answerActions = useMemo<ContextType<typeof AnswerToolsContext>>(
    () => ({busy:answerBusy,ask,append,edit}), [answerBusy,ask,append,edit],
  );
  useAppRoute(workspace, firstSetup, bindMainAppDraft);
  const debateTopic = useDebateTopic(conversationView?.debate_id);
  const views = useWorkspaceViews(workspace, () => setDebateSetupOpen(true));
  const compactViews = useNarrowLayout("(width < 768px)");
  const switcher = !firstSetup && !focusMode && <WorkspaceViews views={views} />;

  return (
    <LocalSpeechProvider
      conversationId={workspace.projectPage ? "projects" : conversationView?.id}
      onDiscover={() => {
        workspace.setLocalCapabilityEntry({
          tab: "discover",
          purpose: "speak",
        });
        setSettingsEntry("local-models");
      }}
      onSettings={() => {
        workspace.setLocalCapabilityEntry({ tab: "speech" });
        setSettingsEntry("local-models");
      }}
    >
      <Studio workspace={workspace} appendDraft={appendToDraft}>
      {workspace.extensionTask && <ExtensionTaskReview workspace={workspace} append={appendToDraft} />}
      <main
        className={cn(
          focusMode ? workspaceStyles.focusSurface : workspaceStyles.surface,
          "surface surface--focused surface--nearai",
        )}
        aria-label={copy.chatSurface}
        data-focus-mode={focusMode ? "true" : undefined}
      >
        <section
          className={cn(
            focusMode
              ? workspaceStyles.focusWorkspace
              : workspaceStyles.workspace,
            "workspace workspace--focused workspace--nearai",
          )}
          aria-label={copy.chatSurface}
        >
          <div
            className={cn(
              focusMode || views.hideSidebar
                ? workspaceStyles.focusBody
                : workspaceStyles.workspace_body,
              `workspace__body workspace__body--nearai${sidebarCollapsed ? " workspace__body--sidebar-collapsed" : ""}`,
            )}
          >
            <WorkspaceSidebar workspace={workspace} revealHidden={views.hideSidebar ? views.revealSidebar : undefined} />
            <div
              className={cn(workspaceStyles.workspace_main, "workspace__main")}
            >
              {workspace.projectPage ? (
                <ProjectsPage workspace={workspace} />
              ) : (
                <ChatHighlightsProvider view={conversationView} onDraft={appendToDraft}
                  onNavigate={openSavedAnswer}>
                  <WorkspaceHeader
                    views={!compactViews && switcher}
                    actions={!conversationView?.debate_id && !firstSetup && (
                      <>
                        <ChatHighlightsButton />
                        <ChatHeaderActions
                          showNewDebate={Boolean(views.resumeTitle) || focusMode}
                          disableDebate={isSending || isNavigating || connection !== "ready"}
                          newDebate={() => setDebateSetupOpen(true)}
                          toolsOpen={!appWorkspace.panel && workspace.answerTools.open}
                          toolsBusy={workspace.answerTools.busy}
                          toggleTools={() => {
                            appWorkspace.close();
                            workspace.answerTools.setOpen((value) => appWorkspace.panel ? true : !value);
                          }}
                        />
                      </>
                    )}
                    modelPickerHost={modelPickerHost}
                    hideModelControls={firstSetup && noConnections}
                    onOpenLocalModels={() => setSettingsEntry("local-models")}
                    debateMode={Boolean(conversationView?.debate_id)}
                    focusMode={focusMode}
                    onEnterFocus={enterFocusMode}
                    onExitFocus={exitFocusMode}
                    profiles={providerProfiles}
                    activeProviderId={activeSelection.providerId}
                    activeModelId={activeSelection.modelId}
                    activeModelSet={activeModelSet}
                    catalog={catalog}
                    catalogs={catalogs}
                    title={
                      debateTopic ?? conversationView?.title ?? copy.newChat
                    }
                    theme={settings.theme}
                    appearance={appearance}
                    onToggleTheme={narrowLayout || sidebarCollapsed || focusMode || views.hideSidebar
                      ? () => void handleToggleTheme() : undefined}
                    privacyLabel={
                      privacySummary.status === "paged" ? copy.privacyStatus : privacySummary.status === "confidential"
                        ? copy.chatConfidential
                        : privacySummary.status === "gateway"
                          ? copy.verificationGateway
                          : privacySummary.status === "partial"
                            ? copy.chatPartiallyVerified
                            : privacySummary.status === "empty"
                              ? copy.privacyNoData
                              : copy.chatUnverified
                    }
                    privacyTone={privacySummary.status}
                    onProviderChange={handleProviderChange}
                    onModelChange={(modelId) => void handleModelChange(modelId)}
                    onTargetModelChange={handleTargetModelChange}
                    onAddModel={(profile, modelId) =>
                      void handleAddModel(profile, modelId)
                    }
                    onRemoveModel={(target) => void handleRemoveModel(target)}
                    onApplyModelSet={(targets) =>
                      void workspace.handleApplyModelSet(targets)
                    }
                    onVerifyPrivateConnection={
                      secureInferenceTargetSelected(
                        activeModelSet,
                        providerProfiles,
                        catalogs,
                      )
                        ? () => void handleVerifyPrivateConnection()
                        : undefined
                    }
                    onOpenPrivateVerification={
                      secureInferenceTargetSelected(
                        activeModelSet,
                        providerProfiles,
                        catalogs,
                      )
                        ? () => void handleVerifySelectedModel()
                        : undefined
                    }
                    onOpenPrivacyStatus={() => setPrivacyStatusOpen(true)}
                    connection={connection}
                    disabled={isSending || isNavigating || connection !== "ready"}
                    onOpenSidebar={
                      narrowLayout
                        ? () => setMobileSidebarOpen(true)
                        : views.hideSidebar ? views.revealSidebar : undefined
                    }
                    copy={copy}
                  />
                  {compactViews && switcher && (
                    <div className={workspaceStyles.mobileViews}>{switcher}</div>
                  )}
                  {(conversationView?.project_id || feedback?.message.includes("240,000")) && (
                    <ProjectControls workspace={workspace} />
                  )}
                  <div className="relative shrink-0">
                    {feedback ? (
                      <WorkspaceToast
                        feedback={feedback}
                        onDismiss={setFeedback}
                      />
                    ) : null}
                  </div>
                  {conversationView?.debate_id ? (
                    <DebateWorkspace
                      key={conversationView.debate_id}
                      id={conversationView.debate_id}
                      focusMode={focusMode}
                      newDebateDisabled={
                        isSending || isNavigating || connection !== "ready"
                      }
                      onNewDebate={() => setDebateSetupOpen(true)}
                    />
                  ) : (
                    <div className={`${answerToolsStyles.layout} relative`}>
                      <TaskSelection scope={conversationView?.id + "/" + conversationView?.project_id}>
                      <AnswerToolsContext.Provider value={answerActions}>
                        <div
                          className={cn(answerToolsStyles.main, views.view === "workbench" && workspaceStyles.sourceChat)}
                          inert={
                            appWorkspace.panel
                              ? appWorkspace.expanded || narrowAnswerTools
                              : workspace.answerTools.open && narrowAnswerTools
                          }
                        >
                          {views.view === "workbench" && !narrowAnswerTools && (
                            <div className={workspaceStyles.sourceToolbar}>
                              <span className={workspaceStyles.sourceLabel}>
                                <MessageCircle className="size-4" aria-hidden="true" />
                                {tools.documentSource?.conversationId && tools.documentSource.conversationId === conversationView?.id
                                  ? "Source chat" : "Current chat"}
                              </span>
                              <Button size="xs" variant="ghost" onClick={() => views.select("chat")}>
                                <ArrowLeft aria-hidden="true" /> Back to chat
                              </Button>
                            </div>
                          )}
                          <AppDraftScope value={bindMainAppDraft}>
                            <ConversationPanel
                              modelPickerRef={setModelPickerHost}
                              contextChangePending={workspace.contextChangePending}
                              retryContextRefresh={workspace.retryContextRefresh}
                              interactive={{
                                enabled: workspace.interactiveEnabled,
                                onContinue: (
                                  interaction,
                                  question,
                                  callbacks,
                                ) =>
                                  void handleSend({
                                    interaction,
                                    body: question,
                                    preserveDraft: true,
                                    ...callbacks,
                                  }),
                              }}
                              execution={{
                                localOnly: workspace.localOnly,
                                projectLocalOnly: workspace.projectLocalOnly,
                                localChoice: workspace.localChoice,
                                setLocalOnly: workspace.setLocalOnly,
                                openLocalModels: () => setSettingsEntry("local-models"),
                                discover: purpose => {
                                  workspace.setLocalCapabilityEntry(purpose === "speak" ? {tab:"speech"} : {tab:"discover", purpose});
                                  setSettingsEntry("local-models");
                                },
                              }}
                              webSearch={{
                                ...workspace.webSearch,
                                budgetLabel: workspace.webSearch.budgetLabel(
                                  activeModelSet.length,
                                ),
                              }}
                              focusMode={focusMode}
                              attachmentDraft={workspace.attachmentDraft}
                              imageTargetWarning={workspace.imageTargetWarning}
                              view={
                                isLoadingConversation
                                  ? undefined
                                  : conversationView
                              }
                              copy={copy}
                              isLoading={isLoadingConversation}
                              onSend={(miniApp, onAccepted) =>
                                void handleSend(
                                  miniApp
                                    ? {
                                        body: draft.get(),
                                        miniApp,
                                        interactive: false,
                                        onAccepted,
                                      }
                                    : undefined,
                                )
                              }
                              onCancel={() => void handleCancel()}
                              onCompare={() => {
                                exitFocusMode();
                                requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".workspace__header .model-selector__comparison-toggle")?.click());
                              }}
                              onChooseModel={() => {
                                exitFocusMode();
                                requestAnimationFrame(() => {
                                  const picker = document.querySelector<HTMLInputElement>(
                                    '.workspace__main .model-selector [aria-label="Model"]',
                                  );
                                  if (picker && !picker.disabled) picker.focus();
                                  else if (activeModelSet.length > 1) {
                                    document.querySelector<HTMLButtonElement>(".workspace__header .model-selector__comparison-toggle")?.click();
                                  } else setSettingsEntry("provider");
                                });
                              }}
                              onEditPrompt={(
                                batchId,
                                body,
                                targets,
                                callbacks,
                              ) =>
                                void handleSend({
                                  editOfBatchId: batchId,
                                  body,
                                  targets,
                                  ...callbacks,
                                })
                              }
                              onRetry={(batchID, targetID) =>
                                void handleRetry(batchID, targetID)
                              }
                              onCreateConversation={(body) =>
                                void handleCreateConversation(undefined, body)
                              }
                              onOpenSettings={() =>
                                setSettingsEntry("provider")
                              }
                              generationBatch={generationBatch}
                              history={workspace.history}
                              navigation={conversationNavigation}
                              generationBatches={
                                conversationView?.generation_batches ?? []
                              }
                              liveTurn={liveTurn}
                              liveStream={liveStream}
                              draft={draft}
                              onAppendDraft={appendToDraft}
                              onDraftChange={(value) => {
                                if (!isNavigating) setDraft(value);
                              }}
                              privateMode={secureInferenceTargetSelected(
                                activeModelSet,
                                providerProfiles,
                                catalogs,
                              )}
                              isSending={isSending}
                              navigationBusy={isNavigating}
                              connectionReady={connection === "ready"}
                              onRetryCatalogs={workspace.retryCatalogs}
                              refreshing={workspace.refreshing}
                              setup={firstSetup ? {
                                  localCatalog: catalogs["cove-local"],
                                  connect: preset => {
                                    startingChat.current = workspace.selectedId ? undefined : "connection";
                                    workspace.setSetupPreset(preset);
                                    setSettingsEntry("provider");
                                  },
                                  useLocal: async modelId => {
                                    startingChat.current = workspace.selectedId ? undefined : "local";
                                    const changed = await workspace.handleApplyModelSet([
                                      { providerId: "cove-local", modelId },
                                    ]);
                                    if (!changed) startingChat.current = undefined;
                                    return changed;
                                  },
                                  manage: () => setSettingsEntry("local-models"),
                                } : undefined}
                              providerStatus={selectionStatus}
                              activeModelSet={activeModelSet}
                              profiles={providerProfiles}
                              onCancelTarget={(batchID, generationID) =>
                                void handleCancelTarget(batchID, generationID)
                              }
                              onSelectAnswer={(batchID, generationID) =>
                                void handleSelectAnswer(batchID, generationID)
                              }
                              onSkipContext={(batchID) =>
                                void handleSkipContext(batchID)
                              }
                              onVerifyAgain={(targetID, kind) =>
                                handleVerifyAgain(targetID, kind)
                              }
                            />
                          </AppDraftScope>
                        </div>
                      </AnswerToolsContext.Provider>
                      </TaskSelection>
                      {appWorkspace.panel && (
                        <Suspense
                          fallback={<LoadingStatus>Opening app panel…</LoadingStatus>}
                        >
                          <AppSidePanel localOnly={workspace.localOnly} />
                        </Suspense>
                      )}
                      {!appWorkspace.panel && workspace.answerTools.open && (
                        <AppDraftScope value={bindSideAppDraft}>
                          <ArenaContext.Provider value={undefined}>
                            <AnswerToolsPanel tools={workspace.answerTools} />
                          </ArenaContext.Provider>
                        </AppDraftScope>
                      )}
                    </div>
                  )}
                </ChatHighlightsProvider>
              )}
              {privateConnectionProgress ? (
                <PrivateConnectionProgress
                  providerName={privateConnectionProgress.providerName}
                  modelIds={privateConnectionProgress.modelIds}
                  phase={privateConnectionProgress.phase}
                  failedAt={privateConnectionProgress.failedAt}
                  message={privateConnectionProgress.message}
                  copy={copy}
                  onClose={() => {
                    if (
                      privateConnectionProgress.phase !== "complete" &&
                      privateConnectionProgress.phase !== "failed"
                    ) {
                      secureInferenceAbortRef.current?.abort();
                    }
                    setPrivateConnectionProgress(undefined);
                  }}
                  onOpenDetails={
                    privateConnectionProgress.verification
                      ? () => {
                          setWorkspaceVerification(
                            privateConnectionProgress.verification,
                          );
                          setPrivateConnectionProgress(undefined);
                        }
                      : undefined
                  }
                />
              ) : null}
            </div>
          </div>
        </section>
        <WorkspaceOverlays workspace={workspace} />
        {(workspace.projectEditor !== undefined || workspace.projectMoveTarget ||
          workspace.projectRemoval || workspace.projectContextPreview) && (
          <ProjectDialogs workspace={workspace} />
        )}
        <DebateSetupDialog
          open={debateSetupOpen}
          onClose={() => setDebateSetupOpen(false)}
          guardNavigation={workspace.guardNavigation}
          profiles={providerProfiles}
          catalogs={catalogs}
          activeModelSet={activeModelSet}
          onStarted={(id) => {
            views.setWideDebate(id);
            workspace.answerTools.setOpen(false);
            workspace.setSelectedId(id);
            workspace.setShowingArchived(false);
          }}
          onOpenSettings={() => setSettingsEntry("provider")}
        />
      </main>
      </Studio>
    </LocalSpeechProvider>
  );
}

export function ChatPage(props: Parameters<typeof ChatWorkspacePage>[0] = {}) {
  return (
    <AppWorkspaceProvider>
      <ChatWorkspacePage {...props} />
    </AppWorkspaceProvider>
  );
}
