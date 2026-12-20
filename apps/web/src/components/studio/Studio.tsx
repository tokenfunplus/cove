import { lazy, Suspense, type ContextType } from "react";
import { useCommittedEvent } from "@/hooks/use-committed-event";
import { ChartNoAxesCombined, GitFork } from "lucide-react";
import { useRef, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bookmark,
  Folder,
  GalleryVerticalEnd,
  MessageCircle,
  Search,
  NotebookPen,
  Shield,
  SquarePen,
  Trophy,
  X,
} from "lucide-react";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { getProjects, projectKeys } from "@/api/projects";
import { useConversationSearch } from "@/api/hooks/useConversationSearch";
import { highlightPrefix, readHighlights } from "@/lib/chat/answer-highlights";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import {
  ActiveChat,
  StudioContext,
  useStudio,
  type StudioOptions,
  type StudioPane,
} from "./StudioContext";
import { useArenaState, ArenaContext, Ranking } from "./Arena";
import { lazyPanel } from "@/components/ui/lazy-panel";
import type { EditorState, OpenCanvas } from "./LibraryPanel";

const LibraryPanel = lazyPanel(
  "library",
  async () => (await import("./LibraryPanel")).LibraryPanel,
);
const TemporaryChat = lazyPanel(
  "temporary chat",
  async () => (await import("./TemporaryChat")).TemporaryChat,
);
const Branches = lazy(() => import("./Branches").then((m) => ({ default: m.Branches })));
const Insights = lazy(() => import("./Insights").then((m) => ({ default: m.Insights })));

