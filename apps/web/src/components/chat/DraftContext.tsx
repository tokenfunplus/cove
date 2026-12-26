import {
  hasComposerCard,
  prepareComposerCard,
} from "@/lib/chat/interactive-context";
import { ProjectContextUsage } from "./ProjectContextUsage";
import { useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePreviewGenerationContext } from "@/api/hooks/useGenerations";
import { LocalServiceError } from "@/api";
import type { AttachmentDraft, DraftAttachment } from "@/hooks/chat/use-attachment-draft";
import { Tooltip } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { englishConversationCopy as copy } from "@/messages";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { Layers, ListFilter } from "lucide-react";

const SmartContext = lazyPanel(
  "context estimate",
  async () => (await import("../studio/SmartContext")).SmartContext,
);

// Only count real attachments. A memory pasted into the draft is ordinary text.
export function draftInputs(items: DraftAttachment[], project: boolean, history: boolean) {
  const kinds = new Map<string, number>();
  for (const { snapshot } of items) {
    const kind = snapshot?.memory ? "memory" : snapshot?.app_context ? "app reference"
      : snapshot?.retrieval ? "excerpt source" : snapshot?.web ? "webpage"
        : snapshot?.media_type === "image/png" ? "image" : snapshot ? "file" : "attachment";
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  const labels = [...kinds].map(([kind, n]) =>
    n + " " + (n === 1 ? kind : kind === "memory" ? "memories" : kind + "s"));
  if (project) labels.push("Project");
  if (history) labels.push("History");
  return labels.join(" · ");
}

export function DraftContext({
  interactive,
  visualReplies,
  conversationId,
  body,
  attachments,
  disabled,
  compact = false,
  destinations = [],
  hasLocal,
  searchNotice,
  showTrigger = true,
  reviewSlot,
  project = false,
  hasHistory = false,
  renderTools,
}: {
  interactive?: boolean;
  visualReplies?: boolean;
  conversationId: string;
  body: string;
  attachments: AttachmentDraft;
  disabled: boolean;
  compact?: boolean;
  destinations?: string[];
  hasLocal?: boolean;
  searchNotice?: string;
  showTrigger?: boolean;
  reviewSlot?: HTMLElement | null;
  project?: boolean;
  hasHistory?: boolean;
  renderTools?: (open: () => void, disabled: boolean) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [cardError, setCardError] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  const preview = usePreviewGenerationContext();
  const triggerDisabled =
    disabled ||
    attachments.invalid ||
    preparing ||
    Boolean(interactive && hasComposerCard(conversationId) && !body.trim());
  async function review() {
    setOpen(true);
    setCardError(undefined);
    setPreparing(true);
    preview.reset();
    let releaseCardReference: (() => void) | undefined;
    try {
      const preparedReference = interactive
        ? await prepareComposerCard(conversationId)
        : undefined;
      const { release, ...reference } = preparedReference ?? {};
      releaseCardReference = release;
      const interaction = preparedReference
        ? (reference as import("@cove/api-contract").CardSubmission)
        : undefined;
      preview.mutate({
        ...(interaction ? { interaction } : {}),
        ...(interactive ? { interactive: true } : {}),
        ...(interactive && visualReplies ? { visualReplies: true } : {}),
        conversationId,
        body,
        attachments: attachments.attachments.flatMap((item) =>
          item.input ? [item.input] : [],
        ),
        webSourceTokens: attachments.attachments.flatMap((item) =>
          item.webSourceToken ? [item.webSourceToken] : [],
        ),
      });
    } catch (error) {
      setCardError(
        error instanceof Error
          ? error.message
          : "Could not prepare the current card.",
      );
    } finally {
      releaseCardReference?.();
      setPreparing(false);
    }
  }
  const messages = Array.isArray(preview.data)
    ? preview.data
    : (preview.data?.messages ?? []);
  const projectPreview =
    preview.data && !Array.isArray(preview.data) ? preview.data : undefined;
  const inputs = draftInputs(attachments.attachments, project, hasHistory);
  const characters = useMemo(() => {
    if (!open) return 0;
    let count = 0;
    for (const item of messages) {
      for (const _ of item.content) count++;
    }
    return count;
  }, [open, messages]);
  return (
    <>
      {/* Keep local dialogs mounted when the context action moves into Tools. */}
      {renderTools?.(review, triggerDisabled)}
      {showTrigger && reviewSlot && createPortal(
        <Tooltip content={<>{copy.reviewContext} · {copy.localHistory}
          {inputs && <span className="block">{inputs}</span>}</>} suppressRestoredFocus>
          <Button type="button" size="xs" variant="ghost" disabled={triggerDisabled}
            aria-label={copy.reviewContext} aria-description={inputs || copy.localHistory}
            className="max-w-full gap-1.5 px-1 text-xs font-medium text-primary"
            onClick={review}>
            <Layers aria-hidden="true" className="size-3.5" />
            <span className="truncate">{inputs || copy.reviewContext}</span>
          </Button>
        </Tooltip>,
        reviewSlot,
      )}
      {showTrigger && reviewSlot === undefined && (
        <Tooltip content={copy.reviewContext} suppressRestoredFocus>
          <Button
            type="button"
            variant="ghost"
            size={compact ? "icon-sm" : "sm"}
            className={compact ? "rounded-lg text-muted-foreground" : "text-xs max-sm:size-8 max-sm:p-0"}
            disabled={triggerDisabled}
            onClick={review}
          >
            <ListFilter aria-hidden="true" size={16} />
            <span className={compact ? "sr-only" : "max-sm:sr-only"}>
              {copy.reviewContext}
            </span>
          </Button>
        </Tooltip>
      )}
      {open && (
        <Dialog
          open
          onClose={() => setOpen(false)}
          label={copy.reviewContext}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
        >
          <DialogOverlay />
          <DialogContent className="flex max-h-[85dvh] w-full max-w-3xl flex-col gap-3 overflow-y-auto rounded-2xl p-4 [overflow-wrap:anywhere] sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">{copy.reviewContext}</h2>
              <Button variant="outline" onClick={() => setOpen(false)}>
                {copy.close}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              {copy.draftContextNotice}
            </p>
            {searchNotice && <p className="text-xs text-muted-foreground">{searchNotice}</p>}
            {hasLocal && (
              <p className="text-sm text-muted-foreground">
                Local chat supports 4,096 tokens, including up to 1,024 output
                tokens. Character counts are not token counts; long history or
                source pages may exceed this model limit.
              </p>
            )}
            {destinations.length > 0 && (
              <div className="rounded-lg bg-muted p-3 text-xs">
                <p className="font-medium">Selected destinations</p>
                <ul className="mt-1 space-y-1">
                  {destinations.map((detail, index) => <li key={index}>{detail}</li>)}
                </ul>
                <p className="mt-2 text-muted-foreground">
                  Each model receives your question, selected history and any included project context.
                  {attachments.attachments.length > 0 && " Attached text and images are shared with these models. Original documents stay on this Mac."}
                </p>
              </div>
            )}
            {projectPreview && (
              <ProjectContextUsage
                project={projectPreview.project_context}
                usage={projectPreview.usage}
                preview
              />
            )}
            {cardError && <p role="alert">{cardError}</p>}
            {preparing && <p role="status">Preparing current card…</p>}
            {preview.isPending && <p role="status">{copy.loading}</p>}
            {preview.isError && (
              <p role="alert">
                {preview.error instanceof LocalServiceError
                  ? preview.error.envelope.error.message
                  : copy.contextLoadFailed}
              </p>
            )}
            {preview.isSuccess && (
              <>
                <SmartContext
                  messages={messages}
                  body={body}
                  id={conversationId}
                  selection={projectPreview?.expected_project.project_id ? undefined : projectPreview?.selected_generation_ids}
                  close={() => setOpen(false)}
                />
                <p className="text-sm">
                  {characters.toLocaleString()} / 240,000 {copy.characters} ·{" "}
                  {copy.contextBudgetNotice}
                </p>
                <div
                  className="min-h-40 space-y-4 overflow-auto"
                  tabIndex={0}
                  aria-label={copy.reviewContext}
                >
                  {messages.map((item, index) => (
                    <div key={index}>
                      <p className="mb-1 text-sm font-semibold capitalize">
                        {item.role}
                      </p>
                      <pre className="whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-mono text-xs [overflow-wrap:anywhere]">
                        {item.content}
                      </pre>
                    </div>
                  ))}
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
