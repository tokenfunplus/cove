import { expect, test, vi } from "vitest";
import type { GenerationBatchEvent } from "@cove/api-contract";
import { applyLiveTurnEvent, createLiveTurn } from "@/lib/chat/live-turn";
import { createLiveStream } from "./use-live-stream";

function fixture() {
  const stream = createLiveStream();
  const turn = createLiveTurn("chat", "Hello", "request", [
    { providerId: "provider", modelId: "one" },
    { providerId: "provider", modelId: "two" },
  ]);
  stream.set({
    ...turn,
    batchId: "batch",
    targets: turn.targets!.map(target => ({
      ...target, targetId: target.modelId, generationId: target.modelId + "-1",
    })),
  });
  return stream;
}

const delta: GenerationBatchEvent = {
  type: "delta", event_id: "a", batch_id: "batch", target_id: "one", generation_id: "one-1",
  delta: "Hello",
};

test("one frame publishes once and changes only the addressed answer after first text", () => {
  const stream = fixture();
  const sibling = stream.get()!.targets![1];
  const pending = stream.getStatus();
  stream.append([{ ...delta, delta: "", reasoning_delta: "Plan" }]);
  const reasoning = stream.getStatus();
  expect(reasoning).not.toBe(pending);
  stream.append([delta]);
  const first = stream.getStatus();
  expect(first).not.toBe(reasoning);
  const notify = vi.fn();
  const unsubscribe = stream.subscribe(notify);
  stream.append([{ ...delta, delta: " there" }, { ...delta, delta: "!" }]);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(stream.getStatus()).toBe(first);
  expect(first!.targets![0]!.assistantBody).toBe("Hello");
  expect(stream.get()!.targets![0]).toMatchObject({ assistantBody: "Hello there!", reasoningBody: "Plan" });
  expect(stream.get()!.targets![1]).toBe(sibling);
  unsubscribe();
  stream.set(current => applyLiveTurnEvent(current!, { ...delta, type: "completed" }));
  expect(notify).toHaveBeenCalledTimes(1);
  stream.append([delta]);
  expect(stream.get()).toBe(stream.getStatus());
  expect(stream.getStatus()!.targets![0]).toMatchObject({ phase: "completed", assistantBody: "Hello there!" });
});

test("late deltas from a former batch, target or retry cannot update the current frame", () => {
  const stream = fixture();
  const initial = stream.get();
  const notify = vi.fn();
  stream.subscribe(notify);
  stream.append([
    { ...delta, batch_id: "other" },
    { ...delta, generation_id: "one-0" },
    { ...delta, target_id: "unknown" },
  ]);
  expect(notify).not.toHaveBeenCalled();
  expect(stream.get()).toBe(initial);
  stream.set(undefined);
  stream.append([delta]);
  expect(stream.get()).toBeUndefined();
  expect(stream.getStatus()).toBeUndefined();
  expect(notify).toHaveBeenCalledTimes(1);
});

test("independent generation runtimes never share text or subscriptions", () => {
  const main = fixture();
  const side = fixture();
  const notify = vi.fn();
  side.subscribe(notify);
  main.append([delta]);
  expect(side.get()!.targets![0]!.assistantBody).toBe("");
  expect(notify).not.toHaveBeenCalled();
});
