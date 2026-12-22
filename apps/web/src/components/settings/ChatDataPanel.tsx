import { ArchiveRetention } from "./ArchiveRetention";
import { useState, useEffect, useRef } from "react";
import { request } from "@/api/client";
import { settingsStyles } from "@/styles/settings";
import { primitivesStyles } from "@/styles/primitives";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { type ConversationExportFormat, type ExportOptions } from "@/lib/conversation-export";
import { formatDate } from "@/lib/format-date";
import { englishConversationCopy, type ApplicationCopy } from "@/messages";
import { type Conversation } from "@cove/api-contract";
import { Download, Trash2 } from "lucide-react";

export function ChatDataPanel({
  conversations = [],
  generationCount = 0,
  retention,
  onDelete,
  deleteDisabled = false,
  onClear,
  onExport,
  isClearing = false,
  copy = englishConversationCopy,
}: {
  conversations?: Conversation[];
  generationCount?: number;
  retention?: { keep?: string };
  onDelete?: (id: string) => void;
  deleteDisabled?: boolean;
  onClear: () => void;
  onExport?: (format: ConversationExportFormat, options: ExportOptions) => Promise<void> | void;
  isClearing?: boolean;
  copy?: ApplicationCopy;
}) {
  const filePicker = typeof Reflect.get(globalThis, "showSaveFilePicker") === "function";
  const [direct, setDirect] = useState(filePicker);
  const [exportStatus, report] = useState("");
  const [exporting, setExporting] = useState(false);
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  async function download(format: ConversationExportFormat) {
    if (!onExport || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setExporting(true);
    report("Preparing export…");
    try {
      await onExport(format, {
        direct, signal: controller.signal,
        progress: (n, total) => report(n + " of " + total + " chats"),
      });
      report(direct ? "File saved." : "Download started.");
    } catch (error) {
      report(controller.signal.aborted || (error instanceof Error && error.name === "AbortError")
        ? "Export canceled." : copy.downloadFailed);
    } finally {
      active.current = undefined;
      setExporting(false);
    }
  }
  const [keyStatus, setKeyStatus] = useState("");
  async function clearKeys() {
    setKeyStatus("Clearing…");
    try {
      await request("/api/privacy/clear-keys", { method: "POST" });
      setKeyStatus("Cached keys cleared. Saved keys remain in Keychain.");
    } catch {
      setKeyStatus("Could not clear cached keys. Try again.");
    }
  }
  return (
    <section className="chat-data" aria-label={copy.chatData}>
      <div className={settingsStyles.chatData_heading}>
        <div>
          <h2>{copy.chatData}</h2>
        </div>
      </div>
      <p className={settingsStyles.settingsSection_lede}>
        {copy.settingsChatDataLede}
      </p>
      <p className="mb-4 text-sm text-muted-foreground">Clearing chat data also removes your local document library and its search indexes. Downloaded model weights are kept.</p>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Button type="button" variant="outline" size="sm" disabled={keyStatus === "Clearing…"} onClick={clearKeys}>
          Clear cached keys
        </Button>
        <span role="status">{keyStatus || "Keys expire after 10 minutes of inactivity."}</span>
      </div>
      {retention && <ArchiveRetention keep={retention.keep} disabled={isClearing || deleteDisabled} />}
      <div className={settingsStyles.dataStats}>
        <div className={settingsStyles.dataStats_cell}>
          <div className={settingsStyles.dataStats_k}>
            {copy.localConversationsStat}
          </div>
          <div className={settingsStyles.dataStats_v}>
            {conversations.length}
          </div>
          <div className={settingsStyles.dataStats_s}>
            {copy.includingComparisons}
          </div>
        </div>
        <div className={settingsStyles.dataStats_cell}>
          <div className={settingsStyles.dataStats_k}>
            {copy.generationRecords}
          </div>
          <div className={settingsStyles.dataStats_v}>{generationCount}</div>
          <div className={settingsStyles.dataStats_s}>
            {copy.eachWithSnapshot}
          </div>
        </div>
      </div>
      <div
        data-setting="export" tabIndex={-1} role="group" aria-label={copy.exportConversationHistory}
        className={cn(
          settingsStyles.workspaceSettings_row,
          settingsStyles.chatData_export,
        )}
      >
        <div className={settingsStyles.workspaceSettings_rowKey}>
          <span>{copy.exportConversationHistory}</span>
          <small>{copy.conversations}</small>
        </div>
        <p className={settingsStyles.workspaceSettings_rowDetail}>
          {copy.workspaceExportHint}
        </p>
        <div className={settingsStyles.workspaceSettings_rowControl}>
          <Button
            variant="outline"
            className={primitivesStyles.btn}
            disabled={!onExport || exporting || isClearing}
            onClick={() => void download("json")}
            type="button"
          >
            <Download aria-hidden="true" size={13} strokeWidth={1.8} />
            {copy.exportAsJson}
          </Button>
          <Button
            variant="outline"
            className={primitivesStyles.btn}
            disabled={!onExport || exporting || isClearing}
            onClick={() => void download("markdown")}
            type="button"
          >
            <Download aria-hidden="true" size={13} strokeWidth={1.8} />
            {copy.exportAsMarkdown}
          </Button>
        </div>
      </div>
      <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
        {filePicker && <label className="inline-flex items-center gap-2">
          <Checkbox aria-label="Write directly to file" checked={direct} disabled={exporting}
            onCheckedChange={checked => setDirect(checked === true)} />
          Write directly to file
        </label>}
        <span role="status">{exportStatus}</span>
        {exporting && <Button type="button" size="sm" variant="outline" onClick={() => active.current?.abort()}>Cancel export</Button>}
      </div>
      <div className={settingsStyles.chatData_conversations}>
        <h3>{copy.conversations}</h3>
        {conversations.length === 0 ? (
          <p className={settingsStyles.chatData_empty}>
            {copy.noConversations}
          </p>
        ) : (
          <ul>
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <span className={settingsStyles.chatData_conversationCopy}>
                  <strong title={conversation.title}>
                    {conversation.title}
                  </strong>
                  <time dateTime={conversation.updated_at}>
                    {formatDate(conversation.updated_at)}
                  </time>
                </span>
                {onDelete ? (
                  <Button
                    variant="ghost"
                    aria-label={`${copy.deleteConversation}: ${conversation.title}`}
                    disabled={isClearing || deleteDisabled}
                    onClick={() => onDelete(conversation.id)}
                    type="button"
                  >
                    <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
                    <span>{copy.deleteConversation}</span>
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div data-setting="clear" tabIndex={-1} role="group" aria-label={copy.clearChatData} className={settingsStyles.danger}>
        <div>
          <div className={settingsStyles.danger_t}>{copy.clearChatData}</div>
          <div className={settingsStyles.danger_d}>
            {copy.clearChatDataScope}
          </div>
        </div>
        <Button
          variant="outline"
          className={cn(primitivesStyles.btn, "chat-data__clear btn--danger")}
          disabled={isClearing || exporting}
          onClick={onClear}
          type="button"
        >
          <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
          <span>{isClearing ? copy.clearingChatData : copy.clearChatData}</span>
        </Button>
      </div>
    </section>
  );
}
