import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Bookmark, BookmarkPlus, LayoutGrid, SlidersHorizontal, Wrench, X } from "lucide-react";
import type { InlineSuggestions as Results } from "@cove/api-contract";
import { localSuggestions } from "@/api/local-suggestions";
import { Button } from "@/components/ui/button";
import { useSuggestionPreferences } from "@/lib/suggestion-preferences";
import { useWorkspaceActive } from "@/lib/workspace-active";

function subscribeVisibility(refresh: () => void) {
  document.addEventListener("visibilitychange", refresh);
  return () => document.removeEventListener("visibilitychange", refresh);
}

function eligible(text: string) {
  // Do not submit a partial draft or compete with explicit mentions and commands.
  if (text.length > 1024 || Array.from(text).length > 512) return false;
  const trimmed = text.trim();
  return Array.from(trimmed).length >= 2 && !/(?:^|\s)@|^`|^\/|```/.test(trimmed);
}

type Scope = { draft: string; conversationId: string; projectId?: string };

export function useInlineSuggestions({ draft, conversationId, projectId }: Scope, paused: boolean) {
  const active = useWorkspaceActive();
  const visible = useSyncExternalStore(subscribeVisibility, () => !document.hidden);
  const { automatic, extraction, revision } = useSuggestionPreferences();
  const [dismissed, setDismissed] = useState(false);
  const [ignored, setIgnored] = useState<string[]>([]);
  const enabled = !paused && !dismissed && active && visible && (automatic || extraction);
  const request = useMemo(() => enabled && eligible(draft)
    ? { draft, conversationId, projectId, automatic, extraction, revision }
    : undefined, [enabled, draft, conversationId, projectId, automatic, extraction, revision]);
  const [reply, setReply] = useState<{ request: typeof request; data?: Results }>();

  useEffect(() => {
    setDismissed(false);
  }, [conversationId, projectId]);
  useEffect(() => {
    // Dismiss for the entire message, including edits and IME commits.
    if (!draft.trim()) setDismissed(false);
    setIgnored(previous => previous.length ? [] : previous);
  }, [draft, conversationId, projectId]);

  useEffect(() => {
    setReply(undefined);
    if (!request) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const { conversationId, projectId, draft, automatic, extraction } = request;
      try {
        const data = await localSuggestions.inline(conversationId, projectId, draft, automatic, extraction, controller.signal);
        if (!controller.signal.aborted) setReply({ request, data });
      } catch {
        // Allow local task rules to proceed if the service is unavailable.
        if (!controller.signal.aborted) setReply({ request });
      }
    }, 400);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  const data = request && reply?.request === request ? reply.data : undefined;
  return {
    data,
    pending: !!request && reply?.request !== request,
    proposals: extraction && data ? data.proposals.filter(text => !ignored.includes(text)) : [],
    extraction,
    ignore: (text: string) => setIgnored(previous => [...previous, text]),
    dismissed,
    dismiss: () => setDismissed(true),
  };
}

type Props = {
  featured?: boolean;
  primary?: import("react").ReactNode;
  data: Results;
  proposals: string[];
  onOpen?: (page: "matches" | "memories" | "settings") => void;
  onSkill: (id: string) => void;
  onApp?: (id: string) => void;
  onDismiss: () => void;
};

export function InlineSuggestions({ featured, primary,data, proposals, onOpen, onSkill, onApp, onDismiss }: Props) {
  const matches = data.matches.filter(item => item.kind === "skill" || onApp);
  if (!primary && !matches.length && !data.memory_count && !proposals.length) return null;

  return (
    <div role="group" aria-label="Suggestions on this Mac" className={featured
      ? "relative mb-2 flex min-w-0 items-start gap-1 rounded-xl border border-primary/15 bg-primary/5 p-2.5 text-foreground"
      : "mb-1.5 flex min-w-0 items-start gap-1"}>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1">
        {primary}
        {matches.map(({ kind, id, name }) => {
          const Icon = kind === "app" ? LayoutGrid : Wrench;
          return (
            <Button key={kind + id} type="button" variant="outline" size="xs" className="max-w-full font-medium"
              aria-label={`Open suggested ${kind === "app" ? "app" : "tool"}: ${name}`}
              onClick={() => kind === "app" ? onApp?.(id) : onSkill(id)}>
              <Icon aria-hidden="true" className="text-primary" />
              <span className="max-w-44 truncate">{name}</span>
            </Button>
          );
        })}
        {onOpen && data.memory_count > 0 && (
          <Button type="button" variant="outline" size="xs" className="font-medium" onClick={() => onOpen("matches")}>
            <Bookmark aria-hidden="true" className="text-primary" />
            {data.memory_count === 1 ? "1 memory" : `${data.memory_count} memories`}
          </Button>
        )}
        {onOpen && proposals.length > 0 && (
          <Button type="button" variant="outline" size="xs" className="font-medium" onClick={() => onOpen("memories")}>
            <BookmarkPlus aria-hidden="true" className="text-primary" />
            {proposals.length === 1 ? "Remember this?" : `Review ${proposals.length} new memories`}
          </Button>
        )}
      </div>
      <div className={featured ? "absolute top-1.5 right-1.5 flex items-center" : "contents"}>
      {onOpen && <Button type="button" variant="ghost" size="icon-xs" aria-label="Suggestion settings"
        className="text-muted-foreground" onClick={() => onOpen("settings")}>
        <SlidersHorizontal aria-hidden="true" />
      </Button>}
      <Button type="button" variant="ghost" size="icon-xs" aria-label="Dismiss suggestions"
        className="text-muted-foreground" onClick={onDismiss}>
        <X aria-hidden="true" />
      </Button>
      </div>
    </div>
  );
}
