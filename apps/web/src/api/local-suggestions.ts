import type {
  InlineSuggestions,
  IntentKind,
  IntentModelStatus,
  LocalMemory,
  LocalSuggestions,
  LocalRecall,
  PersonalSkill,
  PreparedWebSource,
} from "@cove/api-contract";
import { request } from "./client";

function post<T>(action: string, conversationId: string, projectId: string | undefined, fields: object, signal?: AbortSignal) {
  return request<T>("/api/local-suggestions/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversation_id: conversationId, project_id: projectId, ...fields }),
    signal,
  });
}

type MemoryInput = Pick<LocalMemory, "scope" | "text"> & Partial<Pick<LocalMemory, "id" | "revision">>;

export const localSuggestions = {
  intentModel: (action: "status" | "install" | "update" | "remove") =>
    post<IntentModelStatus>("intent-" + action, "", undefined, action === "status" ? {} : { confirmed: true }),
  skills: (id: string, project?: string, signal?: AbortSignal) =>
    post<PersonalSkill[]>("skills", id, project, {}, signal),
  saveSkill: (id: string, project: string | undefined, skill: PersonalSkill) =>
    post<PersonalSkill>("save-skill", id, project, { skill }),
  deleteSkill: (id: string, project: string | undefined, skill: PersonalSkill) =>
    post<void>("delete-skill", id, project, { id: skill.id, revision: skill.revision }),
  recall: (id: string, project: string | undefined, terms: string[], signal: AbortSignal) =>
    post<LocalRecall>("recall", id, project, { terms }, signal),
  prepareModel: (model: string, signal: AbortSignal) =>
    post<{ready:boolean}>("prepare-model", "", undefined, { model_id: model }, signal),
  transform: (model: string, instruction: string, source: string, signal: AbortSignal) =>
    post<{output:string}>("transform", "", undefined, { model_id: model, instruction, source }, signal),
  inline: (conversationId: string, projectId: string | undefined, query: string,
    automatic: boolean, extraction: boolean, signal: AbortSignal) =>
    post<InlineSuggestions>("inline", conversationId, projectId, { query, automatic, extraction }, signal),
  inspect: (conversationId: string, query: string, semantic: boolean, signal?: AbortSignal, projectId?: string) =>
    post<LocalSuggestions>("inspect", conversationId, projectId, { query: Array.from(query).slice(0, 512).join(""), semantic }, signal),
  save: (conversationId: string, memory: MemoryInput, projectId?: string) =>
    post<LocalMemory>("save", conversationId, projectId, { memory }),
  remove: (conversationId: string, { id, revision }: LocalMemory, projectId?: string) =>
    post<void>("delete", conversationId, projectId, { id, revision }),
  prepare: (conversationId: string, { id, revision }: LocalMemory, signal?: AbortSignal, projectId?: string) =>
    post<PreparedWebSource>("prepare", conversationId, projectId, { id, revision }, signal),
  correct: (conversationId: string, text: string, kinds: IntentKind[], projectId?: string) =>
    post<void>("correct", conversationId, projectId, { text, kinds }),
  reset: (conversationId: string, projectId?: string) => post<void>("reset", conversationId, projectId, { confirmed: true }),
};
