import type { BrowserApp } from "@/api/browser-apps";
import { isConversationId } from "./launcher-intent";

export function appPath(id: string) {
  if (!isConversationId(id)) throw new Error("Invalid app copy address");
  return "/apps/" + id;
}

export function miniAppWindowLink(id: string) {
  if (!isConversationId(id)) throw new Error("Invalid app copy address");
  return "cove://window/" + id + "/main";
}

export function readAppRoute(path: string): { id?: string; invalid?: boolean } {
  if (path === "/apps" || path === "/apps/") return {};
  const match = /^\/apps\/([^/]+)(?:\/main)?\/?$/.exec(path);
  return match && isConversationId(match[1])
    ? { id: match[1] }
    : { invalid: true };
}

export function subscribeAddress(change: () => void) {
  window.addEventListener("popstate", change);
  return () => window.removeEventListener("popstate", change);
}

export function mentionAt(text: string, caret: number) {
  const match = /(?:^|\s)@([^\s@]{0,60})$/.exec(text.slice(0, caret));
  return match
    ? { start: caret - match[1].length - 1, end: caret, query: match[1] }
    : undefined;
}

export function findApps(
  apps: BrowserApp[],
  query: string,
  recent: string[] = [],
) {
  const search = query.trim().toLocaleLowerCase();
  return apps
    .filter(
      (app) =>
        app.enabled &&
        [
          app.name,
          app.manifest.name,
          app.manifest.publisher,
          app.manifest.description ?? "",
        ].some((value) => value.toLocaleLowerCase().includes(search)),
    )
    .sort((a, b) => {
      const rank = (id: string) => {
        const index = recent.indexOf(id);
        return index < 0 ? recent.length : index;
      };
      return rank(a.id) - rank(b.id) || a.name.localeCompare(b.name);
    });
}

const preferenceKey = "cove.app-workspace.v1";
export type AppPreferences = { pinned: string[]; recent: string[] };
export function readAppPreferences(): AppPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(preferenceKey) ?? "{}");
    const ids = (list: unknown) =>
      Array.isArray(list)
        ? [...new Set(list.filter(isConversationId))].slice(0, 100)
        : [];
    return { pinned: ids(value.pinned), recent: ids(value.recent) };
  } catch {
    return { pinned: [], recent: [] };
  }
}
export function saveAppPreferences(value: AppPreferences) {
  try {
    localStorage.setItem(preferenceKey, JSON.stringify(value));
  } catch {
    /* Browsing remains usable without storage. */
  }
}
export function rememberApp(id: string) {
  const value = readAppPreferences();
  saveAppPreferences({
    ...value,
    recent: [id, ...value.recent.filter((item) => item !== id)].slice(0, 100),
  });
}
