import type { GenerationBatch, Message } from "@cove/api-contract";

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
