import type { SavedVisual } from "@cove/api-contract";
import { request } from "./client";
export const appListKey = ["local-visual-apps"];
const apps = "/api/visual-apps";
function path(id: string, app: boolean) {
  const key = encodeURIComponent(id);
  return app ? apps + "/" + key : "/api/generations/" + key + "/visual-state";
}
function post(input: unknown, method = "POST") {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) };
}
export const visualStorage = {
  list: (signal: AbortSignal) => request<SavedVisual[]>(apps, { signal }),
  read: (id: string, app: boolean, signal: AbortSignal) =>
    request<SavedVisual>(path(id, app), { signal }),
  create: (generation_id: string, title: string, state: unknown) =>
    request<SavedVisual>(apps, post({ generation_id, title, state })),
  save: (id: string, app: boolean, revision: number, state: unknown) =>
    request<SavedVisual>(path(id, app), post({ revision, state })),
  delete: (id: string, app: boolean, revision: number) =>
    request(path(id, app), post({ revision }, "DELETE")),
};
