import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { GitFork } from "lucide-react";
import { getConversation, previewAttachment } from "@/api";
import {
  getBrowserCapture,
  selectionInput,
  updateBrowserCapture,
  type BrowserCaptureDraft,
} from "@/api/browser-captures";
import { useConversations, useCreateConversation } from "@/api/hooks/useConversations";
import { LocalServiceError } from "@/api/client";
import { FrontSelect } from "@/components/ui/front-select";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/api/hooks/useSettings";
import { useDocumentTheme } from "@/theme/use-document-theme";
import type { Conversation } from "@cove/api-contract";

function destinationLabel(chat: Conversation, chats: Conversation[]) {
  if (!chats.some(other => other.id !== chat.id && other.title === chat.title)) return chat.title;
  return `${chat.title} · ${new Date(chat.updated_at).toLocaleString()} · ${chat.id.slice(-6)}`;
}

export function BrowserCapturePage({ id, onOpen, onClose }: {
  id: string;
  onOpen: (draft: BrowserCaptureDraft) => void;
  onClose: () => void;
}) {
  const receipt = useQuery({
    queryKey: ["browser-capture", id],
    queryFn: ({ signal }) => getBrowserCapture(id, signal),
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  const settings = useSettings();
  useDocumentTheme(settings.data?.theme ?? "system");
  const conversations = useConversations();
  const create = useCreateConversation();
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef(false);
  const created = useRef<string>(undefined);
  const capture = receipt.data?.capture;
  const chats = conversations.data?.filter(chat => !chat.archived && !chat.debate_id) ?? [];
  const bound = receipt.data?.conversation_id;
  const destination = bound ?? chosen;
  const pending = receipt.data?.status === "pending" && !!capture;

  async function resolve(accept: boolean) {
    if (operation.current || !capture) return;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      if (!accept) {
        await updateBrowserCapture(id, "dismissed", bound);
        onClose();
        return;
      }
      const input = selectionInput(capture);
      const snapshot = await previewAttachment(input);
      let conversationId = destination;
      if (!conversationId) {
        // Reuse the same new destination if a subsequent handoff request failed.
        created.current ??= (await create.mutateAsync("")).id;
        conversationId = created.current;
      }
      const view = await getConversation(conversationId);
      if (view.archived || view.debate_id) throw new Error("Choose an active chat for this selection.");
      const result = await updateBrowserCapture(id, "bound", conversationId);
      if (result.status !== "pending" || result.conversation_id !== conversationId) {
        throw new Error("This selection has already been handled. Reopen the selection menu to capture it again.");
      }
      const body = "Make a mind map of this web selection." +
        (capture.url ? "\n\nSource link: " + capture.url : "");
      onOpen({ id, conversationId, input, snapshot, body });
    } catch (cause) {
      if (cause instanceof LocalServiceError && ["not_found", "destination_removed"].includes(cause.envelope.error.code)) {
        created.current = undefined;
        setChosen("");
        await Promise.all([receipt.refetch(), conversations.refetch()]);
      }
      setError(cause instanceof Error ? cause.message : "Cove could not open the selection.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-8 text-foreground">
      <section className="w-full max-w-lg space-y-5 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7" aria-labelledby="capture-title">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <GitFork size={17} aria-hidden="true" /> Ask Cove for Chrome
        </div>
        <h1 id="capture-title" className="text-2xl font-semibold tracking-tight">Map a web selection</h1>
        {receipt.isPending && <p role="status">Opening your selection…</p>}
        {receipt.isError && <p role="alert">{receipt.error.message}</p>}
        {receipt.data && !pending && <p role="status">
          {receipt.data.status === "accepted" ? "This selection was added to a chat draft." : "This selection was dismissed."}
        </p>}
        {pending && capture && <>
          <div>
            <p className="text-sm font-medium">{capture.domain}</p>
            <blockquote className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm">{capture.text}</blockquote>
            {capture.url && <p className="mt-2 break-all text-xs text-muted-foreground">Included link · {capture.url}</p>}
          </div>
          <div className="space-y-2">
            <FrontSelect
              id="capture-destination"
              label="Add to conversation"
              value={destination}
              disabled={busy || !!bound}
              onValueChange={setChosen}
              className="w-full"
              options={[
                { value: "", label: "New chat" },
                ...(bound && !chats.some(chat => chat.id === bound)
                  ? [{ value: bound, label: "Previously chosen chat" }] : []),
                ...chats.map(chat => ({ value: chat.id, label: destinationLabel(chat, chats) })),
              ]}
            />
            {conversations.isError && <p role="alert" className="text-sm">{conversations.error.message}</p>}
          </div>
          <p className="text-sm text-muted-foreground">Review the passage and model in your draft before sending.</p>
        </>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          {pending ? <>
            <Button variant="outline" disabled={busy} onClick={() => void resolve(false)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void resolve(true)}>Add to draft</Button>
          </> : <Button variant="outline" onClick={onClose}>Back to Cove</Button>}
        </div>
      </section>
    </main>
  );
}
