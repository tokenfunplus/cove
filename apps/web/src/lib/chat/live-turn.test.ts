import { applyLiveTurnEvent, createLiveTurn } from "@/lib/chat/live-turn";
import type { GenerationBatchEvent } from "@cove/api-contract";
import { expect, test } from "vitest";

test("a comparison Live Turn starts one independent pending answer for each selected model", () => {
  const turn = createLiveTurn("conversation-1", "Hello", "request-1", [
    { providerId: "provider-a", modelId: "model-a" },
    { providerId: "provider-b", modelId: "model-b" },
  ]);

  expect(turn.targets).toEqual([
    expect.objectContaining({
      providerId: "provider-a",
      modelId: "model-a",
      phase: "pending",
      assistantBody: "",
    }),
    expect.objectContaining({
      providerId: "provider-b",
      modelId: "model-b",
      phase: "pending",
      assistantBody: "",
    }),
  ]);
});

test("a Batch event updates only the addressed Generation Target", () => {
  const turn = {
    ...createLiveTurn("conversation-1", "Hello", "request-1", [
      { providerId: "provider-a", modelId: "model-a" },
      { providerId: "provider-b", modelId: "model-b" },
    ]),
    batchId: "batch-1",
    targets: [
      {
        key: "target-a",
        targetId: "target-a",
        generationId: "generation-a",
        providerId: "provider-a",
        modelId: "model-a",
        assistantBody: "",
        phase: "pending" as const,
      },
      {
        key: "target-b",
        targetId: "target-b",
        generationId: "generation-b",
        providerId: "provider-b",
        modelId: "model-b",
        assistantBody: "",
        phase: "pending" as const,
      },
    ],
  };
  const event: GenerationBatchEvent = {
    event_id: "1",
    batch_id: "batch-1",
    target_id: "target-b",
    generation_id: "generation-b",
    type: "delta",
    delta: "B only",
    reasoning_delta: "B reasoning",
  };

  const next = applyLiveTurnEvent(turn, event);
  expect(applyLiveTurnEvent(next, { ...event, batch_id: "old" })).toBe(next);
  const phase = { ...event, type: "phase" as const, phase: "stopped" as const };
  expect(applyLiveTurnEvent(next, { ...phase, generation_id: "old" })).toBe(next);
  const stopped = applyLiveTurnEvent(next, phase);
  expect(stopped.targets?.[1].phase).toBe("stopped");
  expect(applyLiveTurnEvent(stopped, { ...event, event_id: "2" })).toBe(stopped);
  expect(applyLiveTurnEvent(stopped, { ...phase, phase: "completed" })).toBe(stopped);

  expect(next.targets?.[0]).toMatchObject({
    assistantBody: "",
    phase: "pending",
  });
  expect(next.targets?.[1]).toMatchObject({
    assistantBody: "B only",
    reasoningBody: "B reasoning",
    phase: "streaming",
  });
});

test("a replayed event from an earlier attempt cannot alter a retried target", () => {
  const turn = {
    ...createLiveTurn("conversation-1", "Hello", "request-1", [
      { providerId: "provider-a", modelId: "model-a" },
    ]),
    batchId: "batch-1",
    targets: [
      {
        key: "target-a",
        targetId: "target-a",
        generationId: "generation-retry",
        providerId: "provider-a",
        modelId: "model-a",
        assistantBody: "",
        phase: "pending" as const,
      },
    ],
  };

  const next = applyLiveTurnEvent(turn, {
    event_id: "1",
    batch_id: "batch-1",
    target_id: "target-a",
    generation_id: "generation-original",
    type: "delta",
    delta: "stale",
  });

  expect(next.targets?.[0]).toMatchObject({
    generationId: "generation-retry",
    assistantBody: "",
    phase: "pending",
  });
});

test("a failed Batch event keeps its actionable Provider error details", () => {
  const turn = {
    ...createLiveTurn("conversation-1", "Hello", "request-1", [
      { providerId: "provider-a", modelId: "model-a" },
    ]),
    batchId: "batch-1",
    targets: [
      {
        key: "target-a",
        targetId: "target-a",
        generationId: "generation-a",
        providerId: "provider-a",
        modelId: "model-a",
        assistantBody: "",
        phase: "streaming" as const,
      },
    ],
  };

  const next = applyLiveTurnEvent(turn, {
    event_id: "2",
    batch_id: "batch-1",
    target_id: "target-a",
    generation_id: "generation-a",
    type: "failed",
    error_code: "output_limit",
    error_message:
      "The Provider reached the output token limit before returning an assistant response.",
  });

  expect(next.targets?.[0]).toMatchObject({
    phase: "failed",
    errorCode: "output_limit",
    errorMessage: expect.any(String),
  });
});


test("local processing activity updates only its target and preserves answer text",()=>{
 const turn=createLiveTurn("conversation","Hello","request",[{providerId:"cove-local",modelId:"qwen"}]);
 turn.batchId="batch";turn.targets![0].targetId="target";turn.targets![0].assistantBody="Keep answer";
 const next=applyLiveTurnEvent(turn,{event_id:"activity-1",batch_id:"batch",target_id:"target",generation_id:"generation",type:"activity",activity:"Waiting for local inference…"});
 expect(next.targets![0].activity).toBe("Waiting for local inference…");
 expect(next.targets![0].assistantBody).toBe("Keep answer");
 expect(next.targets![0].phase).toBe("pending");
});
