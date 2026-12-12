import { pastAnswerFilename, pastAnswerRequest } from "@/lib/chat/mind-map";
import { updateBrowserCapture, type BrowserCaptureDraft } from "@/api/browser-captures";
import { answerToolsCopy as toolCopy } from "@/messages/answer-tools";
import { useNarrowLayout } from "@/hooks/use-media-query";
import { AnswerToolsContext } from "@/components/chat/AnswerActions";
import { LocalSpeechProvider } from "@/components/chat/LocalSpeech";
import { AnswerToolsPanel } from "@/components/chat/AnswerToolsPanel";
import { answerToolsStyles } from "@/styles/answer-tools";
import { Button } from "@/components/ui/button";
import { PanelRightOpen } from "lucide-react";
import { workspaceStyles } from "@/styles/workspace";
import { cn } from "@/lib/utils";
import { ConversationPanel } from "@/components/chat/ConversationPanel";
import { WorkspaceToast } from "@/components/layout/WorkspaceToast";
import { WorkspaceHeader } from "@/components/layout/WorkspaceHeader";
import { WorkspaceOverlays } from "@/components/layout/WorkspaceOverlays";
import { ProjectsPage } from "@/components/projects/ProjectsPage";
import {
  ProjectControls,
  ProjectDialogs,
} from "@/components/projects/ProjectControls";
import { WorkspaceSidebar } from "@/components/layout/WorkspaceSidebar";
import { secureInferenceTargetSelected } from "@/components/providers/model-selection";
import { PrivateConnectionProgress } from "@/components/verification/PrivateConnectionProgress";
import { privacyStatusFromConversation } from "@/lib/verification/privacy-status";

import { useChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { useDebateTopic } from "@/api/hooks/useDebates";
import { lazy, Suspense, useState } from "react";
import {
  AppWorkspaceProvider,
  useAppWorkspace,
  AppDraftScope,
} from "@/components/browserapps/AppWorkspaceContext";
const AppSidePanel = lazy(() =>
  import("@/components/browserapps/AppSidePanel").then((module) => ({
    default: module.AppSidePanel,
  })),
);
import { DebateSetupDialog } from "@/components/debate/DebateSetupDialog";
import { DebateWorkspace } from "@/components/debate/DebateWorkspace";
import { type AppDraftBridge } from "@/lib/app-draft-bridge";
import { isConversationId } from "@/lib/launcher-intent";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { useAppDraftTarget } from "@/components/browserapps/use-app-draft-target";
import { useEffect, useRef, useLayoutEffect } from "react";
import { MessagesSquare } from "lucide-react";

function ChatWorkspacePage({
  registerAppDraftBridge,
  capture,
  onCaptureReady,
}: {
  capture?: BrowserCaptureDraft;
  onCaptureReady?: () => void;
  registerAppDraftBridge?: (bridge: AppDraftBridge | undefined) => void;
} = {}) {
  const appWorkspace = useAppWorkspace()!;
  const [debateSetupOpen, setDebateSetupOpen] = useState(false);
  const workspace = useChatWorkspace({ capture });
  const [captureRetry, setCaptureRetry] = useState(0);
  const [captureError, setCaptureError] = useState("");
  const [deliveredId, setDeliveredId] = useState<string>();
  const inDraft = !!capture && workspace.selectedId === capture.conversationId &&
    workspace.attachmentDraft.attachments.some(item => item.key === capture.id);
  useEffect(() => {
    if (capture && inDraft) setDeliveredId(capture.id);
  }, [capture, inDraft]);
  useEffect(() => {
    if (!capture || deliveredId !== capture.id) return;
    let active = true;
    void updateBrowserCapture(capture.id, "accepted", capture.conversationId).then(
      () => { if (active) { setCaptureError(""); onCaptureReady?.(); } },
      () => { if (active) setCaptureError("The selection is in your draft. Cove could not confirm delivery."); },
    );
    return () => { active = false; };
  }, [capture, deliveredId, captureRetry, onCaptureReady]);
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
    draft,
    setDraft,
    liveTurn,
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
  const routedDebate = useRef("");
  useEffect(() => {
    if (connection !== "ready" || isNavigating || !workspace.appDraftReady) return;
    function openFromAddress() {
      const address = new URL(window.location.href);
      const id = address.searchParams.get("app");
      if (!isConversationId(id)) return;
      if (conversationView?.debate_id) {
        if (routedDebate.current !== id) {
          routedDebate.current = id;
          void handleCreateConversation();
        }
        return;
      }
      routedDebate.current = "";
      workspace.setProjectPage(undefined);
      appWorkspace.open(bindMainAppDraft(), id);
      address.searchParams.delete("app");
      navigateWorkspace(address.pathname + address.search + address.hash, true);
    }
    openFromAddress();
    window.addEventListener("popstate", openFromAddress);
    return () => window.removeEventListener("popstate", openFromAddress);
  }, [
    connection,
    workspace.appDraftReady,
    isNavigating,
    conversationView?.id,
    conversationView?.debate_id,
    appWorkspace.open,
    bindMainAppDraft,
  ]);
  const debateTopic = useDebateTopic(conversationView?.debate_id);

  const privacySummary = privacyStatusFromConversation(
    conversationView,
    generationBatch,
    providerProfiles,
  );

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
      <main
        className={cn(
          focusMode ? workspaceStyles.focusSurface : workspaceStyles.surface,
          "surface surface--focused surface--nearai",
        )}
        aria-label={copy.chatSurface}
        data-focus-mode={focusMode ? "true" : undefined}
      >
        {captureError && <div role="alert" className="flex items-center gap-2 p-2 text-sm">
          {captureError}
          <Button variant="outline" size="sm" onClick={() => setCaptureRetry(value => value + 1)}>Retry confirmation</Button>
        </div>}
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
              focusMode
                ? workspaceStyles.focusBody
                : workspaceStyles.workspace_body,
              `workspace__body workspace__body--nearai${sidebarCollapsed ? " workspace__body--sidebar-collapsed" : ""}`,
            )}
          >
            <WorkspaceSidebar workspace={workspace} />
            <div
              className={cn(workspaceStyles.workspace_main, "workspace__main")}
            >
              {workspace.projectPage ? (
                <ProjectsPage workspace={workspace} />
              ) : (
                <>
                  <WorkspaceHeader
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
                    onToggleTheme={() => void handleToggleTheme()}
                    privacyLabel={
                      privacySummary.status === "confidential"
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
                    onTargetModelChange={(targetIndex, modelId) =>
                      void handleTargetModelChange(targetIndex, modelId)
                    }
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
                    disabled={isSending}
                    onOpenSidebar={
                      narrowLayout
                        ? () => setMobileSidebarOpen(true)
                        : undefined
                    }
                    copy={copy}
                  />
                  <ProjectControls workspace={workspace} />
                  <div className="relative shrink-0">
                    {feedback ? (
                      <WorkspaceToast
                        feedback={feedback}
                        onDismiss={setFeedback}
                      />
                    ) : null}
                  </div>
                  {!conversationView?.debate_id && (
                    <div className="flex shrink-0 justify-end gap-2 border-b border-border/40 px-4 py-1">
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={
                          isSending || isNavigating || connection !== "ready"
                        }
                        onClick={() => setDebateSetupOpen(true)}
                      >
                        <MessagesSquare aria-hidden="true" />
                        New debate
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        aria-expanded={!appWorkspace.panel && workspace.answerTools.open}
                        onClick={() => {
                          appWorkspace.close();
                          workspace.answerTools.setOpen((value) => appWorkspace.panel ? true : !value);
                        }}
                      >
                        <PanelRightOpen aria-hidden="true" />
                        {toolCopy.title}
                        {workspace.answerTools.busy ? " · Working…" : ""}
                      </Button>
                    </div>
                  )}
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
                      <AnswerToolsContext.Provider
                        value={{
                          busy: isSending || isNavigating,
                          mapUnavailable: conversationView?.archived || activeModelSet.length !== 1
                            ? "Open an active conversation with one model."
                            : workspace.attachmentDraft.attachments.length >= 4
                              ? "Remove an attachment to add this answer."
                              : workspace.attachmentDraft.attachments.some(item => item.name === pastAnswerFilename)
                                ? "Remove the previous answer attachment first."
                                : undefined,
                          stageMap: (source) => {
                            if (source.conversationId !== conversationView?.id || isNavigating || isSending) return;
                            void workspace.attachmentDraft.addAttachments([new File([source.body], pastAnswerFilename, {type:"text/plain"})]);
                            setDraft(draft.trim() ? pastAnswerRequest+"\n\n"+draft : pastAnswerRequest);
                            requestAnimationFrame(()=>document.getElementById("generation-input")?.focus());
                          },
                          ask: (...args) => {
                            appWorkspace.close();
                            workspace.answerTools.openAsk(...args);
                          },
                          edit: (...args) => {
                            appWorkspace.close();
                            workspace.answerTools.openEditor(...args);
                          },
                        }}
                      >
                        <div
                          className={answerToolsStyles.main}
                          inert={
                            appWorkspace.panel
                              ? appWorkspace.expanded || narrowAnswerTools
                              : workspace.answerTools.open && narrowAnswerTools
                          }
                        >
                          <AppDraftScope value={bindMainAppDraft}>
                            <ConversationPanel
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
                                setLocalOnly: workspace.setLocalOnly,
                                openLocalModels: () =>
                                  setSettingsEntry("local-models"),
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
                                        body: draft,
                                        miniApp,
                                        interactive: false,
                                        onAccepted,
                                      }
                                    : undefined,
                                )
                              }
                              onCancel={() => void handleCancel()}
                              onChooseModel={() => {
                                exitFocusMode();
                                requestAnimationFrame(() =>
                                  document
                                    .querySelector<HTMLInputElement>(
                                      '.model-selector [aria-label="Model"]',
                                    )
                                    ?.focus(),
                                );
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
                              navigation={conversationNavigation}
                              generationBatches={
                                conversationView?.generation_batches ?? []
                              }
                              liveTurn={liveTurn}
                              draft={draft}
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
                      {appWorkspace.panel && (
                        <Suspense
                          fallback={<p role="status">Opening app panel…</p>}
                        >
                          <AppSidePanel />
                        </Suspense>
                      )}
                      {!appWorkspace.panel && workspace.answerTools.open && (
                        <AppDraftScope value={bindSideAppDraft}>
                          <AnswerToolsPanel tools={workspace.answerTools} />
                        </AppDraftScope>
                      )}
                    </div>
                  )}
                </>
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
        <ProjectDialogs workspace={workspace} />
        <DebateSetupDialog
          open={debateSetupOpen}
          onClose={() => setDebateSetupOpen(false)}
          profiles={providerProfiles}
          catalogs={catalogs}
          activeModelSet={activeModelSet}
          onStarted={(id) => {
            workspace.answerTools.setOpen(false);
            workspace.setSelectedId(id);
            workspace.setShowingArchived(false);
          }}
          onOpenSettings={() => setSettingsEntry("provider")}
        />
      </main>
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
