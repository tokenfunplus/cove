import type { ConversationView } from "@cove/api-contract";
import { splitReasoning } from "./reasoning";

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

export type Part = { role: string; content: string };
export type Mode = "short" | "pin" | "skip";
// Preview messages include provider-formatted attachment and card text. Use
// only the original questions when making a portable draft. If another window
// changed the selected turns, do not guess how to pair the questions.
export function compactHistory(view: ConversationView, preview: Part[]): Part[] {
  const selected =
    view.generation_batches?.filter((b) => !b.context_skipped && b.selected_generation_id) ?? [];
  const parts = preview.slice(0, -1).filter((m) => m.role === "user" || m.role === "assistant");
  if (!selected.length || selected.length * 2 !== parts.length) return [];
  const original = new Map(
    view.messages.filter((m) => m.role === "user").map((m) => [m.id, m.body]),
  );
  const history: Part[] = [];
  for (const [i, batch] of selected.entries()) {
    const question = batch.submitted_prompt ?? original.get(batch.user_message_id ?? "");
    const user = parts[i * 2],
      reply = parts[i * 2 + 1];
    if (question === undefined || user.role !== "user" || reply.role !== "assistant") return [];
    const input = batch.input_content || question;
    if (!batch.interactive && !input.includes("cove://") && user.content !== input) return [];
    if (question.trim()) history.push({ role: "user", content: question });
    const answer = splitReasoning(reply.content).answer;
    if (answer.trim()) history.push({ role: "assistant", content: answer });
  }
  return history;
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
