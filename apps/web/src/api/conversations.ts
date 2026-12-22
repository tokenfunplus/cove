import { fetchLocalService, request } from "@/api/client";
import {
  type Conversation,
  type ConversationUpdateInput,
  type ConversationView,
  type ConversationWireView,
  type ConversationSearchResult,
  type ConversationSearchFilter,
} from "@cove/api-contract";

export function searchConversations(query: string, archived = false, signal?: AbortSignal, filters: ConversationSearchFilter = {}): Promise<ConversationSearchResult[]> {
  const parameters = new URLSearchParams({ q: query, archived: String(archived) });
  if (filters.projectId !== undefined) parameters.set("project_id", filters.projectId);
  if (filters.kind) parameters.set("kind", filters.kind);
  if (filters.updatedAfter) parameters.set("updated_after", filters.updatedAfter);
  return request(`/api/conversations/search?${parameters}`, { signal });
}

export function getConversations(
  options: { archived?: boolean; projectId?: string; sidebarOffset?: number } = {}, signal?: AbortSignal,
): Promise<Conversation[]> {
  const params = new URLSearchParams(); if(options.archived)params.set("archived","true");if(options.projectId!==undefined)params.set("project_id",options.projectId);
  if (options.sidebarOffset !== undefined) {
    params.set("sidebar_limit", "101");
    params.set("offset", String(options.sidebarOffset));
  }
  const query=params.size?`?${params}`:"";
  return request<Conversation[]>(`/api/conversations${query}`, { signal });
}

export function hydrateConversation(view: ConversationWireView): ConversationView {
  const {project_contexts: contexts, ...rest} = view;
  const hydrate = (batch: import("@cove/api-contract").GenerationBatch) => {
    if (!batch.project_context_id) return batch;
    const project = contexts?.[batch.project_context_id] ?? batch.project_context;
    if (!project) throw new Error("The saved project context is unavailable.");
    return {...batch, project_context:project};
  };
  return {...rest, generation_batches:rest.generation_batches?.map(hydrate),
    ...(rest.active_generation_batch ? {active_generation_batch:hydrate(rest.active_generation_batch)} : {})};
}
type HistoryCursor = { start: string } | { before: string } | { around: string };
export type HistoryPage = { turns: number; cursor?: HistoryCursor };

// Unqualified reads are complete snapshots for exports and explicit reviews.
export async function getConversation(id: string, page?: HistoryPage, signal?: AbortSignal): Promise<ConversationView> {
  const params = page && new URLSearchParams({ turns: String(page.turns), compact: "1", ...page.cursor });
  const path = `/api/conversations/${encodeURIComponent(id)}${params ? "?" + params : ""}`;
  return hydrateConversation(await request<ConversationWireView>(path, { signal }));
}

// Ask the Local Service directly. A cached view can outlive a deletion in another tab.
export async function conversationExists(id: string): Promise<boolean | undefined> {
  try {
    const response = await fetchLocalService(`/api/conversations/${encodeURIComponent(id)}`, {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (response.status === 404) return false;
    if (response.ok) return true;
  } catch {
    // A temporary failure cannot establish whether a conversation was deleted.
  }
}

export function deleteConversation(id: string): Promise<void> {
  return request<void>(`/api/conversations/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function clearChatData(): Promise<void> {
  return request<void>("/api/data", { method: "DELETE" });
}

export function createConversation(title = "", membership?: { project_id?: string; source_conversation_id?: string }): Promise<Conversation> {
  return request<Conversation>("/api/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, ...membership }),
  });
}

export function renameConversation(id: string, title: string): Promise<void> {
  return updateConversation(id, { title });
}

export function updateConversation(
  id: string,
  input: ConversationUpdateInput,
): Promise<void> {
  return request<void>(`/api/conversations/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}
