import type { GenerationBatch, HistoryIndexEntry, Message } from "@cove/api-contract";

export type HistoryHandle = {
  beforeCompact: () => void;
  cancel: () => void;
  reveal: (key: string, ready: (resolved?: string) => void) => boolean;
};

export type SavedTurn = { id: string; messages: Message[]; failure?: GenerationBatch };

export function isTerminalBatch(batch: GenerationBatch) {
  return batch.state === "completed" || batch.state === "completed_with_errors" ||
    batch.state === "stopped" || batch.state === "failed";
}

// Partition chronological records without discarding old attempts or
// changing which answer represents a comparison. Keep legacy imports usable
// even when the first message has no preceding question.
export function indexTurns(messages: Message[], batches: GenerationBatch[], index?: HistoryIndexEntry[], total?: number) {
  // Sparse until a page arrives. Virtual rows can address a missing ordinal
  // without building a title, message list or key map for every prompt.
  const turns: SavedTurn[] = new Array(total ?? 0);
  const turnByKey = new Map<string, number>();
  const messagesByID = new Map<string, Message>();
  const batchesByID = new Map<string, GenerationBatch>();
  const detachedFailures: GenerationBatch[] = [];
  for (const entry of index ?? []) {
    const i = entry.position ?? turns.length;
    turnByKey.set(entry.id, i);
    turns[i] = { id: entry.id, messages: [] };
  }
  for (const batch of batches) batchesByID.set(batch.id, batch);
  let position = -1;
  for (const message of messages) {
    if (message.role === "user" || position < 0) {
      position = turnByKey.get(message.id) ?? turns.length;
      if (position === turns.length) turns.push({ id: message.id, messages: [] });
    }
    // Complete exports retain chronological order, so a retry may follow
    // another prompt. Use its batch owner even in full-document mode.
    const prompt = message.generation_batch_id && batchesByID.get(message.generation_batch_id)?.user_message_id;
    const owner = (prompt ? turnByKey.get(prompt) : undefined) ?? position;
    turns[owner]!.messages.push(message);
    turnByKey.set(message.id, owner);
    messagesByID.set(message.id, message);
  }
  for (const batch of batches) {
    const prompt = turnByKey.get(batch.user_message_id ?? "");
    // Failed generations have no assistant message. They still belong to
    // their own question and must leave the DOM with it when scrolling.
    if (batch.targets.length && batch.targets.every(t =>
        t.generation.state === "failed" || t.generation.state === "stopped")) {
      if (prompt === undefined) detachedFailures.push(batch);
      else turns[prompt]!.failure = batch;
    }
    for (const target of batch.targets) {
      const index = turnByKey.get(target.generation.assistant_message_id ?? "") ?? prompt;
      if (index !== undefined) turnByKey.set(target.id, index);
    }
  }
  return { turns, turnByKey, messagesByID, batchesByID, detachedFailures };
}

export function historyIndex(
  allGenerationBatches: GenerationBatch[],
  messages: Message[],
  userPrompts: Map<string, string>,
) {
  const batchTargetByAssistantMessageID = new Map<
    string,
    { batch: GenerationBatch; target: GenerationBatch["targets"][number] }
  >();
  const assistantMessageIDByTargetOrGenerationID = new Map<string, string>();
  const appSourceByBatch = new Map<string, string>();
  const userBatches = new Map<string, GenerationBatch>();
  const cardBatches = new Map<string, GenerationBatch>();
  const comparisonFirstAssistantMessageID = new Map<string, string>();
  for (const batch of allGenerationBatches) {
    if (batch.user_message_id) userBatches.set(batch.user_message_id, batch);
    if (batch.interactive && batch.targets.length === 1 && batch.selected_answer)
      cardBatches.set(batch.selected_answer.assistant_message_id, batch);
    const prompt = userPrompts.get(batch.user_message_id ?? "");
    if (prompt?.includes("cove://open/")) appSourceByBatch.set(batch.id, prompt);
    for (const target of batch.targets) {
      if (target.generation.assistant_message_id) {
        batchTargetByAssistantMessageID.set(target.generation.assistant_message_id, {
          batch,
          target,
        });
        assistantMessageIDByTargetOrGenerationID.set(
          target.id,
          target.generation.assistant_message_id,
        );
        assistantMessageIDByTargetOrGenerationID.set(
          target.generation.id,
          target.generation.assistant_message_id,
        );
      }
    }
  }

  // The first visible answer follows message order, independent of target order.
  for (const message of messages) {
    const batch = batchTargetByAssistantMessageID.get(message.id)?.batch;
    if (batch && batch.targets.length > 1 && !comparisonFirstAssistantMessageID.has(batch.id))
      comparisonFirstAssistantMessageID.set(batch.id, message.id);
  }
  return {
    batchTargetByAssistantMessageID,
    assistantMessageIDByTargetOrGenerationID,
    appSourceByBatch,
    userBatches,
    cardBatches,
    comparisonFirstAssistantMessageID,
  };
}
