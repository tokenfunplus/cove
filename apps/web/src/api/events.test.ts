import { afterEach, expect, test, vi } from "vitest";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { subscribeGenerationBatch } from "./events";

afterEach(() => { vi.unstubAllGlobals(); });

test("an unavailable status read preserves the reconnect cursor and an attempt change ends observation", async () => {
  const { pendingBatch: initial } = createWorkspaceFixture();
  const target = initial.targets[0]!;
  const next = {
    ...initial,
    targets: [{ ...target, generation: { ...target.generation, id: "another-attempt" } }],
  };
  const frame = {
    batch_id: initial.id, target_id: target.id, generation_id: target.generation.id,
    type: "delta", event_id: "7", delta: "One chunk",
  };
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(`data: ${JSON.stringify(frame)}\n\n`))
    .mockRejectedValueOnce(new TypeError("Synthetic offline service"))
    .mockResolvedValueOnce(new Response(""))
    .mockResolvedValueOnce(Response.json(next));
  vi.stubGlobal("fetch", fetch);
  const { signal } = new AbortController();
  const stream = subscribeGenerationBatch(initial.id, "6", { initial, signal });
  expect(await stream.next()).toEqual({ done: false, value: frame });
  expect((await stream.next()).done).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(new Headers(fetch.mock.calls[2]![1].headers).get("Last-Event-ID")).toBe("7");
  expect(fetch.mock.calls.every(([, options]) => options.signal === signal)).toBe(true);
});

test("aborting the observer closes the stream without another status read or reconnect", async () => {
  const { pendingBatch: initial } = createWorkspaceFixture();
  const fetch = vi.fn().mockResolvedValueOnce(new Response('data: {"event_id":"3","type":"started"}\n\n'));
  vi.stubGlobal("fetch", fetch);
  const controller = new AbortController();
  const stream = subscribeGenerationBatch(initial.id, undefined, { initial, signal: controller.signal });
  expect((await stream.next()).done).toBe(false);
  controller.abort();
  expect((await stream.next()).done).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
});
