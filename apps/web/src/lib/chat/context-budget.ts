import type { ConversationView, ProviderModelMetadata } from "@cove/api-contract";
import { answerProse } from "./reasoning";

export function tokens(text: string) {
  let count = 0;
  for (const c of text) count += c.codePointAt(0)! < 128 ? 1 : 4;
  return Math.ceil(count / 4);
}

export function rates(providerId: string, modelId: string) {
  try {
    const raw = JSON.parse(
      localStorage.getItem("cove:model-pricing:" + JSON.stringify([providerId, modelId])) ?? "null",
    );
    if (Array.isArray(raw) && raw.length === 2)
      return raw.map((v) =>
        typeof v === "string" && v.trim() && Number.isFinite(+v) && +v >= 0 && +v <= 1e6
          ? +v
          : undefined,
      );
  } catch {
    /* Storage is optional. */
  }
  return [];
}

// User-entered rates override only the corresponding catalog direction.
// A missing rate stays unknown, including when the other rate is zero.
export function modelRates(provider: string, model: string, metadata?: ProviderModelMetadata) {
  const [input, output] = rates(provider, model);
  return [input ?? metadata?.input_price_per_million, output ?? metadata?.output_price_per_million] as const;
}

export type Part = { role: string; content: string };
export type Mode = "short" | "pin" | "skip";
// Provider input can include source documents on both sides of a turn.
// Pair the preview with the saved selection before extracting visible prose.
export function compactHistory(view: ConversationView, preview: Part[], ids?: string[]): Part[] {
  const selected =
    view.generation_batches?.filter((b) => !b.context_skipped && b.selected_generation_id) ?? [];
  const parts = preview.slice(0, -1).filter((m) => m.role === "user" || m.role === "assistant");
  if (!selected.length || selected.length !== ids?.length || selected.length * 2 !== parts.length)
    return [];
  const original = new Map(view.messages.map((m) => [m.id, m]));
  const history: Part[] = [];
  for (const [i, batch] of selected.entries()) {
    const id = ids[i];
    if (!id || batch.selected_generation_id !== id) return [];
    const attempt = batch.targets.find((t) => t.generation.id === id)?.generation;
    const selectedAnswer = batch.selected_answer;
    if (selectedAnswer && selectedAnswer.generation_id !== id) return [];
    const messageId = selectedAnswer?.assistant_message_id ?? attempt?.assistant_message_id;
    const saved = original.get(messageId ?? "");
    if (!saved || saved.role !== "assistant" || attempt?.configuration_snapshot.mini_app) return [];
    const question = batch.submitted_prompt ?? original.get(batch.user_message_id ?? "")?.body;
    const user = parts[i * 2],
      reply = parts[i * 2 + 1];
    if (question === undefined || user.role !== "user" || reply.role !== "assistant") return [];
    const input = batch.input_content || question;
    if (!batch.interactive && !input.includes("cove://") && user.content !== input) return [];
    if (question.trim()) history.push({ role: "user", content: question });
    const answer = answerProse(saved.body, batch.interactive);
    if (answer.trim()) history.push({ role: "assistant", content: answer });
  }
  return history;
}

// An explicitly excluded message cannot stand in for a later occurrence.
export function repeatedMessages(history: Part[], modes: Mode[]) {
  const seen = new Set<string>();
  return history.map(({ role, content }, i) => {
    if (modes[i] === "skip") return false;
    const key = role + "\n" + content.trim();
    const repeated = seen.has(key);
    seen.add(key);
    return repeated;
  });
}

export function condense(messages: Part[], modes: Mode[], body: string) {
  const parts = messages.flatMap(({ role, content }, i) => {
    if (modes[i] === "skip") return [];
    const chars = Array.from(content);
    const brief =
      modes[i] !== "pin" && chars.length > 360
        ? chars.slice(0, 220).join("") + "\n[…]\n" + chars.slice(-100).join("")
        : content;
    return [(role === "user" ? "Question" : "Answer") + "\n" + brief];
  });
  return parts.length
    ? "Earlier conversation excerpts\n\n" + parts.join("\n\n") + "\n\nCurrent question\n" + body
    : body;
}
