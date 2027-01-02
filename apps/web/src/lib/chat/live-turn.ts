import type {
  ConversationView,
  GenerationBatch,
  GenerationBatchEvent,
  GenerationTarget,
  ProviderSnapshot,
} from "@cove/api-contract";

export type LiveTurnPhase =
  | "pending"
  | "verifying_environment"
  | "streaming"
  | "verifying_response"
  | "completed"
  | "stopped"
  | "failed"
  | "unknown";

type LiveTarget = {
  activity?: string;
  key: string;
  targetId?: string;
  generationId?: string;
  assistantMessageId?: string;
  providerId: string;
  modelId: string;
  snapshot?: ProviderSnapshot;
  assistantBody: string;
  reasoningBody?: string;
  phase: LiveTurnPhase;
  errorCode?: string;
  errorMessage?: string;
};

export type LiveTurn = {
  /** Restoring saved activity preserves the user's current reading position. */
  restored?: boolean;
  conversationId: string;
  clientRequestId: string;
  userBody: string;
  userMessageId?: string;
  batchId?: string;
  /** The event stream and its replay cursor are shared by all targets. */
  lastEventId?: string;
  targets?: LiveTarget[];
  /** @deprecated Single-target fields retained while old saved tabs reload. */
  generationId?: string;
  assistantBody?: string;
  phase?: LiveTurnPhase;
};

type LiveTargetSeed = Pick<LiveTarget, "providerId" | "modelId">;

export function createLiveTurn(
  conversationId: string,
  userBody: string,
  clientRequestId: string,
  targets: LiveTargetSeed[] = [],
): LiveTurn {
  return {
    conversationId,
    clientRequestId,
    userBody,
    targets: targets.map((target, index) => ({
      key: `${target.providerId}:${target.modelId}:${index}`,
      providerId: target.providerId,
      modelId: target.modelId,
      assistantBody: "",
      phase: "pending",
    })),
  };
}

export function hydrateLiveTurnBatch(
  turn: LiveTurn,
  batch: GenerationBatch,
): LiveTurn {
  if (turn.batchId && turn.batchId !== batch.id) return turn;
  return {
    ...turn,
    batchId: batch.id,
    userMessageId: batch.user_message_id,
    targets: batch.targets.map((target) => {
      const existing = turn.targets?.find(
        (candidate) => candidate.targetId === target.id,
      );
      return {
        ...liveTargetForGenerationTarget(target),
        // A confirmed Batch stop supersedes in-flight target progress.
        phase: batch.state === "stopped" && !settled(target.generation.state)
          ? "stopped" : target.generation.state,
        // Status refreshes carry authoritative IDs and state. Keep the only
        // copy of incomplete streamed text that exists in the browser.
        assistantBody:
          existing?.generationId === target.generation.id
            ? existing.assistantBody
            : "",
        reasoningBody:
          existing?.generationId === target.generation.id
            ? existing.reasoningBody
            : undefined,
        activity:
          existing?.generationId === target.generation.id && !settled(target.generation.state)
            ? existing.activity
            : undefined,
      };
    }),
  };
}

export function liveTurnFromBatch(
  conversationId: string,
  userBody: string,
  batch: GenerationBatch,
): LiveTurn {
  return {
    conversationId,
    clientRequestId: batch.client_request_id,
    userBody,
    userMessageId: batch.user_message_id,
    batchId: batch.id,
    targets: batch.targets.map((target) =>
      liveTargetForGenerationTarget(target),
    ),
  };
}

type AttemptEvent = GenerationBatchEvent | {
  type: "phase";
  batch_id: string;
  target_id: string;
  generation_id: string;
  phase: LiveTurnPhase;
};

function settled(phase: LiveTurnPhase) {
  return phase === "failed" || phase === "stopped" || phase === "completed";
}

// Only an authoritative snapshot or an explicit retry can replace a settled
// attempt. A late callback must not reset a sibling, a retry or a newer turn.
export function applyLiveTurnEvent(turn: LiveTurn, event: AttemptEvent): LiveTurn {
  if (turn.batchId !== event.batch_id || !turn.targets) return turn;
  const index = turn.targets.findIndex(t => t.targetId === event.target_id);
  const current = turn.targets[index];
  if (!current || settled(current.phase) ||
      (current.generationId && current.generationId !== event.generation_id)) return turn;
  const next = { ...current, generationId: event.generation_id || current.generationId };
  if (event.type === "phase") {
    if (current.phase === event.phase) return turn;
    next.phase = event.phase;
  } else {
    if (event.error_code) next.errorCode = event.error_code;
    if (event.error_message) next.errorMessage = event.error_message;
    switch (event.type) {
      case "started": next.phase = "streaming"; break;
      case "delta":
        next.phase = "streaming";
        next.assistantBody += event.delta ?? "";
        if (event.reasoning_delta) next.reasoningBody = (next.reasoningBody ?? "") + event.reasoning_delta;
        break;
      case "activity": next.activity = event.activity; break;
      case "web_activity":
        next.activity = event.web_activity;
        if (event.reset) { next.assistantBody = ""; next.reasoningBody = ""; }
        break;
      case "completed": case "stopped": case "failed": next.phase = event.type; break;
    }
  }
  const targets = turn.targets.slice();
  targets[index] = next;
  const lastEventId = event.type === "phase" ? turn.lastEventId : event.event_id || turn.lastEventId;
  return { ...turn, targets, lastEventId };
}

export function interruptLiveTurn(turn: LiveTurn, batchId: string) {
  if (turn.batchId !== batchId || !turn.targets?.some(t => !settled(t.phase))) return turn;
  return {
    ...turn,
    targets: turn.targets.map(t => settled(t.phase) ? t : { ...t, phase: "unknown" as const }),
  };
}

export function replaceLiveTargetAttempt(
  turn: LiveTurn,
  targetId: string,
  generation: GenerationTarget["generation"],
): LiveTurn {
  return {
    ...turn,
    lastEventId: undefined,
    targets: (turn.targets ?? []).map((target) =>
      target.targetId === targetId
        ? {
            ...target,
            generationId: generation.id,
            assistantMessageId: generation.assistant_message_id,
            snapshot: generation.snapshot,
            assistantBody: "",
            activity: undefined,
            reasoningBody: undefined,
            phase: generation.state,
            errorCode: generation.error_code,
            errorMessage: generation.error_message,
          }
        : target,
    ),
  };
}

export function reconcileLiveTurn(
  turn: LiveTurn,
  view: ConversationView,
): LiveTurn | undefined {
  const targets = turn.targets ?? [];
  if (!targets.every((target) => target.phase === "completed")) return turn;
  return targets.every(
    (target) =>
      target.assistantMessageId &&
      view.messages.some(
        (message) =>
          message.role === "assistant" &&
          message.id === target.assistantMessageId,
      ),
  )
    ? undefined
    : turn;
}

function liveTargetForGenerationTarget(target: GenerationTarget): LiveTarget {
  return {
    key: target.id,
    targetId: target.id,
    generationId: target.generation.id,
    assistantMessageId: target.generation.assistant_message_id,
    providerId: target.provider_id,
    modelId: target.model_id,
    snapshot: target.generation.snapshot,
    assistantBody: "",
    phase: target.generation.state,
    errorCode: target.generation.error_code,
    errorMessage: target.generation.error_message,
  };
}
