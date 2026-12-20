import { ProviderSettings } from "@/components/providers/ProviderSettings";
import { NetworkSettingsPanel } from "@/components/settings/NetworkSettingsPanel";
import { ChatDataPanel } from "@/components/settings/ChatDataPanel";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { WorkspaceSettingsPanel } from "@/components/settings/WorkspaceSettingsPanel";
import { lazyPanel } from "@/components/ui/lazy-panel";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";

const LocalModelsPanel = lazyPanel(
  "local models",
  async () => (await import("@/components/settings/LocalModelsPanel")).LocalModelsPanel,
);
const WebSearchSettingsPanel = lazyPanel(
  "web search settings",
  async () => (await import("@/components/settings/WebSearchSettingsPanel")).WebSearchSettingsPanel,
);

export type WorkspaceSettingsProps = {
  workspace: Pick<
    ChatWorkspace,
    | "webSearch"
    | "handleApplyModelSet"
    | "attachmentDraft"
    | "providerProfiles"
    | "activeSelection"
    | "copy"
    | "conversationView"
    | "setupPreset"
    | "handleFinishProviderSetup"
    | "localCapabilityEntry"
    | "setSettingsEntry"
    | "settings"
    | "handleSaveSettings"
    | "handleSaveProvider"
    | "handleTestProvider"
    | "handleDeleteProvider"
    | "handleDeleteProviderKey"
    | "conversations"
    | "handleDeleteConversation"
    | "isSending"
    | "handleClearChatData"
    | "handleExportChatData"
    | "isClearingChatData"
    | "settingsEntry"
  >;
};

export function WorkspaceSettings({ workspace }: WorkspaceSettingsProps) {
  const {
    providerProfiles,
    activeSelection,
    copy,
    conversationView,
    settingsEntry,
    setSettingsEntry,
    settings,
    handleSaveSettings,
    handleSaveProvider,
    handleTestProvider,
    handleDeleteProvider,
    handleDeleteProviderKey,
    conversations,
    handleDeleteConversation,
    isSending,
    handleClearChatData,
    handleExportChatData,
    isClearingChatData,
  } = workspace;
  return (
    <SettingsDialog
      open
      initialSection={settingsEntry}
      onSectionChange={setSettingsEntry}
      onClose={() => setSettingsEntry(undefined)}
      copy={copy}
    >
      <div
        aria-labelledby="settings-tab-general"
        className="settings-dialog__section settings-section"
        data-settings-section="general"
        id="settings-general"
        role="tabpanel"
      >
        <WorkspaceSettingsPanel
          settings={settings}
          onSave={handleSaveSettings}
          copy={copy}
        />
      </div>
      <div
        aria-labelledby="settings-tab-provider"
        className="settings-dialog__section settings-section"
        data-settings-section="provider"
        id="settings-provider"
        role="tabpanel"
      >
        <ProviderSettings
          id="provider-settings"
          copy={copy}
          profiles={providerProfiles}
          initialPreset={workspace.setupPreset}
          initialProviderId={activeSelection.providerId}
          onSave={handleSaveProvider}
          onFinishSetup={workspace.handleFinishProviderSetup}
          onTest={handleTestProvider}
          onDelete={handleDeleteProvider}
          onDeleteKey={handleDeleteProviderKey}
          onOpenLocalModels={() => setSettingsEntry("local-models")}
        />
      </div>
      <div
        aria-labelledby="settings-tab-local-models"
        className="settings-dialog__section settings-section"
        data-settings-section="local-models"
        id="settings-local-models"
        role="tabpanel"
      >
        <LocalModelsPanel
          entry={workspace.localCapabilityEntry}
          manage
          onUseChat={async modelId => {
            if (isSending) return false;
            const changed = await workspace.handleApplyModelSet([{ providerId: "cove-local", modelId }]);
            if (changed) setSettingsEntry(undefined);
            return changed;
          }}
          onUseSources={conversationView ? sources => {
            const added = workspace.attachmentDraft.addRetrievedSources(sources);
            if (added) setSettingsEntry(undefined);
            return added;
          } : undefined}
        />
      </div>
      <div
        aria-labelledby="settings-tab-network"
        className="settings-dialog__section settings-section"
        data-settings-section="network"
        id="settings-network"
        role="tabpanel"
      >
        <NetworkSettingsPanel />
      </div>
      <div
        aria-labelledby="settings-tab-web-search"
        className="settings-dialog__section settings-section"
        data-settings-section="web-search"
        id="settings-web-search"
        role="tabpanel"
      >
        <WebSearchSettingsPanel onSaved={workspace.webSearch.configured} />
      </div>
      <div
        aria-labelledby="settings-tab-chat-data"
        className="settings-dialog__section settings-section"
        data-settings-section="chat-data"
        id="settings-chat-data"
        role="tabpanel"
      >
        <ChatDataPanel
          retention={{ keep: conversationView?.id }}
          conversations={conversations}
          generationCount={
            conversationView?.history_batch_count ?? conversationView?.generation_batches?.length ?? 0
          }
          onDelete={(id) => void handleDeleteConversation(id)}
          deleteDisabled={isSending}
          onClear={() => void handleClearChatData()}
          onExport={(format) => void handleExportChatData(format)}
          isClearing={isClearingChatData}
          copy={copy}
        />
      </div>
    </SettingsDialog>
  );
}
