import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppWindow, Trash2, X } from "lucide-react";
import { visualStorage } from "@/api/visual-storage";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { useConfirmation } from "@/components/ui/use-confirmation";
import { Button } from "@/components/ui/button";
import { prepareVisual } from "@/lib/chat/visual-runtime";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { StudioContext } from "./StudioContext";
import { AnswerToolsContext } from "../chat/AnswerActions";
import { VisualBoard } from "./VisualReply";
import type { UseQueryResult } from "@tanstack/react-query";
import type { SavedVisual } from "@cove/api-contract";
import { restoreFrame } from "./visual-restore";

export default function VisualApps({
  list,
  items,
}: {
  list: UseQueryResult<SavedVisual[]>;
  items: SavedVisual[];
}) {
  const active = useWorkspaceActive();

  const [id, pick] = useState("");
  const [dirty, edited] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!dirty) return;
    function protect(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);
  const { ask, dialog } = useConfirmation();
  const current = useQuery({
    queryKey: ["local-visual-app", id],
    queryFn: ({ signal }) => visualStorage.read(id, true, signal),
    enabled: !!id && active,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const item = current.data;
  const prepared = useMemo(() => item?.visual && prepareVisual(item.visual), [item]);
  const frame = prepared && restoreFrame(item?.state, prepared);
  async function close() {
    if (
      dirty &&
      !(await ask({
        title: "Discard app changes?",
        description: "Your last saved progress will be kept.",
        confirmLabel: "Discard",
        destructive: true,
      }))
    )
      return;
    pick("");
    edited(false);
  }
  if (list.isError && !id)
    return (
      <Button variant="ghost" size="sm" onClick={() => void list.refetch()}>
        Retry loading saved visuals
      </Button>
    );
  if (!items.length && !id) return null;
  return (
    <section className="my-5 space-y-3" aria-label="Saved visual apps">
      <h2 className="text-sm font-semibold">Saved from chat</h2>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,300px),1fr))" }}
      >
        {items.map((v) => (
          <div
            key={v.id}
            className="flex items-center gap-2 rounded-2xl border bg-gradient-to-br from-primary/[.06] to-card p-3"
          >
            <Button
              variant="plain"
              size="none"
              aria-label={"Open " + v.title}
              className="min-w-0 flex-1 gap-3 text-left"
              onClick={() => pick(v.id)}
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
                <AppWindow className="size-6" />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="line-clamp-2 text-wrap text-sm [overflow-wrap:anywhere]">
                  {v.title}
                </strong>
                <span className="block text-xs font-normal text-muted-foreground">
                  Local visual · {new Date(v.updated_at).toLocaleDateString("en-US")}
                </span>
              </span>
            </Button>
            <Button
              aria-label={"Delete " + v.title}
              size="icon-sm"
              variant="ghost"
              onClick={async () => {
                if (
                  !(await ask({
                    title: "Delete this app?",
                    description:
                      "This removes " +
                      v.title +
                      " and its saved progress. The original chat is unchanged.",
                    confirmLabel: "Delete app",
                    destructive: true,
                  }))
                )
                  return;
                setError("");
                try {
                  await visualStorage.delete(v.id, true, v.revision);
                } catch {
                  setError("Could not delete that copy. Review the refreshed list.");
                }
                await list.refetch();
              }}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
      {id && (
        <Dialog
          open
          layer="app"
          className="fixed inset-0 grid place-items-center p-3"
          onClose={() => void close()}
        >
          <DialogOverlay />
          <DialogContent className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl">
            <div className="flex items-center gap-2 border-b bg-muted/40 px-5 py-3">
              <AppWindow className="size-5 text-primary" />
              <DialogTitle className="min-w-0 flex-1 truncate font-semibold">
                {item?.title ?? "Saved visual"}
              </DialogTitle>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close saved app"
                onClick={() => void close()}
              >
                <X />
              </Button>
            </div>
            <div className="min-w-0 overflow-auto p-4 sm:p-6">
              {item?.visual && prepared ? (
                <StudioContext.Provider value={undefined}>
                  <AnswerToolsContext.Provider value={undefined}>
                    {!frame && (
                      <p role="alert" className="mb-3 text-sm">
                        Saved progress is incompatible. Showing original values. Save progress to
                        replace the stored values.
                      </p>
                    )}
                    <VisualBoard
                      key={item.id}
                      app
                      root={item.visual}
                      stored={item}
                      prepared={prepared}
                      initial={frame}
                      onDirty={edited}
                      source={{ messageId: "", conversationId: "", body: "" }}
                    />
                  </AnswerToolsContext.Provider>
                </StudioContext.Provider>
              ) : (
                <p role="status">
                  {current.isPending ? "Opening app…" : "Could not open this saved layout."}
                </p>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
      {dialog}
    </section>
  );
}
