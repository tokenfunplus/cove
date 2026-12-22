import { useEffect, useState } from "react";

const bookmarkEvent = "cove:timeline-bookmarks";
const storagePrefix = "cove.timeline.bookmarks.";

function readBookmarks(conversationId: string) {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(storagePrefix + conversationId) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** Persist references only. Message content continues to belong to Conversation History. */
export function useTimelineBookmarks(conversationId: string) {
  const [state, setState] = useState(() => ({ conversationId, ids: readBookmarks(conversationId), sessionOnly: false }));
  useEffect(() => {
    const load = () => setState({ conversationId, ids: readBookmarks(conversationId), sessionOnly: false });
    load();
    const onStorage = (event: StorageEvent) => {
      if (event.key === storagePrefix + conversationId || event.key === null) load();
    };
    window.addEventListener("storage", onStorage);
    // The browser only dispatches storage events to other documents.
    // Keep this tab's outline and rail synchronized even in session mode.
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<typeof state>).detail;
      if (detail?.conversationId === conversationId) setState(detail);
    };
    window.addEventListener(bookmarkEvent, sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(bookmarkEvent, sync);
    };
  }, [conversationId]);

  const ids = state.conversationId === conversationId ? state.ids : [];
  function toggleBookmark(id: string) {
    const next = ids.includes(id) ? ids.filter((saved) => saved !== id) : [...ids, id];
    let sessionOnly = false;
    try {
      if (next.length) window.localStorage.setItem(storagePrefix + conversationId, JSON.stringify(next));
      else window.localStorage.removeItem(storagePrefix + conversationId);
    } catch {
      sessionOnly = true;
    }
    window.dispatchEvent(new CustomEvent(bookmarkEvent, { detail: { conversationId, ids: next, sessionOnly } }));
  }
  return { bookmarkedIds: new Set(ids), toggleBookmark, sessionOnly: state.sessionOnly };
}
