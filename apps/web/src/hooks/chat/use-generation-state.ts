import { createComposerDraft } from "@/hooks/chat/use-composer-draft";
import { GenerationFlow, type GenerationOperation } from "@/lib/chat/generation-flow";
import { createLiveStream } from "./use-live-stream";
import {
  type GenerationBatchEvent,
} from "@cove/api-contract";
import { useRef, useState, useSyncExternalStore } from "react";

export function useGenerationState() {
  const [flow] = useState(() => new GenerationFlow());
  const { phase, batch: generationBatch } = useSyncExternalStore(flow.subscribe, flow.read, flow.read);
  const [pendingSubmissionRef] = useState(() => ({
    get current(): GenerationOperation | undefined {
      return flow.busy ? flow.current : undefined;
    },
  }));

  const [draft] = useState(createComposerDraft);

  const [liveStream] = useState(createLiveStream);
  const liveTurn = useSyncExternalStore(liveStream.subscribe, liveStream.getStatus, liveStream.getStatus);

  // A connection probe has no Batch and cannot release an in-progress turn.
  const [probing, setIsSending] = useState(false);

  const secureInferenceAbortRef = useRef<AbortController | undefined>(
    undefined,
  );

  const secureInferenceFinishedRef = useRef<Promise<unknown> | undefined>(
    undefined,
  );

  const secureGenerationRunsRef = useRef(
    new Map<
      string,
      { batchID: string; controller: AbortController; finished: Promise<void> }
    >(),
  );

  const pendingBatchEventsRef = useRef<GenerationBatchEvent[]>([]);

  const streamingFrameRef = useRef<number | undefined>(undefined);

  return {
    flow,
    generationPhase: phase,
    generationBatch,
    setGenerationBatch: flow.setBatch,
    draft,
    setDraft: draft.set,
    liveTurn,
    liveStream,
    setLiveTurn: liveStream.set,
    isSending: probing || flow.busy,
    pendingSubmissionRef,
    setIsSending,
    secureInferenceAbortRef,
    secureInferenceFinishedRef,
    secureGenerationRunsRef,
    pendingBatchEventsRef,
    streamingFrameRef,
  };
}

export type GenerationState = ReturnType<typeof useGenerationState>;
