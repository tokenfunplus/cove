import { settingsStyles } from "@/styles/settings";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { englishConversationCopy, type ApplicationCopy } from "@/messages";
import {
  Dialog,
  DialogOverlay,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { TriangleAlert } from "lucide-react";
import { useRef } from "react";

export function ConfirmationDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  confirmDisabled = false,
  destructive = false,
  busy = false,
  onCancel,
  onConfirm,
  copy = englishConversationCopy,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  confirmDisabled?: boolean;
  destructive?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  copy?: ApplicationCopy;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      layer="confirmation"
      className={cn(settingsStyles.conversationDialog, "confirmation-dialog")}
      onClose={() => { if (!busy) onCancel(); }}
      open={open}
    >
      <DialogOverlay className={settingsStyles.conversationDialog_backdrop} />
      <div className={settingsStyles.conversationDialog_viewport}>
        <DialogContent
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (destructive || confirmDisabled ? cancel : confirm).current?.focus();
          }}
          className={cn(
            settingsStyles.conversationDialog_panel,
            "confirmation-dialog__panel",
          )}
        >
          <div
            className={settingsStyles.confirmationDialog_icon}
            aria-hidden="true"
          >
            <TriangleAlert size={20} strokeWidth={1.8} />
          </div>
          <DialogTitle as="h2">{title}</DialogTitle>
          <p className="max-h-[50dvh] overflow-y-auto whitespace-pre-wrap break-words">{description}</p>
          <div className={settingsStyles.conversationDialog_actions}>
            <Button
              variant="outline"
              ref={cancel}
              disabled={busy}
              onClick={onCancel}
              type="button"
            >
              {cancelLabel ?? copy.cancel}
            </Button>
            <Button
              variant="outline"
              ref={confirm}
              disabled={busy || confirmDisabled}
              aria-busy={busy}
              className={cn(
                settingsStyles.confirmationDialog_confirm,
                destructive
                  ? "confirmation-dialog__confirm confirmation-dialog__confirm--danger"
                  : "confirmation-dialog__confirm",
              )}
              onClick={onConfirm}
              type="button"
            >
              {confirmLabel}
            </Button>
          </div>
        </DialogContent>
      </div>
    </Dialog>
  );
}
