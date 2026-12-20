import { TextLink } from "@/components/ui/text-link";
import { FileText, Globe, Image, Layers, LayoutGrid } from "lucide-react";
import { messagesStyles } from "@/styles/messages";
import { Disclosure, DisclosureTrigger, DisclosureContent } from "@/components/ui/disclosure";
import { ProjectContextUsage } from "@/components/chat/ProjectContextUsage";
import { projectSystemPrompt, projectUserInput } from "@/lib/chat/project-context";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AttachmentSnapshot,
  GenerationBatch,
  GenerationContextMessage,
  Message,
} from "@cove/api-contract";
import { getAttachmentSnapshot } from "@/api/generations";
import { hasSection } from "@/lib/chat/source-sections";
import { fetchLocalService } from "@/api/client";
import { useGenerationCache } from "@/api/hooks/useGenerations";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { englishConversationCopy as copy } from "@/messages";

const FrontSelect = lazyPanel(
  "document options",
  async () => (await import("@/components/ui/front-select")).FrontSelect,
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

export function DocumentPreview({
  document,
  batchId,
  imageData,
  section,
  onClose,
}: SavedSource & { imageData?: string; section?: string; onClose: () => void }) {
  const highlighted = useRef<HTMLDivElement>(null);
  const [downloadState, setDownloadState] = useState<"idle" | "pending" | "failed">("idle");
  const isImage = document.media_type === "image/png";
  const originalPath = batchId && `/api/generation-batches/${encodeURIComponent(batchId)}/attachments/${encodeURIComponent(document.id)}`;

  const deferred = document.deferred && !isImage;
  const [snapshot, setSnapshot] = useState<{ path?: string; doc?: AttachmentSnapshot }>();
  const [attempt, retry] = useState(0);
  const result = snapshot?.path === originalPath ? snapshot : undefined;
  const sections = deferred ? result?.doc?.sections : document.sections;
  useEffect(() => {
    if (!deferred || !batchId) return;
    const controller = new AbortController();
    setSnapshot(undefined);
    void getAttachmentSnapshot(batchId, document.id, controller.signal).then(doc => {
      if (!controller.signal.aborted) setSnapshot({ path: originalPath, doc });
    }).catch(() => {
      if (!controller.signal.aborted) setSnapshot({ path: originalPath });
    });
    return () => controller.abort();
  }, [batchId, document.id, originalPath, deferred, attempt]);

  async function downloadOriginal() {
    if (!originalPath) return;
    setDownloadState("pending");
    try {
      const response = await fetchLocalService(originalPath);
      if (!response.ok) throw new Error("Source download failed");
      const url = URL.createObjectURL(await response.blob());
      const link = window.document.createElement("a");
      link.href = url;
      link.download = document.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloadState("idle");
    } catch {
      setDownloadState("failed");
    }
  }

  useEffect(() => {
    highlighted.current?.scrollIntoView?.({ block: "center" });
  }, [section, sections]);
  return (
    <Dialog
      open
      onClose={onClose}
      label={document.name}
      className="fixed inset-0 z-90 flex items-center justify-center p-3 sm:p-6"
    >
      <DialogOverlay />
      <DialogContent className="flex max-h-[85dvh] w-full max-w-3xl flex-col gap-3 rounded-2xl p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words font-semibold">{document.name}</h2>
            <p className="text-sm text-muted-foreground">
              {copy.sourceSnapshot} · {isImage ? "PNG" : `${document.characters.toLocaleString()} ${copy.characters}`}
              {document.image && ` · ${document.image.width} × ${document.image.height} px`}
            </p>
          </div>
          <Button type="button" variant="outline" onClick={onClose}>
            {copy.close}
          </Button>
        </div>
        {!isImage && (
          <p className="text-sm text-muted-foreground">{copy.sourceCitationNotice}</p>
        )}
        {document.retrieval && <p className="text-sm text-muted-foreground">Selected original sections from local semantic search · {document.retrieval.model_id} · {document.retrieval.index_version}</p>}
        {document.web && (
          <div className="space-y-1 text-sm">
            <TextLink className="break-all text-primary underline" href={document.web.final_url} target="_blank" rel="noopener noreferrer">
              {copy.openWebpage}
            </TextLink>
            <p className="break-all text-xs text-muted-foreground">
              {document.web.final_url}
            </p>
            <p className="text-xs text-muted-foreground">
              {document.web.kind === "search_result" ? "Search excerpt saved" : copy.webpageFetched} {new Date(document.web.fetched_at).toLocaleString()}
            </p>
          </div>
        )}
        {isImage ? <ImagePreview name={document.name} data={imageData} path={originalPath} /> : <div
          className="min-h-0 overflow-auto rounded-lg border border-border"
          tabIndex={0}
          aria-label={copy.sourceText}
        >
          {!sections && (result || !batchId ? (
            <div className="p-3" role="alert">Source text unavailable.{" "}
              {batchId && <Button variant="outline" onClick={() => retry(n => n + 1)}>Retry</Button>}
            </div>
          ) : <p className="p-3" role="status">Loading source text…</p>)}
          {sections?.map((item) => (
            <div
              key={item.id}
              ref={item.id === section ? highlighted : undefined}
              className={`grid grid-cols-[3rem_minmax(0,1fr)] gap-3 px-3 py-1 text-sm ${item.id === section ? "bg-accent text-accent-foreground" : ""}`}
            >
              <span className="select-none font-mono text-muted-foreground">
                {item.id}
              </span>
              <pre className="whitespace-pre-wrap break-words font-mono [overflow-wrap:anywhere]">
                {item.text || " "}
              </pre>
            </div>
          ))}
        </div>}
        <Disclosure className="text-xs text-muted-foreground">
          <DisclosureTrigger>{copy.sourceFileDetails}</DisclosureTrigger><DisclosureContent>
          <p className="mt-2 break-all">{document.web ? "Snapshot ID" : "SHA-256"}: {document.id}</p>
          {document.web && <p className="break-all">Content SHA-256: {document.web.content_sha256}</p>}
          <p>
            {document.extraction_version} · {document.size.toLocaleString()}{" "}
            bytes
          </p>
        </DisclosureContent></Disclosure>
        {batchId && (
          <div>
            <Button
              type="button"
              variant="outline"
              disabled={downloadState === "pending"}
              onClick={() => void downloadOriginal()}
            >
              {copy.downloadOriginal}
            </Button>
            {downloadState === "failed" && <p role="alert">{copy.sourceDownloadFailed}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ImagePreview({ name, data, path }: { name: string; data?: string; path?: string }) {
  const [source, setSource] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (data || !path) return;
    const abort = new AbortController();
    const reader = new FileReader();
    setFailed(false);
    setSource(undefined);
    async function load(original: string) {
      try {
        const response = await fetchLocalService(original, { signal: abort.signal });
        if (!response.ok) throw new Error("Image unavailable");
        const blob = await response.blob();
        if (abort.signal.aborted) return;
        reader.onload = () => setSource(String(reader.result));
        reader.onerror = () => setFailed(true);
        reader.readAsDataURL(blob.slice(0, blob.size, "image/png"));
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      }
    }
    void load(path);
    return () => { abort.abort(); reader.abort(); };
  }, [data, path]);
  const src = data ? `data:image/png;base64,${data}` : source;
  if (failed || (!data && !path)) return <p role="alert">The image could not be loaded.</p>;
  if (!src) return <p role="status">Loading image…</p>;
  return <img src={src} alt={name} className="mx-auto min-h-0 max-w-full rounded border border-border object-contain" />;
}

function attachmentLabel(document: AttachmentSnapshot) {
  if (document.image) return `PNG · ${document.image.width} × ${document.image.height} px`;
  if (document.app_context) return document.app_context.name;
  const type = document.web ? "Webpage" : document.media_type === "application/pdf" ? "PDF" : "Text";
  return `${type} · ${document.characters.toLocaleString()} ${copy.characters}`;
}

export function BatchSources({ batch }: { batch: GenerationBatch }) {
  const [selected, setSelected] = useState<AttachmentSnapshot>();
  if (!batch.attachments?.length) return null;
  return (
    <div
      className={messagesStyles.message_files}
      aria-label={copy.sources}
    >
      {batch.attachments.map((document) => {
        const Icon = document.image ? Image : document.app_context ? LayoutGrid : document.web ? Globe : FileText;
        return (
          <Button
            key={document.id}
            type="button"
            variant="outline"
            className={messagesStyles.message_file}
            onClick={() => setSelected(document)}
            aria-label={document.name}
            title={document.name}
          >
            <span className={messagesStyles.message_fileIcon}>
              <Icon aria-hidden="true" className="size-5" />
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="line-clamp-2">{document.name}</span>
              <small className="mt-0.5 block font-normal">{attachmentLabel(document)}</small>
            </span>
          </Button>
        );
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

function ContextSnapshotDialog({
  batch,
  userBody,
  onClose,
}: {
  batch: GenerationBatch;
  userBody: string;
  onClose: () => void;
}) {
  const [context, setContext] = useState<GenerationContextMessage[]>();
  const [error, setError] = useState(false);
  const [targetIndex, setTargetIndex] = useState(0);
  const { loadContext, loadBatch } = useGenerationCache();
  const deferred = batch.attachments?.some(doc => doc.deferred);
  const [savedInput, setSavedInput] = useState<string>();
  const input = (deferred ? savedInput : batch.input_content) ?? userBody;
  const target = batch.targets[targetIndex] ?? batch.targets[0];
  const prompt = projectSystemPrompt(target?.generation.configuration_snapshot.system_prompt ?? "",batch.project_context);
  const current = projectUserInput(input,batch.project_context);
  const characters = [
    prompt,
    current,
    ...(context ?? []).map((item) => item.content),
  ].reduce((sum, text) => sum + Array.from(text).length, 0);
  useEffect(() => {
    let disposed = false;
    setError(false);
    setContext(undefined);
    setSavedInput(undefined);
    void Promise.all([loadContext(batch.id), deferred ? loadBatch(batch.id) : undefined])
      .then(([value, full]) => {
        if (disposed) return;
        setSavedInput(full?.input_content);
        setContext(value);
      })
      .catch(() => {
        if (!disposed) setError(true);
      });
    return () => {
      disposed = true;
    };
  }, [batch.id, deferred]);
  return (
    <Dialog
      open
      onClose={onClose}
      label={copy.contextSnapshot}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
    >
      <DialogOverlay />
      <DialogContent className="flex max-h-[85dvh] w-full max-w-3xl flex-col gap-3 rounded-2xl p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{copy.contextSnapshot}</h2>
          <Button variant="outline" onClick={onClose}>
            {copy.close}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {copy.contextSourceNotice}
        </p>
        <FrontSelect
          label={copy.model}
          ariaLabel={copy.model}
          className="w-full sm:max-w-sm"
          value={String(targetIndex)}
          onValueChange={value => setTargetIndex(Number(value))}
          options={batch.targets.map((item, index) => ({ value: String(index), label: item.model_id }))}
        />
        {batch.local_only && <p className="text-sm font-medium">Execution policy: Only on this Mac</p>}
        {context && batch.project_context && <ProjectContextUsage project={batch.project_context} base={target?.generation.configuration_snapshot.system_prompt??""} body={input} history={context}/>}
        {context ? (
          <p className="text-sm">
            {characters.toLocaleString()} / 240,000 {copy.characters} ·{" "}
            {copy.contextBudgetNotice}
          </p>
        ) : (
          <p role="status">{error ? copy.contextLoadFailed : copy.loading}</p>
        )}
        {error && (
          <Button variant="outline" onClick={onClose}>
            {copy.close}
          </Button>
        )}
        {context && (
          <div
            className="min-h-0 space-y-4 overflow-auto text-sm"
            tabIndex={0}
            aria-label={copy.contextSnapshot}
          >
            {prompt && <ContextEntry role="System" content={prompt} />}
            {context.map((item, index) => (
              <ContextEntry
                key={index}
                role={item.role}
                content={item.content}
              />
            ))}
            <ContextEntry role="user" content={current} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ContextEntry({ role, content }: { role: string; content: string }) {
  return (
    <div>
      <p className="mb-1 font-semibold capitalize">{role}</p>
      <pre className="whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-mono text-xs [overflow-wrap:anywhere]">
        {content}
      </pre>
    </div>
  );
}
