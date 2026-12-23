import { ChartNoAxesCombined, GitFork, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bookmark, Folder, GalleryVerticalEnd, MessageCircle } from "lucide-react";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { getProjects, projectKeys } from "@/api/projects";
import { useConversationSearch } from "@/api/hooks/useConversationSearch";
import { highlightPrefix, readHighlights } from "@/lib/chat/answer-highlights";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStudio } from "./StudioContext";

import { panes } from "./studio-panes";

export default function QuickSearch({ w, close }: { w: ChatWorkspace; close: () => void }) {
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
  const actions = [
    { title: "Insights", icon: ChartNoAxesCombined, run: () => studio.open("insights") },
    { title: "Branches", icon: GitFork, run: () => studio.open("branches") },
    ...panes.slice(1).map(([pane, title, icon]) => ({ title, icon, run: () => studio.open(pane) })),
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
    "flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground";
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
      <div className="relative flex gap-2">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-10 rounded-xl bg-popover pl-10 focus-visible:ring-2"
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
      {!query && !saved && (
        <div className="grid grid-cols-2 gap-2 [&_button]:h-11 [&_button]:justify-start [&_button]:rounded-xl [&_button]:bg-muted/35 [&_button_svg]:text-primary">
          <Button variant="outline" size="sm" onClick={() => studio.open("branches")}>
            <GitFork /> Branches
          </Button>
          <Button variant="outline" size="sm" onClick={() => studio.open("insights")}>
            <ChartNoAxesCombined /> Insights
          </Button>
        </div>
      )}
      <div className="min-h-0 overflow-y-auto">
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
        {!saved &&
          query &&
          projects.data
            ?.filter((p) => p.name.toLowerCase().includes(query))
            .map((p) => (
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
                {p.name}
              </Button>
            ))}
        <p className="mb-1 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.065em] text-muted-foreground">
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
          <p className="p-3 text-sm text-muted-foreground">No matching chats</p>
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
    </div>
  );
}
