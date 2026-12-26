import { isReplyReference, replyFilename } from "@/hooks/chat/use-attachment-draft";
import { FileText, Globe, Image, Layers, LayoutGrid } from "lucide-react";
import { messagesStyles } from "@/styles/messages";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useSavedAppReference } from "@/hooks/chat/use-saved-app-reference";
import type { AppReference, AttachmentSnapshot, GenerationBatch, Message } from "@cove/api-contract";
import { hasSection } from "@/lib/chat/source-sections";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { Button } from "@/components/ui/button";
import { englishConversationCopy as copy } from "@/messages";

export const DocumentPreview = lazyPanel(
  "source preview", async () => (await import("./SourceDialogs")).DocumentPreview,
  props => props.onClose(),
);
const ContextSnapshotDialog = lazyPanel(
  "context snapshot", async () => (await import("./SourceDialogs")).ContextSnapshotDialog,
  props => props.onClose(),
);

type SavedSource = { document: AttachmentSnapshot; batchId?: string };
export type SourceNavigation = {
  resolve: (url: string) => (() => void) | undefined;
  sources?: SavedSource[];
  forMessage?: (id: string) => SavedSource[];
};
const Sources = createContext<SourceNavigation>({ resolve: () => undefined });
export function useSourceNavigation() {
  return useContext(Sources);
}

export function SourceDocuments({
  batches,
  messages = [],
  children,
}: {
  batches: GenerationBatch[];
  messages?: Message[];
  children: ReactNode;
}) {
  const [selected, setSelected] = useState<
    SavedSource & { section?: string }
  >();
  const sources = useMemo(() => [
    ...batches.flatMap(batch => [...(batch.attachments ?? []), ...(batch.project_context?.sources.map(source=>source.snapshot) ?? []), ...batch.targets.flatMap(target => target.generation.web_search?.sources ?? [])].map(document => ({ document, batchId: batch.id }))),
    ...messages.flatMap(message => (message.web_sources ?? []).map(document => ({ document, batchId: message.generation_batch_id }))),
  ], [batches,messages]);
  // Source snapshots are immutable; streaming state changes do not invalidate history rendering.
  const identity = sources
    .map(
      (source) =>
        `${source.batchId}:${source.document.id}:${source.document.extraction_version}:${!!source.document.deferred}`,
    )
    .join("|");
  const byMessage = useMemo(() => {
    const ids = new Map<string,string>();
    for (const batch of batches) {
      for (const target of batch.targets) {
        const id = target.generation.assistant_message_id;
        if (id) ids.set(id,batch.id);
      }
    }
    for (const message of messages) {
      if (message.generation_batch_id) ids.set(message.id,message.generation_batch_id);
    }
    return ids;
  }, [batches,messages]);
  const navigation = useMemo<SourceNavigation>(
    () => ({
      sources,
      forMessage(id: string) {
        const batchId=byMessage.get(id);
        return batchId?sources.filter(source=>source.batchId===batchId):[];
      },
      resolve(url: string) {
        const match = /^cove:([a-f0-9]{64}):([LP][1-9]\d*)$/.exec(url);
        if (!match) return undefined;
        const source = sources.find(
          (item) =>
            item.document.id === match[1] &&
            hasSection(item.document, match[2]),
        );
        return source
          ? () => setSelected({ ...source, section: match[2] })
          : undefined;
      },
    }),
    [identity, byMessage],
  );
  return (
    <Sources.Provider value={navigation}>
      {children}
      {selected && (
        <DocumentPreview {...selected} onClose={() => setSelected(undefined)} />
      )}
    </Sources.Provider>
  );
}

function attachmentLabel(document: AttachmentSnapshot) {
  if (document.image) return `PNG · ${document.image.width} × ${document.image.height} px`;
  if (document.app_context) return document.app_context.name;
  const type = document.web ? "Webpage" : document.media_type === "application/pdf" ? "PDF" : "Text";
  return `${type} · ${document.characters.toLocaleString()} ${copy.characters}`;
}

type SourceButtonProps = { document: AttachmentSnapshot; open: () => void };

function DeferredSelection({ document, open, batchId, reference }: SourceButtonProps & {
  batchId: string;
  reference: AppReference;
}) {
  const { data } = useSavedAppReference(reference, { batchId, documentId: document.id });
  return <SourceButton document={document} open={open}
    label={data && isReplyReference(data) ? "Current selection" : document.name} />;
}

function SourceButton({ document, open, label }: SourceButtonProps & { label: string }) {
  const Icon = document.image ? Image : document.app_context ? LayoutGrid : document.web ? Globe : FileText;
  return (
    <Button
      type="button"
      variant="outline"
      className={messagesStyles.message_file}
      onClick={open}
      aria-label={label}
      title={label}
    >
      <span className={messagesStyles.message_fileIcon}>
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="line-clamp-2">{label}</span>
        <small className="mt-0.5 block font-normal">{attachmentLabel(document)}</small>
      </span>
    </Button>
  );
}

export function BatchSources({ batch }: { batch: GenerationBatch }) {
  const [selected, setSelected] = useState<AttachmentSnapshot>();
  if (!batch.attachments?.length) return null;
  return (
    <div
      className={messagesStyles.message_files}
      aria-label={copy.sources}
    >
      {batch.attachments.map(document => {
        const props = { document, open: () => setSelected(document) };
        if (document.name === replyFilename && document.app_context && document.deferred)
          return <DeferredSelection key={document.id} {...props} batchId={batch.id} reference={document.app_context} />;
        const label = document.name === replyFilename && document.app_context && isReplyReference(document.app_context)
          ? "Current selection" : document.name;
        return <SourceButton key={document.id} {...props} label={label} />;
      })}
      {selected && (
        <DocumentPreview
          document={selected}
          batchId={batch.id}
          onClose={() => setSelected(undefined)}
        />
      )}
    </div>
  );
}

export function ContextSnapshotButton({
  batch,
  userBody,
}: {
  batch: GenerationBatch;
  userBody: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={messagesStyles.message_promptAction}
        title={copy.viewContext}
        onClick={() => setOpen(true)}
      >
        <Layers aria-hidden="true" className="size-3.5" />
        <span className="sr-only">{copy.viewContext}</span>
      </Button>
      {open && (
        <ContextSnapshotDialog
          batch={batch}
          userBody={userBody}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
