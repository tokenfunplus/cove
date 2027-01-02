import { fetchLocalService, LocalServiceError } from "@/api/client";
import { terminalBatch, sameAttempts } from "@/lib/chat/generation-flow";
import { getGenerationBatch } from "@/api/generations";
import {
  type ErrorEnvelope,
  type GenerationBatch,
  type GenerationBatchEvent,
} from "@cove/api-contract";

export async function* subscribeGenerationBatch(
  id: string,
  afterEventId?: string,
  observer?: {
    signal: AbortSignal;
    initial: GenerationBatch;
    onSnapshot?: (batch: GenerationBatch) => void;
  },
): AsyncGenerator<GenerationBatchEvent> {
  const signal = observer?.signal;
  let lastEventId = afterEventId;
  let readFailures = 0;
  while (!signal?.aborted) {
    try {
      for await (const event of openGenerationBatchEvents(id, lastEventId, signal)) {
        if (signal?.aborted) return;
        if (event.event_id) lastEventId = event.event_id;
        yield event;
      }
    } catch {
      // A dropped response can still represent a committed turn.
      if (signal?.aborted) return;
    }
    if (signal?.aborted) return;
    let current: GenerationBatch | undefined;
    try {
      current = await getGenerationBatch(id, signal);
      readFailures = 0;
    } catch (error) {
      if (signal?.aborted) return;
      if ((error instanceof LocalServiceError && error.envelope.error.code !== "service_unavailable") ||
          ++readFailures >= 3) throw error;
    }
    if (signal?.aborted) return;
    if (current && (terminalBatch(current) || (observer && !sameAttempts(observer.initial, current)))) {
      observer?.onSnapshot?.(current);
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 100 * (1 + readFailures)));
  }
}

async function* openGenerationBatchEvents(
  id: string,
  afterEventId?: string,
  signal?: AbortSignal,
): AsyncGenerator<GenerationBatchEvent> {
  const headers = new Headers({ Accept: "text/event-stream" });
  if (afterEventId) headers.set("Last-Event-ID", afterEventId);
  const response = await fetchLocalService(
    `/api/generation-batches/${encodeURIComponent(id)}/events`,
    { headers, signal },
  );
  if (!response.ok) {
    const payload = (await response.json()) as ErrorEnvelope;
    throw new LocalServiceError(payload);
  }
  if (!response.body)
    throw new Error("Generation Batch event stream has no body");
  for await (const event of decodeSSE(response.body)) {
    yield event;
  }
}

async function* decodeSSE(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<GenerationBatchEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const chunk = await reader.read();
      buffer += decoder.decode(chunk.value ?? new Uint8Array(), {
        stream: !chunk.done,
      });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        const event = parseSSEFrame(frame);
        if (event) {
          yield event;
        }
      }
      if (chunk.done) {
        if (buffer.trim() !== "") {
          const event = parseSSEFrame(buffer);
          if (event) {
            yield event;
          }
        }
        return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function parseSSEFrame(frame: string): GenerationBatchEvent | undefined {
  const data: string[] = [];
  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith(":")) {
      continue;
    }
    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    const value =
      separator === -1 ? "" : line.slice(separator + 1).replace(/^ /, "");
    if (field === "data") {
      data.push(value);
    }
  }
  if (data.length === 0) {
    return undefined;
  }
  return JSON.parse(data.join("\n")) as GenerationBatchEvent;
}
