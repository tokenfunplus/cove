import { usePreviewAttachment } from "@/api/hooks/useGenerations";
import { LocalServiceError, prepareWebSource, releaseWebSource } from "@/api";
import type { AppReference, AttachmentInput, AttachmentSnapshot, PreparedWebSource } from "@cove/api-contract";
import { useEffect, useRef, useState, type SetStateAction } from "react";

export type DraftAttachment = {
  key: string;
  name: string;
  input?: AttachmentInput;
  snapshot?: AttachmentSnapshot;
  webSourceToken?: string;
  expiresAt?: number;
  sourceUrl?: string;
  error?: string;
};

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
  async function addAppContext(reference: AppReference) {
    if (currentConversation.current !== conversationId) {
      throw new Error("The destination changed. Reopen the app from this chat.");
    }
    if (count.current >= 4) {
      throw new Error("Attach at most four sources. Remove a source before adding App context.");
    }
    const currentEpoch = epoch.current;
    const key = crypto.randomUUID();
    const bytes = new TextEncoder().encode(JSON.stringify(reference));
    const input: AttachmentInput = {
      name: "App context.covecontext",
      data: btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join("")),
    };
    count.current++;
    // Reserve a pending source so Send stays disabled during preparation.
    setAttachments(current => [...current, { key, name: reference.name + " context", input }]);
    try {
      const snapshot = await preview(input);
      if (currentEpoch !== epoch.current || currentConversation.current !== conversationId) {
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
  async function addAttachments(files: File[]) {
    setSelectionError(
      files.length + count.current > 4
        ? "Only the first four files can be attached. Add remaining files in another message."
        : undefined,
    );
    const currentEpoch = epoch.current;
    for (const file of files) {
      if (count.current >= 4 || epoch.current !== currentEpoch) break;
      const key = crypto.randomUUID();
      count.current++;
      setAttachments((current) => [...current, { key, name: file.name }]);
      try {
        if (file.size === 0 || file.size > 4 * 1024 * 1024)
          throw new Error("Each file must contain between 1 byte and 4 MiB.");
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            resolve(String(reader.result).split(",", 2)[1] ?? "");
          reader.onerror = () =>
            reject(new Error("The file could not be read."));
          reader.readAsDataURL(file);
        });
        const input = { name: file.name, data };
        const snapshot = await preview(input);
        if (epoch.current !== currentEpoch) continue;
        setAttachments((current) =>
          current.map((item) =>
            item.key === key
              ? current.some(
                  (other) =>
                    other.key !== key && other.snapshot?.id === snapshot.id,
                )
                ? {
                    ...item,
                    error: "The same file content is already attached.",
                  }
                : { ...item, input, snapshot }
              : item,
          ),
        );
      } catch (error) {
        if (epoch.current !== currentEpoch) continue;
        const message =
          error instanceof LocalServiceError
            ? error.envelope.error.message
            : error instanceof Error
              ? error.message
              : "The file could not be parsed.";
        setAttachments((current) =>
          current.map((item) =>
            item.key === key ? { ...item, error: message } : item,
          ),
        );
      }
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
    addAppContext,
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
