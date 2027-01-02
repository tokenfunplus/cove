import { getBrowserAppTurn } from "@/api";
import { projectSystemPrompt, projectUserInput } from "@/lib/chat/project-context";
import {
  useGenerationCache,
  useCancelGeneration,
  useMarkSecureGenerationEnvironment,
  useMarkSecureGenerationResponseVerification,
  useMarkSecureGenerationStreaming,
  useSettleSecureGeneration,
} from "@/api/hooks/useGenerations";

import { inferenceModeForSnapshot } from "@/components/providers/model-selection";
import { type GenerationState } from "@/hooks/chat/use-generation-state";
import { type WorkspaceState } from "@/hooks/workspace/use-workspace-state";
import { applyLiveTurnEvent, type LiveTurnPhase } from "@/lib/chat/live-turn";
import { replaceBatchGeneration } from "@/lib/generation";
import { type SecureInferenceEvent } from "@/lib/inference/secure-inference";
import {
  failedVerificationForContract,
  keepUnverifiedGatewayAnswer,
  secureVerificationForContract,
} from "@/lib/inference/verification-record";
import {
  type Generation,
  type GenerationBatch,
  type GenerationMetrics,
  type GenerationVerification,
  type ProviderProfile,
} from "@cove/api-contract";
import type { GenerationOperation } from "@/lib/chat/generation-flow";
import type { BatchEvents } from "./use-batch-events";

const PRIVATE_GENERATION_TIMEOUT_MS = 2 * 60 * 1000;

type Dependencies = Pick<BatchEvents, "queueBatchDelta" | "flushPendingBatchEvents"> & Pick<
  GenerationState,
  | "setLiveTurn"
  | "setGenerationBatch"
  | "flow"
  | "secureGenerationRunsRef"
> & Pick<WorkspaceState, "selectedIdRef">;

