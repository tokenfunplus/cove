import { ConversationRenameDialog } from "@/components/conversations/ConversationRenameDialog";
import { lazyPanel } from "@/components/ui/lazy-panel";
import type { WorkspaceSettingsProps } from "./WorkspaceSettings";
import { ConfirmationDialog } from "@/components/ui/ConfirmationDialog";

import { type ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";

const VerificationDialog = lazyPanel(
  "verification",
  async () => (await import("@/components/verification/VerificationPanels")).VerificationDialog,
  ({ onClose }) => onClose(),
);
const ConversationDownloadDialog = lazyPanel(
  "download options",
  async () => (await import("@/components/conversations/ConversationDownloadDialog")).ConversationDownloadDialog,
  ({ onClose }) => onClose(),
);
const WorkspaceSettings = lazyPanel(
  "settings",
  async () => (await import("./WorkspaceSettings")).WorkspaceSettings,
  ({ workspace }) => workspace.setSettingsEntry(undefined),
);
const PrivacyStatusPanel = lazyPanel(
  "privacy status",
  async () => (await import("@/components/verification/PrivacyStatusPanel")).PrivacyStatusPanel,
  props => props.onClose(),
);

type Props = {
  workspace: WorkspaceSettingsProps["workspace"] & Pick<
    ChatWorkspace,
    | "workspaceVerification"
    | "handleVerifyWorkspaceAgain"
    | "setWorkspaceVerification"
    | "privacyStatusOpen"
    | "history"
    | "privacySummary"
    | "setPrivacyStatusOpen"
    | "handleVerifyAgain"
    | "confirmation"
    | "isNavigating"
    | "setConfirmation"
    | "confirmRequestedAction"
    | "renameTarget"
    | "isSavingTitle"
    | "setRenameTarget"
    | "saveConversationTitle"
    | "downloadTarget"
    | "setDownloadTarget"
  >;
};

export function WorkspaceOverlays({ workspace }: Props) {
  const {
    workspaceVerification,
    providerProfiles,
    activeSelection,
    copy,
    handleVerifyWorkspaceAgain,
    setWorkspaceVerification,
    privacyStatusOpen,
    privacySummary,
    setPrivacyStatusOpen,
    handleVerifyAgain,
    settingsEntry,
    confirmation,
    isNavigating,
    setConfirmation,
    confirmRequestedAction,
    renameTarget,
    isSavingTitle,
    setRenameTarget,
    saveConversationTitle,
    downloadTarget,
    setDownloadTarget,
  } = workspace;
  return (
    <>
      {workspaceVerification ? (
        <VerificationDialog
          kind={workspaceVerification.kind}
          evidence={workspaceVerification.evidence}
          providerName={
            providerProfiles.find(
              (profile) => profile.id === activeSelection.providerId,
            )?.name
          }
          modelId={activeSelection.modelId}
          copy={copy}
          onVerifyAgain={handleVerifyWorkspaceAgain}
          onClose={() => setWorkspaceVerification(undefined)}
        />
      ) : null}
      {privacyStatusOpen && (
        <PrivacyStatusPanel
          open
          summary={privacySummary}
          retryHistory={workspace.history?.failed ? workspace.history.retry : undefined}
          copy={copy}
          onClose={() => setPrivacyStatusOpen(false)}
          onVerifyAgain={(targetID, kind) => handleVerifyAgain(targetID, kind)}
        />
      )}
      {settingsEntry && <WorkspaceSettings workspace={workspace} />}
      <ConfirmationDialog
        open={Boolean(confirmation)}
        busy={isNavigating}
        title={
          confirmation?.discardDraft ? copy.discardDraftTitle : confirmation?.kind === "navigate" ? copy.changeChatView : confirmation?.kind === "new" ? copy.newChat : confirmation?.kind === "delete"
            ? copy.deleteConversation
            : confirmation?.kind === "clear"
              ? copy.clearChatData
              : copy.switchConversation
        }
        description={
          confirmation?.discardDraft
            ? confirmation.stopGeneration ? copy.confirmDiscardDraftAndStop : copy.confirmDiscardDraft
            : confirmation?.kind === "navigate" ? copy.confirmStopAndNavigate : confirmation?.kind === "new" ? copy.confirmStopAndCreate : confirmation?.kind === "delete"
            ? copy.confirmDeleteConversation
            : confirmation?.kind === "clear"
              ? copy.confirmClearChatData
              : copy.confirmSwitchConversation
        }
        confirmLabel={
          confirmation?.discardDraft ? copy.discardAndContinue : confirmation?.kind === "navigate" ? copy.changeChatView : confirmation?.kind === "new" ? copy.newChat : confirmation?.kind === "delete"
            ? copy.deleteConversation
            : confirmation?.kind === "clear"
              ? copy.clearChatData
              : copy.switchConversation
        }
        cancelLabel={confirmation?.discardDraft ? copy.stay : undefined}
        destructive={Boolean(confirmation?.discardDraft) || confirmation?.kind === "delete" || confirmation?.kind === "clear"}
        onCancel={() => setConfirmation(undefined)}
        onConfirm={() => void confirmRequestedAction()}
        copy={copy}
      />
      <ConversationRenameDialog
        conversation={renameTarget}
        copy={copy}
        isSaving={isSavingTitle}
        onClose={() => setRenameTarget(undefined)}
        onSave={(title) => {
          if (renameTarget) {
            void saveConversationTitle(renameTarget.id, title);
          }
        }}
      />
      {downloadTarget && (
        <ConversationDownloadDialog
          conversation={downloadTarget}
          copy={copy}
          onClose={() => setDownloadTarget(undefined)}
        />
      )}
    </>
  );
}
