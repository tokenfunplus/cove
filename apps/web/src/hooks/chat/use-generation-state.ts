import { createComposerDraft } from "@/hooks/chat/use-composer-draft";
import { createLiveStream } from "./use-live-stream";
import {
  type GenerationBatch,
  type GenerationBatchEvent,
} from "@cove/api-contract";
import { useRef, useState, useSyncExternalStore } from "react";

export function useGenerationState() {
  const ownedBatchRef = useRef<string | undefined>(undefined);
  const [generationBatch, setGenerationBatch] = useState<GenerationBatch>();

  const [draft] = useState(createComposerDraft);

  const [liveStream] = useState(createLiveStream);
  const liveTurn = useSyncExternalStore(liveStream.subscribe, liveStream.getStatus, liveStream.getStatus);

  const [isSending, setIsSending] = useState(false);
  const pendingSubmissionRef = useRef<{ cancelRequested: boolean; batchId?: string } | undefined>(
    undefined,
  );

  const [resumeGenerationBatch, setResumeGenerationBatch] =
    useState<GenerationBatch>();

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
    ownedBatchRef,
    generationBatch,
    setGenerationBatch,
    draft,
    setDraft: draft.set,
    liveTurn,
    liveStream,
    setLiveTurn: liveStream.set,
    isSending,
    pendingSubmissionRef,
    setIsSending,
    resumeGenerationBatch,
    setResumeGenerationBatch,
    secureInferenceAbortRef,
    secureInferenceFinishedRef,
    secureGenerationRunsRef,
    pendingBatchEventsRef,
    streamingFrameRef,
  };
}

export type GenerationState = ReturnType<typeof useGenerationState>;