export function usePrivateGeneration({
  queueBatchDelta,
  flushPendingBatchEvents,
  setLiveTurn,
  setGenerationBatch,
  flow,
  selectedIdRef,
  secureGenerationRunsRef,
}: Dependencies) {
  const { loadContext, loadProjectContext } = useGenerationCache();
  const cancelGeneration = useCancelGeneration().mutateAsync;
  const markSecureGenerationEnvironment =
    useMarkSecureGenerationEnvironment().mutateAsync;
  const markSecureGenerationResponseVerification =
    useMarkSecureGenerationResponseVerification().mutateAsync;
  const markSecureGenerationStreaming =
    useMarkSecureGenerationStreaming().mutateAsync;
  const settleSecureGeneration = useSettleSecureGeneration().mutateAsync;

  async function streamSecureGeneration(
    operation: GenerationOperation,
    next: GenerationBatch,
    target: GenerationBatch["targets"][number],
    profile: ProviderProfile,
    body: string,
  ): Promise<void> {
    const owns = () => flow.owns(operation, selectedIdRef.current);
    if (!owns()) return;
    const record = (generation: Generation) => {
      if (!owns()) return;
      setGenerationBatch(current =>
        current?.id === next.id ? replaceBatchGeneration(current, target.id, generation) : current,
      );
    };
    const measuredAt = performance.now();
    let reasoningBody = "";
    let firstDeltaAt: number | undefined;
    let lastDeltaAt: number | undefined;
    let inputTokens: number | undefined, outputTokens: number | undefined;
    const settleMeasured = (
      input: Parameters<typeof settleSecureGeneration>[0],
    ) => {
      const duration = Math.floor(performance.now() - measuredAt);
      const metrics: GenerationMetrics = {
        source: "browser",
        duration_ms: duration,
        ...(firstDeltaAt === undefined
          ? {}
          : {
              time_to_first_token_ms: Math.min(
                duration,
                Math.floor(firstDeltaAt - measuredAt),
              ),
              output_duration_ms: Math.floor(
                (lastDeltaAt ?? firstDeltaAt) - firstDeltaAt,
              ),
            }),
        input_tokens: inputTokens,
        output_tokens: outputTokens,
      };
      return settleSecureGeneration({
        ...input,
        metrics,
        reasoning: input.body ? reasoningBody || undefined : undefined,
      });
    };
    const generationID = target.generation.id;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, PRIVATE_GENERATION_TIMEOUT_MS);
    let releaseVerification!: () => void;
    const verificationFinished = new Promise<void>((resolve) => {
      releaseVerification = resolve;
    });
    let interruptContextRead: (() => void) | undefined;
    const stopWaitingForVerification = () => {
      releaseVerification();
      interruptContextRead?.();
    };
    controller.signal.addEventListener("abort", stopWaitingForVerification, {
      once: true,
    });
    let verificationPending = false;
    const run = (async () => {
      let assistantBody = "";
      let settlement: Promise<void> | undefined;
      const mode = inferenceModeForSnapshot(target.generation.snapshot);
      const updatePhase = (phase: LiveTurnPhase) => {
        if (!owns()) return;
        flushPendingBatchEvents();
        setLiveTurn(current => current && applyLiveTurnEvent(current, {
          type: "phase", phase, batch_id: next.id, target_id: target.id, generation_id: generationID,
        }));
      };
      // Both inline and detached verification finish through the same write.
      // A lost acknowledgement is reconciled by status and history reads.
      const settle = (body: string, verification: GenerationVerification) => {
        settlement ??= settleMeasured({ id: generationID, body, verification }).then(
          result => {
            record(result);
            updatePhase(result.state);
          },
          () => updatePhase("unknown"),
        );
        return settlement;
      };
      const fail = (code: string, reason: string) => settle(
        keepUnverifiedGatewayAnswer(mode, assistantBody) ? assistantBody : "",
        failedVerificationForContract(mode, code, reason, Boolean(assistantBody)),
      );
      const settleAborted = async () => {
        if (!controller.signal.aborted) return;
        if (settlement) return settlement;
        if (timedOut) return fail("timeout", "Private response verification timed out.");
        const stopped = await cancelGeneration(generationID).catch(() => undefined);
        if (stopped) record(stopped);
        updatePhase(stopped?.state ?? "unknown");
      };
      try {
        if (!mode) {
          await fail("environment_verification_failed", "This model does not have a supported verification mode.");
          return;
        }
        await markSecureGenerationEnvironment(generationID);
        updatePhase("verifying_environment");
        if (controller.signal.aborted)
          throw new DOMException("Generation stopped", "AbortError");
        let projectContext = next.project_context;
        const context = await Promise.race([
          next.project_context ? loadProjectContext(next.id).then(value=>{if(!value.project_context)throw new Error("The saved project context is unavailable.");projectContext=value.project_context;return value.history;}) : loadContext(next.id),
          new Promise<never>((_, reject) => {
            interruptContextRead = () =>
              reject(new DOMException("Generation stopped", "AbortError"));
          }),
        ]);
        interruptContextRead = undefined;
        if (controller.signal.aborted)
          throw new DOMException("Generation stopped", "AbortError");
        const configuration = target.generation.configuration_snapshot;
        const appInput = configuration.mini_app || (next.input_content ?? body).includes("cove://open/")
          ? await getBrowserAppTurn(generationID,controller.signal)
          : undefined;
        if (appInput && (appInput.message === undefined || (configuration.mini_app && !appInput.instructions))) {
          throw new Error("The app action scope is unavailable.");
        }
        const { createSecureInferenceTransport } = await import(
          "@/lib/inference/secure-inference"
        );
        const transport = createSecureInferenceTransport();
        const settleVerification = async (
          event: Extract<SecureInferenceEvent, { type: "completed" | "failed" }>,
        ) => {
          try {
            if (controller.signal.aborted || !owns()) return;
            if (event.type === "failed") {
              await fail(event.code, event.reason ?? "Private response verification failed.");
              return;
            }
            const verification = await secureVerificationForContract(event.verification, mode);
            if (controller.signal.aborted || !owns()) return;
            await settle(assistantBody, verification);
          } catch {
            if (!controller.signal.aborted)
              await fail("secure_transport_error", "Private response verification failed.");
          } finally {
            releaseVerification();
          }
        };
        const inferenceInput = {
            target: {
              id: profile.id,
              kind: profile.kind,
              model_id: target.model_id,
              configured: profile.configured,
            },
            mode,
            configuration: {
              systemPrompt: projectSystemPrompt([configuration.system_prompt,appInput?.instructions].filter(Boolean).join("\n\n"),projectContext),
              temperature: configuration.temperature,
              topP: configuration.top_p,
              maxTokens: configuration.max_tokens,
            },
            context,
            message: projectUserInput(appInput?.message ?? next.input_content ?? body,projectContext),
          };
        const stream = configuration.web_search
          ? (await import("@/lib/inference/web-search")).generateWithWebSearch(transport, inferenceInput, configuration.web_search, generationID, controller.signal)
          : transport.generate(inferenceInput, controller.signal, { onVerification: event => { void settleVerification(event); } });
        for await (const event of stream) {
          if (controller.signal.aborted || !owns()) break;
          if (event.type === "verifying_environment") {
            updatePhase("verifying_environment");
          } else if (event.type === "streaming") {
            await markSecureGenerationStreaming(generationID);
            updatePhase("streaming");
          } else if (event.type === "web_activity") {
            flushPendingBatchEvents();
            if (event.reset) { assistantBody = ""; reasoningBody = ""; }
            setLiveTurn(current => current && applyLiveTurnEvent(current, {
              type: "web_activity", web_activity: event.activity, reset: event.reset,
              batch_id: next.id, target_id: target.id, generation_id: generationID, event_id: "",
            }));
          } else if (event.type === "usage") {
            if (event.inputTokens !== undefined) inputTokens = event.inputTokens;
            if (event.outputTokens !== undefined) outputTokens = event.outputTokens;
          } else if (event.type === "reasoning" || event.type === "delta") {
            if (!event.delta) continue;
            lastDeltaAt = performance.now();
            firstDeltaAt ??= lastDeltaAt;
            // Keep settlement independent of browser paint scheduling.
            if (event.type === "reasoning") reasoningBody += event.delta;
            else assistantBody += event.delta;
            queueBatchDelta({
              type: "delta", batch_id: next.id, target_id: target.id,
              generation_id: generationID, event_id: "",
              ...(event.type === "reasoning" ? { reasoning_delta: event.delta } : { delta: event.delta }),
            });
          } else if (event.type === "response_ready") {
            await markSecureGenerationResponseVerification(generationID);
            verificationPending = true;
            updatePhase("verifying_response");
          } else if (event.type === "verifying_response") {
            updatePhase("verifying_response");
          } else if (event.type === "completed" || event.type === "failed") {
            await settleVerification(event);
          }
        }
        if (verificationPending) await verificationFinished;
        await settleAborted();
      } catch (error) {
        if (controller.signal.aborted) await settleAborted();
        else await fail(
          "secure_transport_error",
          error instanceof Error ? error.message : "Private response verification failed.",
        );
      } finally {
        flushPendingBatchEvents();
        releaseVerification();
        controller.signal.removeEventListener(
          "abort",
          stopWaitingForVerification,
        );
        interruptContextRead = undefined;
        clearTimeout(timeout);
        if (secureGenerationRunsRef.current.get(generationID)?.controller === controller)
          secureGenerationRunsRef.current.delete(generationID);
      }
    })();
    secureGenerationRunsRef.current.set(generationID, {
      batchID: next.id,
      controller,
      finished: run,
    });
    await run;
  }

  return { streamSecureGeneration };
}

export type PrivateGeneration = ReturnType<typeof usePrivateGeneration>;
