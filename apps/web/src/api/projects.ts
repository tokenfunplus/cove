import { getConversations, hydrateConversation } from "@/api";
import { request } from "./client";
import type {
  AttachmentInput,
  ConversationView,
  ConversationWireView,
  Project,
} from "@cove/api-contract";
export const projectKeys = ["projects"] as const;
export function setProjectLocalOnly(id: string, local: boolean) {
  return request<{ local: boolean }>(`/api/privacy/projects/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ local }),
  });
}
export function getProjects(): Promise<Project[]> {
  return request("/api/projects");
}
export function getProject(id: string): Promise<Project> {
  return request(`/api/projects/${encodeURIComponent(id)}`);
}
export function saveProject(
  input: Pick<
    Project,
    "name" | "description" | "instructions" | "background"
  > & { id?: string; revision?: number },
): Promise<Project> {
  const { id, ...body } = input;
  return request(`/api/projects${id ? `/${encodeURIComponent(id)}` : ""}`, {
    method: id ? "PATCH" : "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}
export function addProjectSource(
  id: string,
  revision: number,
  input: { file?: AttachmentInput; web_source_token?: string },
): Promise<Project> {
  return request(`/api/projects/${encodeURIComponent(id)}/sources`, {
    method: "POST",
    body: JSON.stringify({ revision, ...input }),
    headers: { "Content-Type": "application/json" },
  });
}
export function removeProjectSource(
  id: string,
  source: string,
  revision: number,
): Promise<Project> {
  return request(
    `/api/projects/${encodeURIComponent(id)}/sources/${encodeURIComponent(source)}/remove`,
    {
      method: "POST",
      body: JSON.stringify({ revision }),
      headers: { "Content-Type": "application/json" },
    },
  );
}
// The two lists can race with archiving. Match the exact set confirmed by
// the user, using the service's SHA-256 of the sorted JSON array of IDs.
export async function getConfirmedProjectMembers(project: Project): Promise<string[] | undefined> {
  if (project.conversation_count === 0) return [];
  const lists = await Promise.all([false, true].map(archived =>
    getConversations({ projectId: project.id, archived }),
  ));
  const ids = [...new Set(lists.flat().map(chat => chat.id))].sort();
  if (ids.length !== project.conversation_count) return;
  const bytes = new TextEncoder().encode(JSON.stringify(ids));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const token = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  return token === project.membership_token ? ids : undefined;
}

export function deleteProject(
  id: string,
  revision: number,
  deleteConversations: boolean,
  membershipToken: string,
  libraryToken?: string,
  confirmLocalExit = false,
): Promise<void> {
  return request(`/api/projects/${encodeURIComponent(id)}`, {
    method: "DELETE",
    body: JSON.stringify({
      revision,
      delete_conversations: deleteConversations,
      membership_token: membershipToken,
      library_token: libraryToken,
      ...(confirmLocalExit && { confirm_local_exit: true }),
    }),
    headers: { "Content-Type": "application/json" },
  });
}
export function moveProjectConversation(
  id: string,
  project: string,
  revision: number,
  confirmLocalExit = false,
): Promise<ConversationView> {
  return request<ConversationWireView>(
    `/api/conversations/${encodeURIComponent(id)}/project`,
    {
      method: "POST",
      body: JSON.stringify({
        project_id: project,
        membership_revision: revision,
        ...(confirmLocalExit && { confirm_local_exit: true }),
      }),
      headers: { "Content-Type": "application/json" },
    },
  ).then(hydrateConversation);
}

export function setProjectSourceUsage(id:string,source:string,revision:number,usage:"always"|"search"):Promise<Project>{
return request(`/api/projects/${encodeURIComponent(id)}/sources/${encodeURIComponent(source)}/usage`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({revision,usage})});
}
