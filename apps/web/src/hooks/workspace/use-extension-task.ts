import { useLayoutEffect, useState } from "react";
import { claimExtensionTask } from "@/api/chrome-extension";
import { useWorkspaceActive } from "@/lib/workspace-active";

type Task = Awaited<ReturnType<typeof claimExtensionTask>>;

// The one-use request belongs to this visit to the chat. Keep its lifetime
// independent of the lazy review panel, which may still be downloading.
export function useExtensionTask(selectedId: string | undefined, setFeedback: (message: string) => void) {
  const active = useWorkspaceActive();
  const [request, setRequest] = useState<{ id: string; result: Promise<Task | undefined> }>();
  const [task, setTask] = useState<Task>();

  function openExtensionTask(id: string) {
    setTask(undefined);
    setRequest({ id, result: claimExtensionTask(id).catch(() => undefined) });
  }

  useLayoutEffect(() => {
    if (!request) return;
    if (!active || request.id !== selectedId) {
      setRequest(undefined);
      setTask(undefined);
      return;
    }
    let current = true;
    void request.result.then(result => {
      if (!current) return;
      if (result) setTask(result);
      else {
        setRequest(undefined);
        setFeedback("Open the task again from Ask Cove in Chrome.");
      }
    });
    return () => { current = false; };
  }, [request, active, selectedId, setFeedback]);

  return {
    extensionTask: active && task?.conversationId === selectedId ? task : undefined,
    openExtensionTask,
    closeExtensionTask() {
      setRequest(undefined);
      setTask(undefined);
    },
  };
}
