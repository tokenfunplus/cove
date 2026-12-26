import { FileInput } from "@/components/ui/file-input";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { AppWindow, Link, Paperclip, Plus, X } from "lucide-react";
import type { AttachmentDraft as AttachmentDraftState } from "@/hooks/chat/use-attachment-draft";
import type { AttachmentSnapshot } from "@cove/api-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { DocumentPreview } from "@/components/chat/SourceDocuments";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { cn } from "@/lib/utils";
import { englishConversationCopy as copy } from "@/messages";

export type AttachmentAction = { open: () => void; disabled: boolean; button: ReactNode };

const ScreenshotAnalysisDialog = lazyPanel(
  "screenshot analysis",
  async () => (await import("./ScreenshotAnalysisDialog")).ScreenshotAnalysisDialog,
  props => props.onClose(),
);

export function AttachmentDraft({
  localOnly = false,
  fileInputRef,
  state,
  children,
  disabled,
  compact = false,
  quickPanel = false,
  draft = "",
}: {
  localOnly?: boolean;
  fileInputRef?: RefObject<HTMLInputElement | null>;
  state: AttachmentDraftState;
  children: (attach: AttachmentAction, webpage: AttachmentAction) => ReactNode;
  disabled: boolean;
  compact?: boolean;
  quickPanel?: boolean;
  draft?: string;
}) {
  const localInput = useRef<HTMLInputElement>(null);
  const input = fileInputRef ?? localInput;
  const [selected, setSelected] = useState<AttachmentSnapshot>();
  const [analysisKey, setAnalysisKey] = useState<string>();
  const [webOpen, setWebOpen] = useState(false);
  const [webUrl, setWebUrl] = useState("");
  const webpageDisabled =
    localOnly || state.localOnly || disabled || state.attachments.length >= 4;

  function openWebpage() {
    setWebUrl(draft.match(/https?:\/\/[^\s<>"\u3000-\u303f]+/i)?.[0] ?? "");
    setWebOpen(true);
  }

  function readWebpage() {
    if (localOnly || state.localOnly || disabled || !webUrl.trim()) return;
    void state.addWebSource(webUrl.trim());
    setWebOpen(false);
  }
  const attachDisabled = disabled || state.attachments.length >= 4;
  const openFiles = () => input.current?.click();
  const attachButton = (
    <Tooltip
      suppressRestoredFocus
      content={
        <>
          <span className="block font-medium">{copy.attachFiles}</span>
          {!quickPanel && <span className="block text-xs">⌘⇧U or Ctrl+Shift+U</span>}
          <span className="mt-0.5 block text-[11px] text-muted-foreground">
            {copy.attachmentLimits}
          </span>
        </>
      }
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={cn("rounded-lg", !quickPanel && "text-muted-foreground")}
        disabled={attachDisabled}
        onClick={openFiles}
      >
        {quickPanel || compact ? <Paperclip aria-hidden="true" className="size-4" /> : <Plus aria-hidden="true" className="size-[19px]" />}
        <span className="sr-only">{copy.attachFiles}</span>
      </Button>
    </Tooltip>
  );
  const webpageButton = !quickPanel && (
    <Tooltip
      suppressRestoredFocus
      content={
        <>
          <span className="block font-medium">{copy.readWebpage}</span>
          <span className="mt-0.5 block text-[11px] text-muted-foreground">
            Attach a saved copy of a public webpage.
          </span>
        </>
      }
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="rounded-lg text-muted-foreground"
        disabled={webpageDisabled}
        onClick={openWebpage}
      >
        <Link aria-hidden="true" className="size-4" />
        <span className="sr-only">{copy.readWebpage}</span>
      </Button>
    </Tooltip>
  );
  const appContexts = state.attachments.filter(
    (item) => item.snapshot?.app_context,
  );
  const ordinarySources = state.attachments.filter(
    (item) => !item.snapshot?.app_context,
  );
  const screenshot = ordinarySources.find(item => item.key === analysisKey)?.input?.data;
  const hasDocuments = ordinarySources.some(item =>
    item.snapshot ? item.snapshot.media_type !== "image/png" : !item.name.toLowerCase().endsWith(".png"),
  );
  const details = (
    <>
      {state.selectionError && (
        <p
          role="alert"
          className={cn(
            "mb-2 text-xs text-destructive",
            compact && "order-first basis-full px-1 pt-1",
          )}
        >
          {state.selectionError}
        </p>
      )}
      {appContexts.length > 0 && (
        <div
          className={cn(
            "mb-2 flex min-w-0 flex-wrap gap-2",
            compact && "order-first basis-full",
          )}
          aria-label="App context attachments"
        >
          {appContexts.map((item) => {
            const reference = item.snapshot!.app_context!;
            const count = reference.result.items?.length ?? 0;
            const summary = item.selection ? item.selection.text :
              count > 0
                ? `${count} selected ${count === 1 ? "record" : "records"}`
                : reference.result.text?.trim()
                  ? "Selected text"
                  : "App info";
            return (
              <div
                key={item.key}
                className="chat-attachment flex max-w-full items-center gap-1 rounded-xl border border-border/70 bg-card py-1 pl-1 pr-1.5 text-sm"
              >
                <Tooltip
                  suppressRestoredFocus
                  content="Preview the App context that will be shared when you send."
                >
                  <Button variant="plain" size="none"
                    type="button"
                    aria-label={`Preview ${reference.name} context`}
                    onClick={() => setSelected(item.snapshot)}
                    className="flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/8 text-primary">
                      <AppWindow className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block max-w-[14rem] truncate text-[13px] font-medium leading-5">
                        {reference.name}
                      </span>
                      <span className="block max-w-[min(24rem,52vw)] truncate text-[11px] leading-4 text-muted-foreground">
                        {summary}
                      </span>
                    </span>
                  </Button>
                </Tooltip>
                <Tooltip content="Remove App context">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={disabled}
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                    aria-label={`${copy.removeAttachment}: ${reference.name}`}
                    onClick={() => state.removeAttachment(item.key)}
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </Button>
                </Tooltip>
              </div>
            );
          })}
        </div>
      )}
      {ordinarySources.map((item) => (
        <div
          className={cn(
            "chat-attachment mb-2 flex items-start gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm",
            compact && "order-first basis-full",
          )}
          key={item.key}
        >
          {item.input && item.name.toLowerCase().endsWith(".png") && (
            <img
              src={`data:image/png;base64,${item.input.data}`}
              alt={item.name}
              className="size-12 shrink-0 rounded border border-border object-contain"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="break-words">{item.name}</p>
            {item.textIssue && <p role="status" className="text-xs text-muted-foreground">{item.textIssue}</p>}
            {item.sourceUrl && (
              <p className="break-all text-xs text-muted-foreground">
                {item.sourceUrl}
              </p>
            )}
            {item.error ? (
              <p role="alert" className="text-destructive">
                {item.error}
              </p>
            ) : item.snapshot ? (
              <Button
                type="button"
                variant="link"
                className="h-auto p-0 text-xs"
                onClick={() => setSelected(item.snapshot)}
              >
                {item.snapshot.media_type === "image/png"
                  ? "Preview image"
                  : `${copy.previewSource} · ${item.snapshot.characters.toLocaleString()} ${copy.characters}`}
              </Button>
            ) : (
              <p role="status" className="text-xs text-muted-foreground">
                {item.sourceUrl ? copy.readingWebpage : copy.parsingFile}
              </p>
            )}
            {quickPanel && item.input && item.snapshot?.media_type === "image/png" && (
              <Button
                type="button"
                variant="link"
                className="ml-2 h-auto p-0 text-xs"
                onClick={() => setAnalysisKey(item.key)}
              >
                Analyze screenshot
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={`${copy.removeAttachment}: ${item.name}`}
            title={item.error ? "Remove failed attachment" : copy.removeAttachment}
            onClick={() => state.removeAttachment(item.key)}
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>
      ))}
      {ordinarySources.some(item => item.error) && (
        <Button type="button" variant="outline" size="xs" disabled={disabled}
          onClick={() => ordinarySources.forEach(item => { if (item.error) state.removeAttachment(item.key); })}>
          Remove failed attachments
        </Button>
      )}
      {state.hasImage && (
        <p className={cn("mb-2 text-xs text-muted-foreground", compact && "order-first basis-full px-1")}>
          Images are shared with the selected models when you send.
        </p>
      )}
      {(hasDocuments || state.totalCharacters > 120000) && (
        <p
          className={cn(
            `mb-2 text-xs ${state.totalCharacters > 120000 ? "text-destructive" : "text-muted-foreground"}`,
            compact && "order-first basis-full px-1 text-[10px]",
          )}
          role={state.totalCharacters > 120000 ? "alert" : undefined}
        >
          {state.totalCharacters.toLocaleString()} / 120,000 {copy.characters}.{" "}
          {copy.attachmentDisclosure}
        </p>
      )}
    </>
  );
  return (
    <>
      {quickPanel && (state.selectionError || state.attachments.length > 0) ? (
        <div
          className="order-first max-h-[25dvh] basis-full overflow-auto overscroll-contain"
          role="group"
          aria-label="Draft attachments"
        >
          {details}
        </div>
      ) : (
        details
      )}
      <FileInput
        ref={input}
        aria-label={copy.attachFiles}
        multiple
        disabled={disabled || state.attachments.length >= 4}
        onChange={(event) => {
          void state.addAttachments(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
      {children(
        { open: openFiles, disabled: attachDisabled, button: attachButton },
        { open: openWebpage, disabled: webpageDisabled, button: webpageButton },
      )}
      {quickPanel && screenshot && (
        <ScreenshotAnalysisDialog key={analysisKey} imagePNG={screenshot} onClose={() => setAnalysisKey(undefined)} />
      )}
      {selected && (
        <DocumentPreview
          document={selected}
          imageData={selected.media_type === "image/png" ? state.attachments.find(item => item.snapshot?.id === selected.id)?.input?.data : undefined}
          onClose={() => setSelected(undefined)}
        />
      )}
      {webOpen && (
        <Dialog
          open
          onClose={() => setWebOpen(false)}
          label={copy.readWebpage}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
        >
          <DialogOverlay />
          <DialogContent
            className={cn(
              "flex w-full max-w-lg flex-col gap-4 rounded-2xl p-4 sm:p-6",
              quickPanel && "max-h-[calc(100dvh-24px)] overflow-y-auto",
            )}
          >
            <h2 className="font-semibold">{copy.readWebpage}</h2>
            <p className="text-sm text-muted-foreground">
              {copy.webpageNotice}
            </p>
            <label className="space-y-2 text-sm">
              <span>{copy.webpageUrl}</span>
              <Input
                type="url"
                value={webUrl}
                onChange={(event) => setWebUrl(event.target.value)}
                placeholder="https://example.com/article"
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.stopPropagation();
                    readWebpage();
                  }
                }}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setWebOpen(false)}
              >
                {copy.close}
              </Button>
              <Button
                type="button"
                disabled={disabled || !webUrl.trim()}
                onClick={readWebpage}
              >
                {copy.readWebpage}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
