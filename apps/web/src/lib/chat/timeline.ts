import { splitReasoning } from "./reasoning";
import type { ConversationView } from "@cove/api-contract";
import type { LiveTurn } from "@/lib/chat/live-turn";

export type TimelineEntry = { id: string; title: string; excerpt: string; chapter?: number };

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
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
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
        excerpt: "",
      };
      const time = Date.parse(message.created_at);
      if (!entries.length || entries.length - start >= 5 || time - lastTime >= 3600000) {
        start = entries.length;
        entry.chapter = ++chapter;
      }
      lastTime = time;
      entries.push(entry);
    } else if (message.role === "assistant" && entries.length) {
      const entry = entries[entries.length - 1];
      if (!entry.excerpt || selections.get(entry.id) === message.id) {
        entry.excerpt = summarize(splitReasoning(message.body).answer, 200);
      }
    }
  }
  if (liveTurn && liveTurn.conversationId === view?.id && liveTurn.userMessageId) {
    let entry = entries.find((item) => item.id === liveTurn.userMessageId);
    if (!entry) {
      entry = {
        id: liveTurn.userMessageId,
        title: summarize(liveTurn.userBody, 72),
        excerpt: "",
      };
      entries.push(entry);
    }
    if (!entry.excerpt) {
      const text =
        liveTurn.targets?.find((target) => target.assistantBody)?.assistantBody ??
        liveTurn.assistantBody ??
        "";
      entry.excerpt = summarize(splitReasoning(text, true).answer, 200);
    }
  }
  if (entries.length < 4) for (const entry of entries) delete entry.chapter;
  return entries;
}
