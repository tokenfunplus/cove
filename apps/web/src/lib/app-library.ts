import type { BrowserApp } from "@/api/browser-apps";
import type { AppPreferences } from "./browser-app-workspace";
import { isConversationId } from "./launcher-intent";

export const libraryKey = "cove.app-library.v1";
export type LibraryLayout = {
  groups: string[];
  membership: Record<string, string>;
  order: string[];
  automatic: boolean;
  display?: "grid" | "list";
};
export type LibraryView = "all" | "pinned" | "recent" | { group: string };

export function readLayout(): LibraryLayout {
  const defaults = { groups: ["Reading", "Productivity", "Games"], membership: {}, order: [], automatic: true };
  try {
    const saved = JSON.parse(localStorage.getItem(libraryKey) ?? "{}");
    const groups = Array.isArray(saved.groups)
      ? [...new Set<string>(saved.groups.filter((group: unknown) => typeof group === "string" && group.trim() && group.length <= 48))]
      : defaults.groups;
    return {
      groups,
      membership: Object.fromEntries(Object.entries(saved.membership ?? {}).filter(
        (pair): pair is [string, string] => isConversationId(pair[0]) && typeof pair[1] === "string" && groups.includes(pair[1]),
      )),
      order: Array.isArray(saved.order) ? [...new Set<string>(saved.order.filter(isConversationId))] : [],
      automatic: saved.automatic !== false,
      display: saved.display === "list" ? "list" : "grid",
    };
  } catch {
    return defaults;
  }
}

export function orderedApps(apps: BrowserApp[], prefs: AppPreferences, layout: LibraryLayout, view: LibraryView) {
  const pinned = new Set(prefs.pinned);
  const recent = new Map(prefs.recent.map((id, index) => [id, index]));
  const manual = new Map(layout.order.map((id, index) => [id, index]));
  return apps.filter(({ id }) => {
    if (view === "recent") return recent.has(id);
    if (view === "pinned") return pinned.has(id);
    if (view === "all") return true;
    return layout.membership[id] === view.group;
  }).sort((a, b) => {
    const recency = (recent.get(a.id) ?? recent.size) - (recent.get(b.id) ?? recent.size);
    if (view === "recent") return recency;
    return (manual.get(a.id) ?? manual.size) - (manual.get(b.id) ?? manual.size)
      || Number(pinned.has(b.id)) - Number(pinned.has(a.id))
      || recency || a.name.localeCompare(b.name);
  });
}

// Reordering a filtered view leaves every hidden app in its original slot.
export function moveApp(all: BrowserApp[], visible: BrowserApp[], from: string, to: string) {
  const ids = visible.map(app => app.id);
  const slots = new Set(ids);
  const start = ids.indexOf(from), end = ids.indexOf(to);
  if (start < 0 || end < 0 || start === end) return;
  ids.splice(start, 1);
  ids.splice(end, 0, from);
  let index = 0;
  return all.map(app => slots.has(app.id) ? ids[index++] : app.id);
}
