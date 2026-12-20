import { splitReasoning } from "./reasoning";
import type { ConversationView } from "@cove/api-contract";
import type { LiveTurn } from "@/lib/chat/live-turn";

export type TimelineEntry = { id: string; title: string; excerpt: string; chapter?: number; position?: number; unloaded?: boolean };

export function summarize(text: string, limit: number) {
  const plain = text
    .slice(0, 2000)
    .replace(/!?(?:\[([^\]]*)\])\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~|`)(.*?)\1/g, "$2")
    .replace(/^ {0,3}(?:#{1,6}|>|[-*+])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  const characters = Array.from(plain);
  return characters.length > limit ? characters.slice(0, limit).join("") + "…" : plain;
}

/** One position per user turn; comparison answers share their prompt's position. */
export function conversationTimeline(
  view?: ConversationView,
  liveTurn?: LiveTurn,
  blind?: (requestId: string) => boolean,
): TimelineEntry[] {
  return prepareConversationTimeline(view, blind)(liveTurn);
}

// Summarize saved history once per view or blind-mode change. Each stream
// update only replaces its own entry and must never mutate a previous frame.
export function prepareConversationTimeline(
  view?: ConversationView,
  blind?: (requestId: string) => boolean,
) {
  const entries: TimelineEntry[] = [];
  const positions = new Map<string, number>();
  // A preview of the first provider's answer would disclose the shuffled
  // order before the user votes or reveals the models.
  const hidden = new Set<string>();
  if (blind) {
    for (const batch of view?.generation_batches ?? []) {
      if (batch.user_message_id && batch.targets.length > 1 && !batch.context_frozen &&
        !batch.selected_generation_id && !batch.context_skipped && blind(batch.client_request_id))
        hidden.add(batch.user_message_id);
    }
  }
  const owners = new Map(view?.generation_batches?.map(batch => [batch.id, batch.user_message_id]));
  const selections = new Map(
    view?.generation_batches?.map((batch) => [
      batch.user_message_id,
      batch.selected_answer?.assistant_message_id ??
        batch.targets.find((target) => target.generation.id === batch.selected_generation_id)
          ?.generation.assistant_message_id,
    ]),
  );
  let chapter = 0,
    start = 0,
    lastTime = 0;
  for (const message of view?.messages ?? []) {
    if (message.role === "user") {
      const entry: TimelineEntry = {
        id: message.id,
        title: summarize(message.body, 72),
        excerpt: hidden.has(message.id) ? "Blind comparison" : "",
      };
      const time = Date.parse(message.created_at);
      if (!entries.length || entries.length - start >= 5 || time - lastTime >= 3600000) {
        start = entries.length;
        entry.chapter = ++chapter;
      }
      lastTime = time;
      positions.set(entry.id, entries.length);
      entries.push(entry);
    } else if (message.role === "assistant" && entries.length) {
      const prompt = message.generation_batch_id && owners.get(message.generation_batch_id);
      const entry = entries[(prompt ? positions.get(prompt) : undefined) ?? entries.length - 1];
      if (hidden.has(entry.id)) continue;
      if (!entry.excerpt || selections.get(entry.id) === message.id) {
        entry.excerpt = summarize(splitReasoning(message.body).answer, 200);
      }
    }
  }
  if (view?.history_index) {
    const loaded = new Map(entries.map(entry => [entry.id, entry]));
    entries.length = 0;
    chapter = start = 0;
    for (const item of view.history_index) {
      const visible = loaded.get(item.id);
      const entry: TimelineEntry = {
        id: item.id,
        title: visible?.title ?? summarize(item.title, 72),
        excerpt: visible?.excerpt ?? "",
        unloaded: !visible,
        ...(item.position !== undefined && { position: item.position }),
      };
      if (item.position !== undefined) {
        if (item.position % 5 === 0) entry.chapter = 1 + item.position / 5;
      } else if (!entries.length || entries.length - start >= 5 || item.gap) {
        start = entries.length;
        entry.chapter = ++chapter;
      }
      positions.set(item.id, entries.length);
      entries.push(entry);
    }
  }
  const saved = entries.length >= 4 ? entries : entries.map(({ id, title, excerpt }) => ({ id, title, excerpt }));
  return (liveTurn?: LiveTurn): TimelineEntry[] => {
    if (!liveTurn?.userMessageId || liveTurn.conversationId !== view?.id) return saved;
    const id = liveTurn.userMessageId;
    const index = positions.get(id) ?? entries.length;
    const current = saved[index];
    const masked = hidden.has(id) ||
      ((liveTurn.targets?.length ?? 0) > 1 && blind?.(liveTurn.clientRequestId));
    if (current?.excerpt && !masked) return saved;
    const text = liveTurn.targets?.find(target => target.assistantBody)?.assistantBody ??
      liveTurn.assistantBody ?? "";
    const excerpt = masked ? "Blind comparison" : summarize(splitReasoning(text, true).answer, 200);
    if (current?.excerpt === excerpt) return saved;
    // When a fourth turn starts, show the chapter labels on earlier turns too.
    const next = (!current && entries.length === 3 ? entries : saved).slice();
    next[index] = current
      ? { ...current, excerpt }
      : { id, title: summarize(liveTurn.userBody, 72), excerpt, ...(view?.history_total && { position: view.history_total }) };
    return next;
  };
}
