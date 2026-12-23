import { lazy, Suspense, type ContextType } from "react";
import { useCommittedEvent } from "@/hooks/use-committed-event";
import { useRef, useEffect, useMemo, useState, type ReactNode } from "react";
import { workspaceStyles } from "@/styles/workspace";
import { cn } from "@/lib/utils";
import { GalleryVerticalEnd, X } from "lucide-react";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { ActiveChat, StudioContext, type StudioOptions, type StudioPane } from "./StudioContext";
import { useArenaState, ArenaContext } from "./ArenaState";
import { lazyPanel } from "@/components/ui/lazy-panel";
import type { EditorState, OpenCanvas } from "./LibraryPanel";

import { panes } from "./studio-panes";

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
              <DialogContent className="flex max-h-[min(88dvh,720px)] min-h-[min(400px,80dvh)] [@media(max-height:540px)]:max-h-[96dvh] [@media(max-height:540px)]:gap-2 w-full max-w-[680px] flex-col gap-4 overflow-hidden rounded-3xl p-5 max-sm:p-3">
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
                  <DialogTitle className={workspaceStyles.panelTitle}>Cove Studio</DialogTitle>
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
                  className={cn(workspaceStyles.segmentedTabs, "grid grid-cols-5 max-sm:gap-0.5")}
                >
                  {panes.map(([pane, title, Icon]) => (
                    <Button
                      className={cn(workspaceStyles.segmentedTab, "h-auto px-0 py-2.5 max-sm:flex-col max-sm:gap-1 max-sm:text-[11px] max-[360px]:text-[10px]")}
                      variant="ghost"
                      key={pane}
                      disabled={editor === "pending"}
                      aria-pressed={panel.pane === pane}
                      onClick={() => {
                        if (panel.pane !== pane) open(pane);
                      }}
                    >
                      <Icon aria-hidden="true" />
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
