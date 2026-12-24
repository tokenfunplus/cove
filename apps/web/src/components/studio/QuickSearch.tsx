import { Bookmark, CornerDownLeft, Folder, GalleryVerticalEnd, MessageCircle, Search } from "lucide-react";
import { useMemo, useState, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { getProjects, projectKeys } from "@/api/projects";
import { useConversationSearch } from "@/api/hooks/useConversationSearch";
import { highlightPrefix, readHighlights } from "@/lib/chat/answer-highlights";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStudio, type StudioPane } from "./StudioContext";
import { panes } from "./studio-panes";

// Enter opens the first match. Keep the original action priority across navigation layouts.
const priority: Partial<Record<StudioPane, number>> = { insights: 0, branches: 1 };
const searchTools = panes
  .filter(([pane]) => pane !== "search")
  .sort(([a], [b]) => (priority[a] ?? 2) - (priority[b] ?? 2));

export default function QuickSearch({
  w, close, inputRef,
}: {
  w: ChatWorkspace;
  close: () => void;
  inputRef: Ref<HTMLInputElement>;
}) {
  const [text, change] = useState("");
  const [saved, onlySaved] = useState(false);
  const studio = useStudio()!;
  const query = text.trim().toLowerCase();
  const search = useConversationSearch(text, w.showingArchived, w.connection === "ready");
  const projects = useQuery({ queryKey: projectKeys, queryFn: getProjects, retry: false });
  const names = new Map((projects.data ?? []).map((p) => [p.id, p.name]));
  const highlights = useMemo(() => {
    const result = new Map<string, string>();
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(highlightPrefix)) continue;
        const first = readHighlights(key)?.[0];
        if (first) result.set(key.slice(highlightPrefix.length), first.id);
      }
    } catch {
      /* The library remains searchable if local references are unavailable. */
    }
    return result;
  }, []);
  const results = (query ? search.results : w.conversations).filter(
    (c) => !saved || highlights.has(c.id),
  );
  const matchingProjects = !saved && query
    ? projects.data?.filter((p) => p.name.toLowerCase().includes(query)) ?? []
    : [];
  const actions = [
    ...searchTools.map(([pane, title, icon]) => ({ title, icon, run: () => studio.open(pane) })),
    {
      title: "New chat",
      icon: MessageCircle,
      run: () => {
        close();
        void w.handleCreateConversation();
      },
    },
    {
      title: w.focusMode ? "Exit focus mode" : "Focus mode",
      icon: GalleryVerticalEnd,
      run: () => {
        close();
        if (w.focusMode) w.exitFocusMode();
        else w.enterFocusMode();
      },
    },
  ].filter((a) => a.title.toLowerCase().includes(query));
  const row =
    "flex w-full min-w-0 items-center gap-3 rounded-lg px-2.5 py-2.5 text-left text-[13px] hover:bg-muted focus-visible:bg-accent focus-visible:ring-inset [&>svg]:size-4 [&>svg]:text-muted-foreground";
  const heading = "px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.065em] text-muted-foreground first:pt-1";
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-3"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        const elements = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>("input,button:not(:disabled)"),
        );
        const index = elements.indexOf(document.activeElement as HTMLElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          elements[
            (index + (e.key === "ArrowDown" ? 1 : -1) + elements.length) % elements.length
          ]?.focus();
        }
        if (e.key === "Enter" && index === 0) {
          e.preventDefault();
          e.currentTarget.querySelector<HTMLButtonElement>("[data-result]")?.click();
        }
      }}
    >
      <div className="relative flex gap-2 max-[360px]:[&_button]:px-2">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          className="h-10 bg-popover pl-10 text-[13px] focus-visible:ring-2"
          autoFocus
          aria-label="Search Cove"
          placeholder="Find chats, projects or actions…"
          value={text}
          maxLength={256}
          onChange={(e) => change(e.target.value)}
        />
        <Button
          variant={saved ? "secondary" : "outline"}
          aria-pressed={saved}
          onClick={() => onlySaved(!saved)}
        >
          <Bookmark />
          Saved
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {!saved && query && actions.length > 0 && <p className={heading}>Actions</p>}
        {!saved &&
          query &&
          actions.map(({ title, icon: Icon, run }) => (
            <Button
              variant="plain"
              size="none"
              type="button"
              key={title}
              className={row}
              data-result
              onClick={run}
            >
              <Icon />
              {title}
            </Button>
          ))}
        {matchingProjects.length > 0 && <p className={heading}>Projects</p>}
        {matchingProjects.map((p) => (
          <Button
            variant="plain"
            size="none"
            type="button"
            className={row}
            key={p.id}
            data-result
            onClick={() => {
              close();
              w.handleOpenProject(p.id);
            }}
          >
            <Folder />
            <span className="truncate">{p.name}</span>
          </Button>
        ))}
        <p className={heading}>
          {saved ? "Chats with highlights" : w.showingArchived ? "Archived chats" : "Recent chats"}{" "}
          · All projects
        </p>
        {query && search.pending ? (
          <p role="status" className="p-3 text-sm">
            Searching…
          </p>
        ) : query && search.failed ? (
          <p role="alert">Search unavailable.</p>
        ) : !results.length ? (
          <p className="p-3 text-sm text-muted-foreground">
            {query ? "No matching chats" : saved ? "No chats with highlights yet." : "No chats here yet."}
          </p>
        ) : (
          (saved ? results : results.slice(0, 50)).map((c) => (
            <Button
              variant="plain"
              size="none"
              type="button"
              className={row}
              key={c.id}
              data-result
              disabled={w.isNavigating}
              onClick={() => {
                close();
                void w.handleSelectConversation(
                  c.id,
                  "message_id" in c && typeof c.message_id === "string"
                    ? c.message_id
                    : saved
                      ? highlights.get(c.id)
                      : undefined,
                );
              }}
            >
              {highlights.has(c.id) ? <Bookmark /> : <MessageCircle />}
              <span className="min-w-0 flex-1 truncate">
                {c.title}
                {"excerpt" in c && typeof c.excerpt === "string" && (
                  <span className="block truncate text-xs text-muted-foreground">{c.excerpt}</span>
                )}
              </span>
              {c.project_id && (
                <span className="max-w-[36%] truncate text-xs text-muted-foreground">
                  {names.get(c.project_id) ?? "Project"}
                </span>
              )}
            </Button>
          ))
        )}
      </div>
      <div className="hidden items-center gap-1.5 border-t border-border px-2 pt-3 text-xs text-muted-foreground sm:flex [@media(max-height:540px)]:hidden">
        <kbd>↑ ↓</kbd> Navigate <CornerDownLeft className="ml-3 size-3.5" aria-hidden="true" /> Open
        <kbd className="ml-auto">Esc</kbd> Close
      </div>
    </div>
  );
}
