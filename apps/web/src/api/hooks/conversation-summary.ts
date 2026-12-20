import type { Conversation, ConversationView } from "@cove/api-contract";
import type { QueryClient } from "@tanstack/react-query";
import { conversationKeys } from "@/api/queryKeys";

// Never copy messages or history indexes into a sidebar cache. Pin and
// archive order use server-only timestamps, so preserve their positions.
export function syncConversationSummary(cache: QueryClient, view: ConversationView, archived: boolean) {
  const sidebar = conversationKeys.list(archived);
  // The paged sidebar excludes projects. Filters and the branch tree share
  // a complete list, and each project also has its own independent cache.
  const scoped = view.project_id ? [...sidebar, view.project_id] : sidebar;
  for (const query of [scoped, conversationKeys.completeList(archived)]) {
    const items = cache.getQueryData<Conversation[]>(query);
    if (!items) continue;
    const at = items.findIndex(row => row.id === view.id);
    const row = items[at];
    if (!row || !!view.archived !== archived || !!row.pinned !== !!view.pinned || row.project_id !== view.project_id) {
      void cache.invalidateQueries({ queryKey: query, exact: true });
      continue;
    }
    const { title, updated_at } = view;
    if ((row.title === title && row.updated_at === updated_at) ||
        Date.parse(row.updated_at) > Date.parse(updated_at)) continue;
    const next = items.slice();
    const updated = { ...row, title, updated_at };
    next.splice(at, 1);
    const before = archived || row.pinned ? at : next.findIndex(item =>
      !item.pinned && (Date.parse(item.updated_at) < Date.parse(updated_at) ||
        (item.updated_at === updated_at && item.id < updated.id)));
    next.splice(before < 0 ? next.length : before, 0, updated);
    cache.setQueryData(query, next);
  }
}
