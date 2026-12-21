import { useEffect, useState } from "react";
import type { BrowserApp } from "@/api/browser-apps";
import { BrowserAppFrame } from "@/components/browserapps/BrowserAppFrame";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import type { Values } from "./fields";
import { targets } from "./task-capabilities";
import type { ComponentProps } from "react";

type Approval = NonNullable<ComponentProps<typeof BrowserAppFrame>["reviewedAction"]>;

// Created by the Save button, not by mounting a frame. Registration, focus
// changes and React remounts must never replay the same approval.
export function approveReceipt(fields: Values, finish: (message?: string) => void): Approval {
  let state: "waiting" | "running" | "closed" = "waiting";
  function complete(message?: string) {
    if (state === "closed") return;
    state = "closed";
    finish(message);
  }
  const snapshot = { ...fields };
  return {
    name: targets.receipt.action,
    cancel: () => complete(),
    async start(invoke) {
      if (state !== "waiting") return;
      state = "running";
      try {
        const result = await invoke(snapshot, () => state === "running");
        complete(result.text || "Action completed.");
      } catch {
        complete();
      }
    },
  };
}

export function ReceiptSave({ app, approval }: { app: BrowserApp; approval: Approval }) {
  const [started] = useState(Date.now);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) approval.cancel();
    };
    const timeout = window.setTimeout(approval.cancel, Math.max(0, started + 40000 - Date.now()));
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", approval.cancel);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", approval.cancel);
    };
  }, [approval, started]);
  return (
    <Dialog
      open
      label="Saving expense"
      onClose={approval.cancel}
      className="fixed inset-0 z-80 flex items-center justify-center p-3"
    >
      <DialogOverlay />
      <DialogContent className="flex max-h-full w-full max-w-lg flex-col gap-3 overflow-y-auto p-4 text-sm [&_.browser-app-frame]:!h-auto [&_.browser-app-frame]:!min-h-0 [&_iframe]:!min-h-64 [&_iframe]:!w-full">
        <p role="status" className="break-words font-medium">
          Saving expense in {app.name}…
        </p>
        <BrowserAppFrame
          app={app}
          surface="panel"
          reviewedAction={approval}
          attach={() => {
            throw Error("Use the chat panel to add app context.");
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
