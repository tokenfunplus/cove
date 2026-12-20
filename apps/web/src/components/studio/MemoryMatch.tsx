import { useDraftText } from "@/hooks/chat/use-composer-draft";
import { useMemo } from "react";
import { useMutation } from "@tanstack/react-query";
import type { LibraryItem } from "@cove/api-contract";
import { Sparkles } from "lucide-react";
import { relatedMemories } from "@/api/chat-library";
import { Button } from "@/components/ui/button";
import { useActiveChat, useStudio } from "./StudioContext";

export function memoryText(item: LibraryItem) {
  return (
    "[" + (item.project_id ? "Project" : "Personal") + " memory · " + item.title + "]\n" + item.body
  );
}

export function preference(draft: string) {
  const sentence = draft
    .split(/[\n!?\u3002\uff01\uff1f]|\.(?=\s|$)/u)
    .find((s) =>
      /\b(i prefer|i always|please remember|i never|i usually|my preferred)\b|\u6211(?:\u559c\u6b22|\u504f\u597d)|\u8bf7\u8bb0\u4f4f/iu.test(
        s,
      ),
    )
    ?.trim();
  return sentence && sentence.length <= 2000 ? sentence : undefined;
}

const prefix = "cove.memory-origin.";
export type Origin = { conversationId: string; messageId: string };
export function rememberOrigin(id: string, origin?: Origin) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const map = JSON.parse(localStorage.getItem(key) ?? "{}");
      if (map[id]) {
        delete map[id];
        if (Object.keys(map).length) localStorage.setItem(key, JSON.stringify(map));
        else localStorage.removeItem(key);
      }
    }
    if (origin) {
      const key = prefix + origin.conversationId;
      localStorage.setItem(
        key,
        JSON.stringify({
          ...JSON.parse(localStorage.getItem(key) ?? "{}"),
          [id]: origin.messageId,
        }),
      );
    }
  } catch {
    /* Navigation remains optional. */
  }
}
export function useMemorySources(enabled: boolean, items?: LibraryItem[]) {
  const chats = useActiveChat()?.conversations;
  return useMemo(() => {
    const result = new Map<string, { title: string; id: string; message: string }>();
    if (!enabled || !items?.length) return result;
    try {
      const visible = new Map(chats?.map((c) => [c.id, c]));
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(prefix)) continue;
        const c = visible.get(key.slice(prefix.length));
        if (!c) continue;
        for (const [id, message] of Object.entries(JSON.parse(localStorage.getItem(key) ?? "{}"))) {
          if (typeof message === "string") result.set(id, { title: c.title, id: c.id, message });
        }
      }
    } catch {
      /* A source may have been removed. */
    }
    return result;
  }, [enabled, items, chats]);
}
export function MemorySource({
  origin,
  close,
}: {
  origin?: { title: string; id: string; message: string };
  close: () => void;
}) {
  const w = useActiveChat();
  if (!origin || !w) return null;
  return (
    <Button
      variant="plain"
      size="none"
      className="block max-w-full truncate text-xs text-primary hover:underline"
      onClick={() => {
        close();
        void w.handleSelectConversation(origin.id, origin.message);
      }}
    >
      Source · {origin.title}
    </Button>
  );
}

export function MemoryMatch({
  items,
  save,
  insert,
  busy,
}: {
  items: LibraryItem[];
  save: (s: string) => void;
  insert: (v: LibraryItem) => void;
  busy: boolean;
}) {
  const w = useActiveChat();
  const { project, appendDraft } = useStudio()!;
  const draft = useDraftText(w?.projectPage ? "" : w?.draft ?? "").trim();
  const candidate = preference(draft);
  const snapshot = JSON.stringify([project, items.map((i) => [i.id, i.revision, i.paused])]);
  const search = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: ({ query }: { query: string; snapshot: string }) =>
      relatedMemories(project, Array.from(query).slice(0, 2000).join("")),
  });
  if (!draft || !appendDraft) return null;
  const active = items.filter((v) => !v.paused);
  const current = search.variables?.query === draft && search.variables.snapshot === snapshot;
  const result = current ? search.data : undefined;
  const related = result?.ids.flatMap((id) => active.filter((v) => v.id === id)) ?? [];
  if (!candidate && !active.length) return null;
  return (
    <section className="space-y-2 rounded-2xl border border-primary/20 bg-primary/5 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles size={15} className="text-primary" />
        <strong className="mr-auto">From your draft</strong>
        {!!active.length && (
          <Button
            size="xs"
            variant="outline"
            disabled={busy || search.isPending}
            onClick={() => search.mutate({ query: draft, snapshot })}
          >
            {search.isPending ? "Checking locally…" : "Find related"}
          </Button>
        )}
      </div>
      {candidate && !items.some((i) => i.body.trim().toLowerCase() === candidate.toLowerCase()) && (
        <div className="flex gap-2 items-center">
          <span className="line-clamp-2 flex-1">{candidate}</span>
          <Button variant="ghost" size="xs" disabled={busy} onClick={() => save(candidate)}>
            Review & save
          </Button>
        </div>
      )}
      {result && (
        <p className="text-muted-foreground">
          {result.model
            ? "Local embeddings · " + result.model
            : "Local keywords · Embeddings unavailable"}{" "}
          · Up to 64 recent memories
        </p>
      )}
      {result && !related.length && <p>No close matches.</p>}
      {related.map((item) => (
        <div key={item.id} className="flex gap-2 items-center border-t pt-2">
          <span className="flex-1 min-w-0">
            <strong>
              {item.title} · {item.project_id ? "Project" : "Personal"}
            </strong>
            <span className="block whitespace-pre-wrap break-words mt-1">{item.body}</span>
          </span>
          <Button
            variant="outline"
            size="xs"
            disabled={busy || draft.includes(memoryText(item).trim())}
            onClick={() => insert(item)}
          >
            {draft.includes(memoryText(item).trim()) ? "In draft" : "Use memory"}
          </Button>
        </div>
      ))}
      {current && search.isError && <p role="alert">Could not check memories. Try again.</p>}
    </section>
  );
}