const panes = [
  ["search", "Search", Search],
  ["canvas", "Canvas", SquarePen],
  ["memory", "Memory", NotebookPen],
  ["arena", "Arena", Trophy],
  ["temporary", "Temporary", Shield],
] as const;
export function Studio({
  workspace: w,
  appendDraft,
  children,
}: {
  workspace: ChatWorkspace;
  appendDraft?: (text: string) => void;
  children: ReactNode;
}) {
  const active = useWorkspaceActive();
  const app = useAppWorkspace();
  const branchEditor = useRef<((conversation: string, batch: string) => void) | undefined>(
    undefined,
  );
  const arena = useArenaState();
  const [panel, setPanel] = useState<{ pane: StudioPane } & StudioOptions>();
  const activeProject = w.projectPage
    ? (w.projectPage.projectId ?? "")
    : (w.conversationView?.project_id ?? "");
  // A canvas opened from a project can outlive the project page underneath it.
  const project = panel?.pane === "canvas" ? (panel.canvasProject ?? activeProject) : activeProject;
  const [editor, setEditor] = useState<EditorState>();
  const [discard, setDiscard] = useState<{ next: typeof panel }>();
  function navigate(next?: typeof panel) {
    if (editor === "pending") return;
    if (editor === "dirty") setDiscard({ next });
    else setPanel(next);
  }
  const close = () => navigate();
  const open = (pane: StudioPane, options?: StudioOptions) => navigate({ pane, ...options });
  const openEvent = useCommittedEvent(open);
  const appendEvent = useCommittedEvent((text: string) => appendDraft?.(text));
  const canAppend = !!appendDraft && !w.projectPage;
  const context = useMemo<ContextType<typeof StudioContext>>(
    () => ({
      branchEditor,
      project,
      open: openEvent,
      appendDraft: canAppend ? appendEvent : undefined,
    }),
    [project, openEvent, canAppend, appendEvent],
  );
  const tools = w.answerTools;
  const busy =
    w.isSending || w.isNavigating || w.isClearingChatData || tools.busy || tools.externalBusy;
  const openCanvas: OpenCanvas | undefined =
    busy || w.conversationView?.debate_id
      ? undefined
      : (body, item) => {
          app?.close();
          w.setProjectPage(undefined);
          tools.openEditor({
            messageId: crypto.randomUUID(),
            conversationId: "",
            saveProjectId: project,
            body: item?.body ?? "",
            initialBody: body,
            canvas: item,
          });
          close();
        };
  useEffect(() => {
    if (!active) {
      setDiscard(undefined);
      setPanel(undefined);
      return;
    }
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.shiftKey ||
        (!e.metaKey && !e.ctrlKey) ||
        e.key.toLowerCase() !== "k" ||
        document.querySelector('[role="dialog"],[aria-modal="true"]')
      )
        return;
      e.preventDefault();
      setPanel({ pane: "search" });
    }
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [active]);
  useEffect(() => {
    if (w.isClearingChatData) close();
  }, [w.isClearingChatData]);
  return (
    <StudioContext.Provider value={context}>
      <ActiveChat.Provider value={w}>
        <ArenaContext.Provider value={arena}>
          {children}
          {panel && (
            <Dialog
              open
              onClose={close}
              className="fixed inset-0 z-50 flex items-center justify-center p-3"
            >
              <DialogOverlay />
              <DialogContent className="flex max-h-[min(88dvh,720px)] min-h-[min(400px,80dvh)] [@media(max-height:540px)]:max-h-[96dvh] [@media(max-height:540px)]:gap-2 w-full max-w-[630px] flex-col gap-4 overflow-hidden rounded-3xl p-5 max-sm:p-3">
                {discard && (
                  <Dialog
                    open
                    layer="confirmation"
                    label="Discard memory edits?"
                    onClose={() => setDiscard(undefined)}
                    className="fixed inset-0 flex items-center justify-center p-3"
                  >
                    <DialogOverlay />
                    <DialogContent className="w-full max-w-sm space-y-4 rounded-2xl p-5">
                      <DialogTitle>Discard memory edits?</DialogTitle>
                      <p className="text-sm text-muted-foreground">
                        Your changes have not been saved.
                      </p>
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button variant="outline" onClick={() => setDiscard(undefined)}>
                          Keep editing
                        </Button>
                        <Button
                          variant="destructive"
                          onClick={() => {
                            setPanel(discard.next);
                            setDiscard(undefined);
                          }}
                        >
                          Discard changes
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                )}
                <header className="flex items-center gap-2">
                  <GalleryVerticalEnd size={19} className="text-primary" />
                  <DialogTitle className="text-base">Cove Studio</DialogTitle>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="ml-auto"
                    disabled={editor === "pending"}
                    aria-label="Close Studio"
                    onClick={close}
                  >
                    <X />
                  </Button>
                </header>
                <div
                  role="group"
                  aria-label="Studio tools"
                  className="grid grid-cols-5 gap-0.5 rounded-2xl bg-muted/70 p-1"
                >
                  {panes.map(([pane, title, Icon]) => (
                    <Button
                      className="h-auto min-w-0 flex-col gap-1 rounded-xl px-0 py-2 text-xs max-sm:text-[11px] max-[360px]:text-[10px]"
                      variant={panel.pane === pane ? "outline" : "ghost"}
                      key={pane}
                      disabled={editor === "pending"}
                      aria-pressed={panel.pane === pane}
                      onClick={() => {
                        if (panel.pane !== pane) open(pane);
                      }}
                    >
                      <Icon className={panel.pane === pane ? "text-primary" : ""} />
                      {title}
                    </Button>
                  ))}
                </div>
                <Suspense fallback={<p role="status">Opening tool…</p>}>
                  {panel.pane === "search" ? (
                    <QuickSearch w={w} close={close} />
                  ) : panel.pane === "insights" ? (
                    <Insights />
                  ) : panel.pane === "branches" ? (
                    <Branches close={close} key={w.conversationView?.id} />
                  ) : panel.pane === "arena" ? (
                    <Ranking />
                  ) : panel.pane === "temporary" ? (
                    <TemporaryChat
                      discover={() => {
                        close();
                        w.setSettingsEntry("local-models");
                      }}
                    />
                  ) : (
                    <LibraryPanel
                      kind={panel.pane}
                      key={JSON.stringify([panel.pane, project, w.conversationView?.id])}
                      onEditorChange={setEditor}
                      onDeleted={tools.detachCanvas}
                      selection={panel.selection}
                      origin={panel.origin}
                      openCanvas={openCanvas}
                      close={close}
                    />
                  )}
                </Suspense>
              </DialogContent>
            </Dialog>
          )}
        </ArenaContext.Provider>
      </ActiveChat.Provider>
    </StudioContext.Provider>
  );
}

function QuickSearch({ w, close }: { w: ChatWorkspace; close: () => void }) {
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
      <div className="flex gap-2">
        <Input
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
        <div className="flex gap-2">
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
        <p className="mb-1 px-3 py-1 text-xs font-medium text-muted-foreground">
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
