import { useEffect, useRef, useState } from "react";
import { Search, ArrowUpRight } from "lucide-react";
import type { LocalRecall } from "@cove/api-contract";
import { localSuggestions } from "@/api/local-suggestions";
import { getConversation } from "@/api/conversations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { LocalDocumentsDialog } from "@/components/settings/LocalDocumentsDialog";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { recallTerms, type Scope } from "./plan";
import { scopeLabel } from "../chat/LocalSuggestionsForms";

type Props = {
  scope: Scope;
  initial: string;
  quick: boolean;
  close: () => void;
  attachments: AttachmentDraft;
  use: (text: string) => void;
};

export function Recall({ scope, initial, quick, close, attachments, use }: Props) {
  const [query, setQuery] = useState(Array.from(initial).slice(0, 160).join(""));
  const [data, setData] = useState<LocalRecall>();
  const [chosen, choose] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const [docs, setDocs] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  function reset() {
    controller.current?.abort();
    setBusy(false);
    setError("");
    setData(undefined);
    choose([]);
    setPreview("");
  }
  async function search() {
    reset();
    const op = new AbortController();
    controller.current = op;
    setBusy(true);
    try {
      const result = await localSuggestions.recall(
        scope.conversationId,
        scope.projectId,
        recallTerms(query),
        op.signal,
      );
      if (!op.signal.aborted) setData(result);
    } catch {
      if (!op.signal.aborted) setError("Could not search this scope. Check the chat and try again.");
    } finally {
      if (!op.signal.aborted) setBusy(false);
    }
  }
  async function original(id: string, message?: string) {
    setPreview("");
    setError("");
    const op = new AbortController();
    controller.current?.abort();
    controller.current = op;
    try {
      const chat = await getConversation(id);
      if (op.signal.aborted) return;
      if ((chat.project_id ?? "") !== (scope.projectId ?? "") || chat.archived) throw Error();
      const match = chat.messages.find((item) => item.id === message);
      setPreview(match?.body ?? chat.title);
    } catch {
      if (!op.signal.aborted) setError("The source is no longer available here.");
    }
  }
  function results(data?: LocalRecall) {
    return data
      ? [
          ...data.memories.map((m) => ({
            id: m.id,
            title: "Saved memory · " + scopeLabel[m.scope],
            text: m.text,
            message: "",
            chat: false,
          })),
          ...data.chats.map((c) => ({
            id: c.id,
            title: c.title,
            text: c.excerpt || c.title,
            message: c.message_id,
            chat: true,
          })),
        ]
      : [];
  }
  const rows = results(data);
  async function useExcerpts() {
    controller.current?.abort();
    const op = new AbortController();
    controller.current = op;
    setBusy(true);
    setError("");
    try {
      const fresh = await localSuggestions.recall(
        scope.conversationId,
        scope.projectId,
        recallTerms(query),
        op.signal,
      );
      if (op.signal.aborted) return;
      const updated = results(fresh);
      const picked = rows.filter((r) => chosen.includes(r.id));
      if (
        !picked.every((r) =>
          updated.some(
            (n) => n.id === r.id && n.message === r.message && n.text === r.text && n.title === r.title,
          ),
        )
      ) {
        setData(fresh);
        choose([]);
        setPreview("");
        setError("Sources changed. Review the current results and select again.");
        return;
      }
      use(picked.map((row) => "[" + row.title + "]\n" + row.text).join("\n\n"));
    } catch {
      if (!op.signal.aborted) setError("Could not verify the sources. Please search again.");
    } finally {
      if (!op.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Search visible memories and other active chats{" "}
        {scope.projectId ? "in this project" : "outside projects"}. Choose excerpts to copy as editable
        text. Copies remain if the original changes. Nothing is sent automatically.
      </p>
      <div className="flex items-center gap-2">
        <Input
          aria-label="Recall keywords"
          value={query}
          placeholder="Search by topic or phrase"
          maxLength={160}
          onChange={(event) => {
            reset();
            setQuery(event.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && query.trim()) {
              e.preventDefault();
              void search();
            }
          }}
        />
        <Button type="button" size="sm" disabled={busy || !query.trim()} onClick={() => void search()}>
          <Search />
          Search
        </Button>
      </div>
      {busy && <p role="status">Looking on this Mac…</p>}
      {error && <p role="alert">{error}</p>}
      {data && !rows.length && <p>No matches. Try a shorter phrase or a project name.</p>}
      {rows.map((row) => (
        <article key={row.id} className="rounded-xl border p-3">
          <label className="flex items-start gap-2">
            <Checkbox
              aria-label={"Select " + row.title}
              disabled={!row.text || busy}
              checked={chosen.includes(row.id)}
              onCheckedChange={(value) =>
                choose(value === true ? [...chosen, row.id] : chosen.filter((id) => id !== row.id))
              }
            />
            <span className="min-w-0 space-y-1 break-words">
              <strong className="block text-xs">{row.title}</strong>
              <span className="block whitespace-pre-wrap text-xs leading-relaxed">{row.text}</span>
            </span>
          </label>
          {row.chat && (
            <div className="mt-1 flex flex-wrap gap-1">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => void original(row.id, row.message)}
              >
                View source
              </Button>
              {!quick && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    close();
                    window.location.hash = "conversation=" + row.id;
                  }}
                >
                  Open chat <ArrowUpRight />
                </Button>
              )}
            </div>
          )}
        </article>
      ))}
      {preview && (
        <div className="rounded-xl bg-muted p-3">
          <Button type="button" size="xs" variant="outline" onClick={() => setPreview("")}>
            Close source
          </Button>
          <p className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words">{preview}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!chosen.length || busy}
          onClick={() => void useExcerpts()}
        >
          Use selected excerpts
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setDocs(true)}>
          {scope.projectId ? "Review project sources" : "Review library sources"}
        </Button>
      </div>
      {docs && (
        <LocalDocumentsDialog
          initialQuery={query}
          projectId={scope.projectId}
          onClose={() => setDocs(false)}
          onUseSources={(sources) => attachments.addRetrievedSources(sources)}
        />
      )}
    </section>
  );
}
