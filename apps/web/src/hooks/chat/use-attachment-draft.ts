import { usePreviewAttachment } from "@/api/hooks/useGenerations";
import { LocalServiceError, prepareWebSource, releaseWebSource } from "@/api";
import type { AppReference, AttachmentInput, AttachmentSnapshot, PreparedWebSource } from "@cove/api-contract";
import { useEffect, useRef, useState, type SetStateAction } from "react";

export const replyPurpose = "Current selection in this chat. It supersedes earlier suggestions.";
export const replyFilename = "Current app selection.covecontext";
// Deferred attachment headers carry identity only. A filename alone is
// never enough to suppress an ordinary saved App reference.
export function isReplyReference(app: AppReference) {
  if (app.description !== replyPurpose || app.guide || app.fields?.length) return false;
  const items = app.result?.items;
  const item = items?.[0];
  const text = app.result?.text ?? item?.content;
  if (!text?.trim() || text.length > 1024) return false;
  return !items?.length || (items.length === 1 && !!item?.label && text.includes(item.label) &&
    !item.detail && !item.thumbnail && !item.previews?.length);
}

export type LiveSelection = { messageId: string; name: string; text: string };
export type DraftAttachment = {
  selection?: LiveSelection;
  onRemoveSelection?: () => void;
  key: string;
  name: string;
  input?: AttachmentInput;
  snapshot?: AttachmentSnapshot;
  webSourceToken?: string;
  expiresAt?: number;
  sourceUrl?: string;
  textIssue?: string;
  error?: string;
};

function readFileData(file: File) {
  if (!file.size || file.size > 4 * 1024 * 1024)
    throw new Error("Each file must contain between 1 byte and 4 MiB.");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });
}

function expireAttachments(items: DraftAttachment[]) {
  return items.map(item => item.webSourceToken && item.expiresAt !== undefined && Date.now() >= item.expiresAt
    ? { ...item, error: item.snapshot?.retrieval ? "The source preview expired. Remove it and select the source again." : "The webpage preview expired. Remove it and read the webpage again." }
    : item);
}

