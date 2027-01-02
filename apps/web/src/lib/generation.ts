import { type Generation, type GenerationBatch } from "@cove/api-contract";

export function isTerminalGenerationState(state: Generation["state"]): boolean {
  return state === "completed" || state === "stopped" || state === "failed";
}

// Reflect acknowledged browser settlements even if the follow-up history
// read fails. Selection, skipped context and saved text still come from Chat.
export function replaceBatchGeneration(
  batch: GenerationBatch,
  targetID: string,
  generation: Generation,
): GenerationBatch {
  const target = batch.targets.find(t => t.id === targetID);
  if (target?.generation.id !== generation.id) return batch;
  const targets = batch.targets.map(t =>
    t === target ? { ...t, generation: { ...t.generation, ...generation } } : t,
  );
  const states = targets.map(t => t.generation.state);
  const state = !states.every(isTerminalGenerationState) ? batch.state
    : states.every(s => s === "completed") ? "completed"
    : states.every(s => s === "failed") ? "failed"
    : states.every(s => s === "stopped") ? "stopped"
    : "completed_with_errors";
  return { ...batch, targets, state };
}
