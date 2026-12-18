import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AppWindow, Bookmark, BookmarkCheck, Trash2 } from "lucide-react";
import type { SavedVisual } from "@cove/api-contract";
import { visualStorage, appListKey } from "@/api/visual-storage";
import { LocalServiceError } from "@/api/client";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { useConfirmation } from "@/components/ui/use-confirmation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Frame } from "./use-visual-state";

export function VisualSave({
  frame,
  app,
  record,
  title,
  dirty,
  clean,
}: {
  frame: Frame;
  app: boolean;
  record: SavedVisual;
  title: string;
  dirty: boolean;
  clean: (record: SavedVisual) => void;
}) {
  const client = useQueryClient();
  const [name, rename] = useState(title.slice(0, 100));
  const [open, show] = useState(false);
  const [saving, wait] = useState(false);
  const [feedback, note] = useState("");
  const [issue, fail] = useState("");
  const { ask, dialog } = useConfirmation();
  async function act(kind: "app" | "save" | "forget") {
    if (saving) return;
    if (
      kind === "forget" &&
      !(await ask({
        title: "Forget saved state?",
        description:
          "This removes the saved values and pinned scenarios for this reply. Your current view stays open.",
        confirmLabel: "Forget state",
        destructive: true,
      }))
    )
      return;
    wait(true);
    note("");
    fail("");
    try {
      if (kind === "app") {
        await visualStorage.create(record.id, name.trim(), frame);
        void client.invalidateQueries({ queryKey: appListKey });
        note("Saved in Mini Apps on this Mac.");
        show(false);
      } else if (kind === "save") {
        const next = await visualStorage.save(record.id, app, record.revision, frame);
        const saved = {
          ...record,
          revision: next.revision,
          state: frame,
          updated_at: next.updated_at,
        };
        if (!app) client.setQueryData(["visual-state", record.id], saved);
        clean(saved);
        if (app) void client.invalidateQueries({ queryKey: appListKey });
      } else {
        await visualStorage.delete(record.id, false, record.revision);
        const cleared = { ...record, revision: 0, state: undefined };
        client.setQueryData(["visual-state", record.id], cleared);
        clean(cleared);
        note("Saved state removed.");
      }
    } catch (e) {
      fail(e instanceof LocalServiceError ? e.message : "Could not save these changes. Try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="xs"
          variant="ghost"
          disabled={saving || (!!record.revision && !dirty)}
          onClick={() => void act("save")}
        >
          {record.revision && !dirty ? <BookmarkCheck /> : <Bookmark />}
          {app ? "Save progress" : record.revision ? "Update saved state" : "Save state"}
        </Button>
        {!app && record.revision > 0 && (
          <Button
            disabled={saving}
            aria-label="Forget saved state"
            title="Forget saved state"
            size="icon-xs"
            variant="ghost"
            onClick={() => void act("forget")}
          >
            <Trash2 />
          </Button>
        )}
        {!app && (
          <Button
            size="xs"
            variant="ghost"
            disabled={saving}
            onClick={() => {
              fail("");
              show(true);
            }}
          >
            <AppWindow />
            Save as Mini App
          </Button>
        )}
      </div>
      {feedback && <span role="status">{feedback}</span>}
      {issue && !open && (
        <span className="text-destructive" role="alert">
          {issue}
        </span>
      )}
      {open && (
        <Dialog
          open
          layer="study"
          onClose={() => {
            if (!saving) show(false);
          }}
          className="fixed inset-0 grid place-items-center p-4"
        >
          <DialogOverlay />
          <DialogContent className="w-full max-w-sm space-y-4 rounded-2xl p-5">
            <DialogTitle className="flex items-center gap-2 font-semibold">
              <AppWindow className="size-5 text-primary" />
              Save as Mini App
            </DialogTitle>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Keep a separate copy of this layout, current values and pinned scenarios on this Mac.
              It stays in Mini Apps if you delete the chat.
            </p>
            <label className="grid gap-1.5 text-sm font-medium">
              App name
              <Input maxLength={100} value={name} onChange={(e) => rename(e.target.value)} />
            </label>
            {issue && (
              <p role="alert" className="text-sm text-destructive">
                {issue}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" disabled={saving} onClick={() => show(false)}>
                Cancel
              </Button>
              <Button disabled={!name.trim() || saving} onClick={() => void act("app")}>
                Save app
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {dialog}
    </>
  );
}
