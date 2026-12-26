import { LocalFileToolsDialog } from "@/components/settings/LocalTools";
import { useDraftPresence } from "@/hooks/chat/use-composer-draft";
import { ArrowUpRight, ChevronDown, Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState, type DragEvent } from "react";
import type { ConversationView } from "@cove/api-contract";
import { ConversationPanel } from "@/components/chat/ConversationPanel";
import { WorkspaceOverlays } from "@/components/layout/WorkspaceOverlays";
import { WorkspaceToast } from "@/components/layout/WorkspaceToast";
import { ModelSelector } from "@/components/providers/ModelSelector";
import { secureInferenceTargetSelected } from "@/components/providers/model-selection";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogOverlay,
  DialogTitle,
} from "@/components/ui/dialog";
import { useChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { useQuickPanelBridge } from "@/hooks/workspace/use-quick-panel-bridge";
import { useQuickPanelHeight } from "@/hooks/workspace/use-quick-panel-height";
import { useQuickPanelImport } from "@/hooks/workspace/use-quick-panel-import";
import { postQuickPanelMessage } from "@/lib/quick-panel";

const composerId = "quick-panel-input";
type PhotoTool = "ocr" | "background_removal";
const emptyConversation: ConversationView = {
  id: "",
  title: "Quick chat",
  created_at: "",
  updated_at: "",
  messages: [],
};

export function QuickPanelPage() {
  const { focusComposer, hasShown, recovery, reconnect } =
    useQuickPanelBridge(composerId);
  const workspace = useChatWorkspace({
    quickPanel: true,
    catalogsEnabled: hasShown,
  });
  const [modelsOpen, setModelsOpen] = useState(false);
  const [photoTool, setPhotoTool] = useState<{ id: string; tool: PhotoTool; file: File }>();
  const panelRef = useRef<HTMLElement>(null);
  useQuickPanelHeight(
    panelRef,
    workspace.attachmentDraft.attachments.length > 0,
  );
  const {
    activeModelSet,
    catalog,
    catalogs,
    conversationView,
    copy,
    isNavigating,
    isSending,
    providerProfiles,
    selectedId,
    selectionStatus,
  } = workspace;
  const { pending, take } = useQuickPanelImport(workspace.setFeedback);
  const connectionReady = workspace.connection === "ready" && !recovery;
  const busy =
    isSending ||
    isNavigating ||
    Boolean(conversationView?.active_generation_batch);
  const hasDraft = Boolean(
    useDraftPresence(workspace.draft) !== "empty" ||
      workspace.attachmentDraft.attachments.length ||
      workspace.interactiveDirty,
  );
  const canImport =
    connectionReady &&
    !busy &&
    !workspace.isClearingChatData &&
    !workspace.confirmation &&
    !workspace.settingsEntry &&
    !modelsOpen;
  const canContinue = Boolean(
    selectedId && conversationView?.messages.length && !busy,
  );
  const modelLabel =
    activeModelSet.length > 1
      ? `${copy.modelComparison} · ${activeModelSet.length}`
      : workspace.activeSelection.modelId || copy.selectModel;

  useLayoutEffect(() => {
    if (!selectedId && !workspace.confirmation) focusComposer();
  }, [focusComposer, selectedId, workspace.confirmation]);

  useLayoutEffect(() => {
    if (pending && pending.attachment?.source !== "photo" && canImport && !selectedId && !hasDraft) {
      applyImport(false);
    }
  });

  function dismissImport() {
    if (pending && take(pending.id)) focusComposer();
  }

  function applyImport(startNew: boolean) {
    if (!pending || !canImport) return;
    const apply = () => {
      take(pending.id, incoming => {
        if (incoming.imagePNG && !workspace.attachmentDraft.addScreenCapture(incoming.imagePNG, incoming.textIssue)) {
          workspace.setFeedback("Remove an attachment before adding the screenshot.");
          return false;
        }
        if (incoming.attachment) {
          const { name, data } = incoming.attachment;
          if (!workspace.attachmentDraft.addDesktopAttachment({ name, data })) {
            workspace.setFeedback("Remove an attachment before adding this file.");
            return false;
          }
        }
        if (incoming.text) {
          workspace.setDraft(body => body ? `${body}\n\n${incoming.text}` : incoming.text);
        }
        return true;
      });
      focusComposer();
    };
    if (startNew) {
      workspace.replaceQuickChat("", apply);
    } else {
      apply();
    }
  }

  function openPhotoTool(tool: PhotoTool) {
    if (!canImport || pending?.attachment?.source !== "photo") return;
    const { id, attachment } = pending;
    const data = Uint8Array.from(atob(attachment.data), character => character.charCodeAt(0));
    setPhotoTool({ id, tool, file: new File([data], attachment.name, { type: "image/png" }) });
  }

  function usePhotoText(id: string, text: string) {
    if (!canImport || !take(id)) return false;
    workspace.setDraft(body => body ? `${body}\n\n${text}` : text);
    focusComposer();
    return true;
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (connectionReady && !busy) {
      void workspace.attachmentDraft.addAttachments(
        Array.from(event.dataTransfer.files),
      );
      focusComposer();
    }
  }

  function openProviderSettings() {
    setModelsOpen(false);
    postQuickPanelMessage({ action: "open-provider-settings" });
  }

  return (
    <main
      ref={panelRef}
      aria-label="Cove Quick Panel"
      className="relative flex h-dvh min-h-0 flex-col overflow-hidden bg-background"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect =
          connectionReady && !busy ? "copy" : "none";
      }}
      onDrop={handleDrop}
    >
      {selectedId && (
        <header className="flex min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border/65 px-3">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={workspace.startBlankQuickChat}
          >
            <Plus aria-hidden="true" />
            {copy.newChat}
          </Button>
          {canContinue && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() =>
                postQuickPanelMessage({
                  action: "open-chat",
                  conversationId: selectedId,
                })
              }
            >
              Continue in Cove
              <ArrowUpRight aria-hidden="true" />
            </Button>
          )}
        </header>
      )}
      {canContinue && hasDraft && <p className="shrink-0 px-4 py-1 text-xs text-muted-foreground" role="status">
        Continue in Cove opens the saved chat. Unsent text and attachments stay in this panel.
      </p>}
      {workspace.feedback && (
        <div className="relative shrink-0 [&_.workspace__feedback]:relative [&_.workspace__feedback]:inset-auto [&_.workspace__feedback]:mx-3 [&_.workspace__feedback]:my-1">
          <WorkspaceToast
            feedback={workspace.feedback}
            onDismiss={workspace.setFeedback}
          />
        </div>
      )}
      {!connectionReady && (
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-2 text-xs text-muted-foreground">
          <p role="status">
            {recovery === "connecting"
              ? "Reconnecting to Cove…"
              : workspace.connection === "loading" && !recovery
                ? "Connecting to Cove…"
                : "The Local Service is unavailable."}
          </p>
          {(recovery === "failed" ||
            (workspace.connection === "unavailable" && !recovery)) && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={reconnect}
            >
              Reconnect
            </Button>
          )}
        </div>
      )}
      {pending && (
        <section
          aria-label="Content from macOS"
          className="max-h-[55dvh] min-w-0 shrink-0 space-y-1.5 overflow-auto overscroll-contain border-b border-border bg-muted px-3 py-2 text-xs"
        >
          <p role="status" className="font-medium">
            Content from macOS
          </p>
          {pending.imagePNG && (
            <img
              alt="Screen capture awaiting import"
              src={`data:image/png;base64,${pending.imagePNG}`}
              className="max-h-20 max-w-full rounded border border-border object-contain"
            />
          )}
          {pending.attachment && (
            <p className="break-all">{pending.attachment.name}</p>
          )}
          {pending.attachment?.source === "photo" && (
            <img
              alt="Selected photo awaiting review"
              src={`data:image/png;base64,${pending.attachment.data}`}
              className="max-h-20 max-w-full rounded border border-border object-contain"
            />
          )}
          {pending.text && (
            <p className="max-h-14 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">
              {pending.text}
            </p>
          )}
          {pending.textIssue && <p className="text-muted-foreground">{pending.textIssue}</p>}
          {hasDraft && (
            <p className="text-muted-foreground">
              Starting a new draft discards your current unsent text,
              attachments, and card question.
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {pending.attachment?.source === "photo" && <>
              <Button type="button" size="xs" variant="outline" disabled={!canImport}
                onClick={() => openPhotoTool("ocr")}>Extract Text</Button>
              <Button type="button" size="xs" variant="outline" disabled={!canImport}
                onClick={() => openPhotoTool("background_removal")}>Remove Background</Button>
            </>}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!canImport}
              onClick={() => applyImport(false)}
            >
              Add to Current Draft
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!canImport}
              onClick={() => applyImport(true)}
            >
              Start New Draft
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={dismissImport}
            >
              Dismiss
            </Button>
          </div>
        </section>
      )}
      <ConversationPanel
        contextChangePending={workspace.contextChangePending}
        retryContextRefresh={workspace.retryContextRefresh}
        interactive={{
          enabled: workspace.interactiveEnabled,
          onContinue: (interaction, question, callbacks) =>
            void workspace.handleSend({
              interaction,
              body: question,
              preserveDraft: true,
              ...callbacks,
            }),
        }}
        focusMode
        quickPanel
        quickPanelModelControl={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 min-w-0 shrink gap-1 px-1.5 text-[11px]"
            aria-label={`${copy.model} · ${modelLabel}`}
            aria-haspopup="dialog"
            disabled={busy || !connectionReady}
            title={activeModelSet.map((target) => target.modelId).join(", ")}
            onClick={() => setModelsOpen(true)}
          >
            <span className="min-w-0 truncate">{modelLabel}</span>
            <ChevronDown aria-hidden="true" className="size-3" />
          </Button>
        }
        connectionReady={connectionReady}
        composerId={composerId}
        view={conversationView ?? emptyConversation}
        copy={copy}
        attachmentDraft={workspace.attachmentDraft}
        imageTargetWarning={workspace.imageTargetWarning}
        execution={{
          localOnly: workspace.localOnly,
          projectLocalOnly: workspace.projectLocalOnly,
          localChoice: workspace.localChoice,
          setLocalOnly: workspace.setLocalOnly,
          openLocalModels: () => workspace.setSettingsEntry("local-models"),
        }}
        webSearch={
          selectedId
            ? {
                ...workspace.webSearch,
                budgetLabel: workspace.webSearch.budgetLabel(
                  activeModelSet.length,
                ),
              }
            : undefined
        }
        draft={workspace.draft}
        onDraftChange={workspace.setDraft}
        onSend={() => void workspace.handleQuickPanelSend()}
        onCancel={() => void workspace.handleCancel()}
        onRetry={(batchId, targetId) =>
          void workspace.handleRetry(batchId, targetId)
        }
        onCancelTarget={(batchId, generationId) =>
          void workspace.handleCancelTarget(batchId, generationId)
        }
        onRetryCatalogs={workspace.retryCatalogs}
        refreshing={workspace.refreshing}
        onChooseModel={() => setModelsOpen(true)}
        onOpenSettings={openProviderSettings}
        onSelectAnswer={(batchId, generationId) =>
          void workspace.handleSelectAnswer(batchId, generationId)
        }
        onSkipContext={(batchId) => void workspace.handleSkipContext(batchId)}
        onVerifyAgain={workspace.handleVerifyAgain}
        generationBatch={workspace.generationBatch}
        history={workspace.history}
        generationBatches={conversationView?.generation_batches}
        liveTurn={workspace.liveTurn}
        liveStream={workspace.liveStream}
        activeModelSet={activeModelSet}
        profiles={providerProfiles}
        providerStatus={
          workspace.connection === "ready" ? selectionStatus : "catalog-loading"
        }
        privateMode={secureInferenceTargetSelected(
          activeModelSet,
          providerProfiles,
          catalogs,
        )}
        isSending={isSending}
        navigationBusy={isNavigating}
      />
      {photoTool && photoTool.id === pending?.id && (
        <LocalFileToolsDialog
          tool={photoTool.tool}
          initialFile={photoTool.file}
          onClose={() => setPhotoTool(undefined)}
          onUseText={text => usePhotoText(photoTool.id, text)}
          onSavePNG={png => postQuickPanelMessage({ action: "save-photo-result", png })}
        />
      )}
      <WorkspaceOverlays workspace={workspace} />
      <Dialog
        open={modelsOpen}
        onClose={() => setModelsOpen(false)}
        className="fixed inset-0 z-50 flex items-center justify-center p-3"
      >
        <DialogOverlay />
        <DialogContent className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-xl overflow-y-auto rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <DialogTitle>{copy.activeModelSet}</DialogTitle>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setModelsOpen(false)}
            >
              {copy.close}
            </Button>
          </div>
          <ModelSelector
            profiles={providerProfiles}
            activeProviderId={workspace.activeSelection.providerId}
            activeModelId={workspace.activeSelection.modelId}
            activeModelSet={activeModelSet}
            catalog={catalog}
            catalogs={catalogs}
            copy={copy}
            disabled={busy || !connectionReady}
            onProviderChange={workspace.handleProviderChange}
            onModelChange={(modelId) =>
              void workspace.handleModelChange(modelId)
            }
            onTargetModelChange={workspace.handleTargetModelChange}
            onAddModel={(profile, modelId) =>
              void workspace.handleAddModel(profile, modelId)
            }
            onRemoveModel={(target) => void workspace.handleRemoveModel(target)}
            onApplyModelSet={(targets) =>
              void workspace.handleApplyModelSet(targets)
            }
            onOpenLocalModels={() => {
              setModelsOpen(false);
              workspace.setSettingsEntry("local-models");
            }}
          />
          {providerProfiles.every((profile) => !profile.configured) && (
            <Button
              type="button"
              variant="link"
              className="mt-2"
              onClick={openProviderSettings}
            >
              {copy.openProviderSettings}
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
