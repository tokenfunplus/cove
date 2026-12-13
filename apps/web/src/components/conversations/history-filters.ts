import type { Conversation, ConversationKind, ConversationSearchFilter } from "@cove/api-contract";

export type HistoryFilters = {
  activity: "all" | "today" | "7d" | "30d";
  kind: "all" | ConversationKind;
};
export const defaultHistoryFilters: HistoryFilters = { activity: "all", kind: "all" };
export const historyFiltersStorageKey = "cove:history-filters:v1";

export function parseHistoryFilters(raw: string | null): HistoryFilters {
  try {
    if (raw && raw.length > 512) return defaultHistoryFilters;
    const data: unknown = JSON.parse(raw ?? "null");
    if (!data || typeof data !== "object") return defaultHistoryFilters;
    const value = data as Record<string, unknown>;
    return {
      activity: typeof value.activity === "string" && ["all", "today", "7d", "30d"].includes(value.activity) ? value.activity as HistoryFilters["activity"] : "all",
      kind: value.kind === "chat" || value.kind === "browser" || value.kind === "debate" ? value.kind : "all",
    };
  } catch { return defaultHistoryFilters; }
}

/** Calendar-day boundaries use the browser's local timezone, including DST. */
export function historyQueryFilter(filters: HistoryFilters, now = new Date()): ConversationSearchFilter {
  const result: ConversationSearchFilter = {};
  if (filters.kind !== "all") result.kind = filters.kind;
  if (filters.activity !== "all") {
    const days = filters.activity === "today" ? 1 : filters.activity === "7d" ? 7 : 30;
    result.updatedAfter = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1).toISOString();
  }
  return result;
}

export function conversationKind(conversation: Conversation): ConversationKind {
  return conversation.debate_id ? "debate" : conversation.kind ?? "chat";
}

export function historyCounts(conversations: Conversation[]) {
  const counts = { all: conversations.length, chat: 0, browser: 0, debate: 0 };
  for (const item of conversations) counts[conversationKind(item)]++;
  return counts;
}

export function filterHistory<T extends Conversation>(conversations: T[], filter: ConversationSearchFilter): T[] {
  if (!filter.updatedAfter && !filter.kind) return conversations;
  const cutoff = filter.updatedAfter ? Date.parse(filter.updatedAfter) : undefined;
  return conversations.filter(conversation =>
    (filter.kind === undefined || filter.kind === conversationKind(conversation)) &&
    (cutoff === undefined || Date.parse(conversation.updated_at) >= cutoff),
  );
}