export function useAttachmentDraft(conversationId?: string, localOnly = false) {
  const [attachments, setAttachmentState] = useState<DraftAttachment[]>([]);
  const attachmentsRef = useRef(attachments);
  function setAttachments(update: SetStateAction<DraftAttachment[]>) {
    const next = typeof update === "function" ? update(attachmentsRef.current) : update;
    attachmentsRef.current = next;
    setAttachmentState(next);
  }
  const [selectionError, setSelectionError] = useState<string>();
  const transfer=useRef<{id:string;items:DraftAttachment[]}|undefined>(undefined);
  const epoch = useRef(0);
  const currentLocalOnly = useRef(localOnly);
  currentLocalOnly.current=localOnly;
  const currentConversation = useRef(conversationId);
  currentConversation.current = conversationId;
  const count = useRef(0);
  const preview = usePreviewAttachment().mutateAsync;
  const webRequests = useRef(new Map<string, AbortController>());
  const webTokens = useRef(new Map<string, string>());
  useEffect(()=>{if(!localOnly)return;const pending=new Set(webRequests.current.keys());for(const request of webRequests.current.values())request.abort();webRequests.current.clear();if(pending.size)setAttachments(current=>current.map(item=>pending.has(item.key)?{...item,error:"Webpage reading stopped by Only on this Mac. Remove this source or turn off the restriction and read it again."}:item));},[localOnly]);
  useEffect(() => {
    const next = Math.min(...attachments.filter(item => item.webSourceToken && !item.error && item.expiresAt !== undefined).map(item => item.expiresAt!));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setAttachments(expireAttachments), Math.max(0, next - Date.now()));
    return () => clearTimeout(timer);
  }, [attachments]);
  useEffect(() => {
    if(transfer.current && transfer.current.id===conversationId){const items=transfer.current.items;transfer.current=undefined;clearAttachments(false);restoreAttachments(items);}else{clearAttachments();}
  }, [conversationId]);
  useEffect(
    () => () => {
      epoch.current++;
      for (const request of webRequests.current.values()) request.abort();
      for (const token of webTokens.current.values()) {
        void releaseWebSource(token).catch(() => undefined);
      }
    },
    [],
  );

  function clearAttachments(releaseSources = true) {
    epoch.current++;
    for (const request of webRequests.current.values()) request.abort();
    webRequests.current.clear();
    if (releaseSources) {
      for (const token of webTokens.current.values()) {
        void releaseWebSource(token).catch(() => undefined);
      }
    }
    webTokens.current.clear();
    count.current = 0;
    setAttachments([]);
    setSelectionError(undefined);
  }
  function restoreAttachments(items: DraftAttachment[]) {
    for (const item of items) {
      if (item.webSourceToken) webTokens.current.set(item.key, item.webSourceToken);
    }
    count.current = items.length;
    setAttachments(expireAttachments(items));
  }
  function appSource(reference: AppReference) {
    const key = crypto.randomUUID();
    const bytes = new TextEncoder().encode(JSON.stringify(reference));
    const input: AttachmentInput = {
      name: "App context.covecontext",
      data: btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join("")),
    };
    return { key, name: reference.name + " context", input };
  }
  async function prepareAppContext(reference: AppReference) {
    const source = appSource(reference);
    return {...source, snapshot: await preview(source.input)};
  }
  async function addAppContext(reference: AppReference, isCurrent = () => true) {
    if (currentConversation.current !== conversationId) {
      throw new Error("The destination changed. Reopen the app from this chat.");
    }
    if (count.current >= 4) {
      throw new Error("Attach at most four sources. Remove a source before adding App context.");
    }
    const currentEpoch = epoch.current;
    const source = appSource(reference);
    const { key, input } = source;
    count.current++;
    // Reserve a pending source so Send stays disabled during preparation.
    setAttachments(current => [...current, source]);
    try {
      const snapshot = await preview(input);
      if (!isCurrent() || currentEpoch !== epoch.current || currentConversation.current !== conversationId) {
        throw new Error("The destination changed. Reopen the app from this chat.");
      }
      if (!attachmentsRef.current.some(item => item.key === key)) {
        throw new Error("This App context was removed before preparation finished.");
      }
      if (attachmentsRef.current.some(item => item.snapshot?.id === snapshot.id)) {
        throw new Error("This App snapshot is already attached.");
      }
      setAttachments(current => current.map(item => item.key === key ? { ...item, snapshot } : item));
      setSelectionError(undefined);
    } catch (error) {
      if (currentEpoch === epoch.current && attachmentsRef.current.some(item => item.key === key)) {
        removeAttachment(key);
      }
      throw error;
    }
  }
  // Replace this turn's single reviewed selection before doing asynchronous work.
  // A unique key per revision makes late context/preview results harmless.
  async function stageReply(selection: LiveSelection, capture: () => Promise<AppReference>,
    isCurrent: () => boolean, onRemoveSelection: () => void) {
    if (currentConversation.current !== conversationId || !isCurrent())
      throw new Error("Card closed before the selection was ready.");
    const old = attachmentsRef.current.find(item => item.selection?.messageId === selection.messageId);
    if (!old && count.current >= 4)
      throw new Error("Remove a source before sharing the current selection.");
    const key = crypto.randomUUID();
    const pending = { key, name: selection.name + " selection", selection, onRemoveSelection };
    if (!old) count.current++;
    const batch = epoch.current;
    setAttachments(items => old ? items.map(item => item === old ? pending : item) : [...items, pending]);
    const pendingHere = () => batch === epoch.current && currentConversation.current === conversationId &&
      attachmentsRef.current.some(item => item.key === key);
    try {
      const reference = await capture();
      if (!pendingHere()) throw new Error("The selection was removed or replaced.");
      if (!isCurrent()) throw new Error("Card closed before the selection was ready.");
      const { input } = appSource(reference);
      input.name = replyFilename;
      const snapshot = await preview(input);
      if (!pendingHere()) throw new Error("The selection was removed or replaced.");
      if (!isCurrent()) throw new Error("Card closed before the selection was ready.");
      setAttachments(items => items.map(item => item.key === key ? { ...pending, input, snapshot } : item));
      // A reviewed command consumes exactly this publication, even when a
      // replacement happens to have the same text or comes from the same copy.
      return {
        selection,
        consume() {
          if (!pendingHere() || !isCurrent() || !attachmentsRef.current.some(item =>
            item.key === key && item.snapshot === snapshot && !item.error)) return false;
          setAttachments(items => items.map(item => item.key === key ? {
            ...pending, error: "Selection may have changed. Update the card or remove this source before sending.",
          } : item));
          return true;
        },
      };
    } catch (error) {
      if (!pendingHere()) throw error;
      setAttachments(items => items.map(item => item.key === key ?
        { ...pending, error: "Selection unavailable. Remove this source or update the card." } : item));
      throw error;
    }
  }
  function addRetrievedSources(sources: PreparedWebSource[]) {
    if (currentConversation.current !== conversationId) {
      for (const source of sources) void releaseWebSource(source.source_token).catch(()=>undefined);
      return false;
    }
    if (count.current+sources.length>4 || new Set(sources.map(source=>source.snapshot.id)).size !== sources.length || sources.some(source=>attachmentsRef.current.some(item=>item.snapshot?.id===source.snapshot.id))) {
      for (const source of sources) void releaseWebSource(source.source_token).catch(()=>undefined);
      setSelectionError("Attach at most four distinct sources. Remove an existing copy before adding retrieved sections from the same document.");
      return false;
    }
    const added=sources.map(source=>({key:crypto.randomUUID(),name:source.snapshot.name,snapshot:source.snapshot,webSourceToken:source.source_token,expiresAt:source.expires_at?Date.parse(source.expires_at):Date.now()+15*60*1000}));
    for (const item of added) webTokens.current.set(item.key,item.webSourceToken);
    count.current+=added.length;setAttachments(current=>[...current,...added]);setSelectionError(undefined);return true;
  }
  function removeAttachment(key: string) {
    const removed = attachmentsRef.current.find(item => item.key === key);
    if (!removed) return;
    removed.onRemoveSelection?.();
    webRequests.current.get(key)?.abort();
    webRequests.current.delete(key);
    const token = webTokens.current.get(key);
    if (token) void releaseWebSource(token).catch(() => undefined);
    webTokens.current.delete(key);
    count.current = Math.max(0, count.current - 1);
    setAttachments((current) => current.filter((item) => item.key !== key));
  }
  async function addWebSource(url: string) {
    if(currentLocalOnly.current){setSelectionError("Only on this Mac cannot read external webpages.");return;}
    if (count.current >= 4) {
      setSelectionError("Attach at most four files or webpages per message.");
      return;
    }
    const key = crypto.randomUUID();
    const controller = new AbortController();
    const currentEpoch = epoch.current;
    const requestedAt = Date.now();
    count.current++;
    setSelectionError(undefined);
    webRequests.current.set(key, controller);
    setAttachments((current) => [
      ...current,
      { key, name: url, sourceUrl: url },
    ]);
    try {
      const source = await prepareWebSource(url, controller.signal);
      if (epoch.current !== currentEpoch || controller.signal.aborted) {
        void releaseWebSource(source.source_token).catch(() => undefined);
        return;
      }
      webTokens.current.set(key, source.source_token);
      setAttachments((current) => current.map((item) =>
        item.key === key
          ? {
              ...item,
              name: source.snapshot.name,
              snapshot: source.snapshot,
              webSourceToken: source.source_token,
              expiresAt: source.expires_at ? Date.parse(source.expires_at) : requestedAt + 15 * 60 * 1000,
            }
          : item,
      ));
    } catch (error) {
      if (epoch.current !== currentEpoch || controller.signal.aborted) return;
      const message =
        error instanceof LocalServiceError
          ? error.envelope.error.message
          : "The webpage could not be read. Check the URL and try again.";
      setAttachments((current) => current.map((item) =>
        item.key === key ? { ...item, error: message } : item,
      ));
    } finally {
      webRequests.current.delete(key);
    }
  }
  async function prepareFile(
    source: File | AttachmentInput,
    textIssue?: string,
  ) {
    const item: DraftAttachment = { key: crypto.randomUUID(), name: source.name, textIssue };
    if ("data" in source) item.input = source;
    const currentEpoch = epoch.current;
    count.current++;
    setAttachments(current => [...current, item]);
    try {
      const input = "data" in source ? source : { name: source.name, data: await readFileData(source) };
      if (epoch.current !== currentEpoch || !attachmentsRef.current.some(other => other.key === item.key)) return;
      const snapshot = await preview(input);
      if (epoch.current !== currentEpoch) return;
      setAttachments(current => current.map(other => {
        if (other.key !== item.key) return other;
        if (current.some(candidate => candidate.key !== item.key && candidate.snapshot?.id === snapshot.id)) {
          return { ...other, error: "The same file content is already attached." };
        }
        return { ...other, input, snapshot };
      }));
    } catch (error) {
      if (epoch.current !== currentEpoch) return;
      const message = error instanceof Error ? error.message : "The file could not be read.";
      setAttachments(current => current.map(other => other.key === item.key ? { ...other, error: message } : other));
    }
  }

  function addDesktopAttachment(input: AttachmentInput, textIssue?: string) {
    if (count.current >= 4) return false;
    setSelectionError(undefined);
    void prepareFile(input, textIssue);
    return true;
  }

  function addScreenCapture(data: string, textIssue?: string) {
    return addDesktopAttachment({ name: "Screenshot.png", data }, textIssue);
  }

  async function addAttachments(files: File[]) {
    // Match the service before FileReader allocates a base64 copy.
    const invalid = files.some(file => !file.size || file.size > 4 * 1024 * 1024);
    setSelectionError(
      invalid ? "Each file must contain between 1 byte and 4 MiB." : files.length + count.current > 4
        ? "Only the first four files can be attached. Add remaining files in another message."
        : undefined,
    );
    const currentEpoch = epoch.current;
    for (const file of files) {
      if (count.current >= 4 || epoch.current !== currentEpoch) break;
      if (file.size && file.size <= 4 * 1024 * 1024) await prepareFile(file);
    }
  }
  const totalCharacters = attachments.reduce(
    (sum, item) => sum + (item.snapshot?.characters ?? 0),
    0,
  );
  const invalid =
    attachments.some((item) => !item.snapshot || (!item.input && !item.webSourceToken) || item.error) ||
    totalCharacters > 120000;
  function validateAttachments() {
    const current = expireAttachments(attachments);
    if (current.some(item => item.error)) {
      setAttachments(current);
      return false;
    }
    return !invalid;
  }
  return {
    ...(localOnly ? {localOnly:true}:{}),
    transferToConversation:(id:string,items:DraftAttachment[])=>{transfer.current={id,items};},
    attachments,
    addRetrievedSources,
    restoreAttachments,
    addAttachments,
    addDesktopAttachment,
    addScreenCapture,
    hasImage: attachments.some(item => item.snapshot?.media_type === "image/png"),
    addAppContext,
    stageReply,
    prepareAppContext,
    addWebSource,
    removeAttachment,
    clearAttachments,
    totalCharacters,
    invalid,
    validateAttachments,
    selectionError,
  };
}

export type AttachmentDraft = ReturnType<typeof useAttachmentDraft>;
