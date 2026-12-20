import { createContext, useContext, useSyncExternalStore, type SetStateAction } from "react";
import type { GenerationBatchEvent } from "@cove/api-contract";
import { applyLiveTurnEvent, type LiveTurn } from "@/lib/chat/live-turn";

// One store per generation runtime, including independent side conversations.
// Actions always read the complete turn. Only the status snapshot drives the
// workspace, so text arriving on a target doesn't invalidate its siblings.
export function createLiveStream() {
  let turn: LiveTurn | undefined;
  let status: LiveTurn | undefined;
  const listeners = new Set<() => void>();

  function publish(next: LiveTurn | undefined, lifecycle: boolean) {
    if (next === turn) return;
    turn = next;
    if (lifecycle) status = next;
    for (const notify of listeners) notify();
  }

  return {
    get: () => turn,
    getStatus: () => status,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    set(value: SetStateAction<LiveTurn | undefined>) {
      publish(typeof value === "function" ? value(turn) : value, true);
    },
    append(events: GenerationBatchEvent[]) {
      if (!turn) return;
      let next = turn;
      for (const event of events) {
        if (event.type !== "delta" || event.batch_id !== next.batchId) continue;
        const target = next.targets?.find(t => t.targetId === event.target_id);
        if (!target || (target.generationId && target.generationId !== event.generation_id)) continue;
        if (target.phase === "failed" || target.phase === "stopped" || target.phase === "completed") continue;
        next = applyLiveTurnEvent(next, event);
      }
      // First text enables details and stop actions. Subsequent chunks are
      // read by the answer, scroll observer and any open preview only.
      const lifecycle = next.targets?.some((t, i) => {
        const old = turn?.targets?.[i];
        return old?.phase !== t.phase || old.generationId !== t.generationId ||
          !!old.assistantBody !== !!t.assistantBody;
      });
      publish(next, !!lifecycle);
    },
  };
}

export type LiveStream = ReturnType<typeof createLiveStream>;
export const LiveStreamContext = createContext<LiveStream | undefined>(undefined);
const idle = () => () => {};
const empty = () => undefined;

export function useLiveFrame(stream?: LiveStream) {
  return useSyncExternalStore(stream?.subscribe ?? idle, stream?.get ?? empty, empty);
}

export function useLiveTarget(id?: string) {
  const stream = useContext(LiveStreamContext);
  const read = () => id ? stream?.get()?.targets?.find(t => t.targetId === id) : undefined;
  return useSyncExternalStore(id && stream ? stream.subscribe : idle, read, empty);
}
