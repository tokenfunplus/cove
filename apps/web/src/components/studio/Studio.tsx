import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ContextType, type ReactNode } from "react";
import { useCommittedEvent } from "@/hooks/use-committed-event";
import { X } from "lucide-react";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { ActiveChat, StudioContext, type StudioOptions, type StudioPane } from "./StudioContext";
import { useArenaState, ArenaContext } from "./ArenaState";
import { lazyPanel } from "@/components/ui/lazy-panel";
import type { EditorState, OpenCanvas } from "./LibraryPanel";
import { StudioHeading, StudioNavigation } from "./StudioNavigation";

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

const Ranking = lazy(() => import("./Arena").then(m => ({default: m.Ranking})));
const RecentWork = lazyPanel("recent work", async () => (await import("./RecentWork")).RecentWork);
const QuickSearch = lazy(() => import("./QuickSearch"));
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
  const dialog = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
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
        e.key.toLowerCase() !== "k"
      )
        return;
      // Other dialogs own their shortcuts. Leaving Temporary would erase its transcript.
      if (discard || panel?.pane === "temporary") return;
      if (
        document.querySelector('[role="dialog"],[aria-modal="true"]') &&
        (!(e.target instanceof Node) || !dialog.current?.contains(e.target))
      )
        return;
      e.preventDefault();
      if (searchInput.current) searchInput.current.focus();
      else openEvent("search");
    }
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [active, discard, openEvent, panel?.pane]);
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
              className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4"
            >
              <DialogOverlay />
              <DialogContent
                ref={dialog}
                className="flex h-[min(90dvh,740px)] w-full max-w-[840px] flex-col overflow-hidden rounded-[20px] sm:h-[min(90dvh,620px)] sm:flex-row"
              >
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
                <StudioNavigation current={panel.pane} disabled={editor === "pending"} onSelect={open} />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="absolute top-2.5 right-2 z-10 text-muted-foreground sm:right-3"
                  disabled={editor === "pending"}
                  aria-label="Close Studio"
                  onClick={close}
                >
                  <X />
                </Button>
                <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 px-3.5 py-4 sm:p-5 md:px-7 md:pb-6 [@media(max-height:540px)]:sm:pr-12">
                  <StudioHeading current={panel.pane} />
                  <Suspense fallback={<p role="status">Opening tool…</p>}>
                    {panel.pane === "search" ? (
                      <QuickSearch w={w} close={close} inputRef={searchInput} />
                    ) : panel.pane === "recent" ? (
                      <RecentWork close={close} />
                    ) : panel.pane === "insights" ? (
                      <Insights />
                    ) : panel.pane === "branches" ? (
                      <Branches close={close} key={w.conversationView?.id} />
                    ) : panel.pane === "arena" ? (
                      <Ranking byTask={panel.byTask} />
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
                        itemId={panel.itemId}
                        selection={panel.selection}
                        origin={panel.origin}
                        openCanvas={openCanvas}
                        close={close}
                      />
                    )}
                  </Suspense>
                </div>
              </DialogContent>
            </Dialog>
          )}
        </ArenaContext.Provider>
      </ActiveChat.Provider>
    </StudioContext.Provider>
  );
}
