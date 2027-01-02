import { subscribeGenerationBatch } from "@/api";
import { useConversationCache } from "@/api/hooks/useConversations";
import { useGenerationCache } from "@/api/hooks/useGenerations";
import { type GenerationState } from "@/hooks/chat/use-generation-state";
import { type WorkspaceState } from "@/hooks/workspace/use-workspace-state";
import { type WorkspaceUi } from "@/hooks/workspace/use-workspace-ui";
import {
  applyLiveTurnEvent,
  interruptLiveTurn,
  hydrateLiveTurnBatch,
  liveTurnFromBatch,
  reconcileLiveTurn,
} from "@/lib/chat/live-turn";
import { sameAttempts, terminalBatch, type GenerationOperation } from "@/lib/chat/generation-flow";
import { isTerminalGenerationState } from "@/lib/generation";
import { type ApplicationCopy } from "@/messages";
import {
  type GenerationBatch,
  type GenerationBatchEvent,
} from "@cove/api-contract";

type Dependencies = Pick<
  GenerationState,
  | "streamingFrameRef"
  | "pendingBatchEventsRef"
  | "liveStream"
  | "setLiveTurn"
  | "setGenerationBatch"
  | "flow"
> &
  Pick<WorkspaceState, "selectedIdRef" | "setConversationView"> &
  Pick<WorkspaceUi, "setFeedback" | "showingArchived"> & {
    copy: ApplicationCopy;
  };

export function useBatchEvents({
  streamingFrameRef,
  pendingBatchEventsRef,
  liveStream,
  setLiveTurn,
  selectedIdRef,
  setGenerationBatch,
  setFeedback,
  copy,
  showingArchived,
  setConversationView,
  flow,
}: Dependencies) {
  const {
    loadConversation: getConversation,
  } = useConversationCache();
  const { loadBatch: getGenerationBatch } = useGenerationCache();

  function flushPendingBatchEvents() {
    if (streamingFrameRef.current !== undefined) {
      if (typeof cancelAnimationFrame === "function")
        cancelAnimationFrame(streamingFrameRef.current);
      else window.clearTimeout(streamingFrameRef.current);
      streamingFrameRef.current = undefined;
    }
    const events = pendingBatchEventsRef.current;
    pendingBatchEventsRef.current = [];
    if (events.length) liveStream.append(events);
  }

  function queueBatchDelta(event: GenerationBatchEvent) {
    pendingBatchEventsRef.current.push(event);
    if (streamingFrameRef.current !== undefined) return;
    const schedule =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame
        : (callback: FrameRequestCallback) => window.setTimeout(callback, 16);
    streamingFrameRef.current = schedule(() => {
      streamingFrameRef.current = undefined;
      flushPendingBatchEvents();
    });
  }

  function restoreGenerationBatch(batch: GenerationBatch, prompt?: string) {
    if (flow.current || terminalBatch(batch) || batch.conversation_id !== selectedIdRef.current) return;
    const previous = flow.read().batch;
    const resume = previous && sameAttempts(previous, batch);
    if (resume && terminalBatch(previous)) return;
    const operation = flow.begin("restore", batch.conversation_id);
    if (!operation) return;
    operation.admit(batch.id);
    // Replay is bounded. Keep the text and matching cursor together when
    // reconnecting, but start a fresh view if another window retried.
    setLiveTurn(current => ({
      ...(resume && current?.batchId === batch.id
        ? hydrateLiveTurnBatch(current, batch)
        : liveTurnFromBatch(batch.conversation_id, batch.submitted_prompt ?? prompt ?? "", batch)),
      restored: true,
    }));
    // Only observe. Another window may own the private inference transport.
    void streamGenerationBatch(operation, batch);
  }

  async function streamGenerationBatch(
    operation: GenerationOperation,
    next: GenerationBatch,
    browserRuns: Array<() => Promise<void>> = [],
  ) {
    const owns = () => flow.owns(operation, selectedIdRef.current);
    if (!owns() || !flow.run(operation, next)) return;

    let observedSnapshot: GenerationBatch | undefined;
    async function watch() {
      const cursor = operation.kind === "restore" ? liveStream.get()?.lastEventId : undefined;
      for await (const event of subscribeGenerationBatch(next.id, cursor, {
        signal: operation.observer.signal, initial: next,
        onSnapshot: batch => { observedSnapshot = batch; },
      })) {
        if (!owns()) return;
        if (event.type === "delta") queueBatchDelta(event);
        else {
          flushPendingBatchEvents();
          const update = event.type === "activity" && event.activity === "saving"
            ? { ...event, activity: copy.generationSaving } : event;
          setLiveTurn(current => current && applyLiveTurnEvent(current, update));
        }
      }
    }

    // An observing window only consumes events. The submitting window also
    // waits for its own browser settlements, including late verification.
    const active = next.targets.filter(t => !isTerminalGenerationState(t.generation.state));
    const runs = browserRuns.map(start => start());
    const observe = active.length > runs.length;
    if (observe) runs.push(watch());
    await Promise.allSettled(runs);
    if (!owns()) return;
    flushPendingBatchEvents();

    let replacement: GenerationBatch | undefined;
    const update = (batch: GenerationBatch) => {
      if (batch.id !== next.id || batch.conversation_id !== next.conversation_id) return;
      if (!sameAttempts(next, batch)) {
        replacement = batch;
        return;
      }
      setGenerationBatch(batch);
      setLiveTurn(current => current && hydrateLiveTurnBatch(current, batch));
    };
    const saved = flow.read().batch;
    if (observe || !saved || !terminalBatch(saved)) {
      // Reuse the authoritative status that closed the SSE observer. A
      // second read can fail even though the service already confirmed it.
      const batch = observedSnapshot ?? await getGenerationBatch(next.id).catch(() => undefined);
      if (!owns()) return;
      if (batch) update(batch);
    }

    // A successful settlement is independent of history availability. Keep
    // the complete live answer and retry only a read if the first read fails.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!owns()) return;
      const view = await getConversation(next.conversation_id, {
        includeBatch: next.id, requireFresh: true, syncList: showingArchived,
      }).catch(() => undefined);
      if (!owns()) return;
      if (view) {
        setConversationView(view);
        const batch = view.generation_batches?.find(item => item.id === next.id);
        if (batch && (terminalBatch(batch) || !sameAttempts(next, batch))) {
          update(batch);
          if (!replacement) setLiveTurn(current => current && reconcileLiveTurn(current, view));
        }
        break;
      }
      const batch = flow.read().batch;
      if (batch && terminalBatch(batch)) flow.refreshing(operation);
    }

    if (replacement) {
      // A retry keeps the Batch ID. Retire this observer before following
      // the new attempts, without replaying the old text or inference.
      const prompt = liveStream.get()?.userBody;
      setLiveTurn(undefined);
      setGenerationBatch(replacement);
      flow.finish(operation);
      restoreGenerationBatch(replacement, prompt);
      return;
    }
    const latest = flow.read().batch;
    if (!latest || !terminalBatch(latest)) {
      setFeedback(copy.generationUnavailable);
      setLiveTurn(current => current && interruptLiveTurn(current, next.id));
    }
    flow.finish(operation);
  }

  return { flushPendingBatchEvents, queueBatchDelta, streamGenerationBatch, restoreGenerationBatch };
}

export type BatchEvents = ReturnType<typeof useBatchEvents>;
