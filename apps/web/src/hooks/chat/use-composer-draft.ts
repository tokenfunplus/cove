import { useEffect, useSyncExternalStore, type SetStateAction } from "react";

// A workspace can own two independent composers (Chat and Ask). Their in-memory
// drafts must outlive a hidden input, without invalidating the workspace on input.
export function createComposerDraft(initial = "") {
  let text = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => text,
    set(value: SetStateAction<string>) {
      const next = typeof value === "function" ? value(text) : value;
      if (next === text) return;
      text = next;
      for (const notify of listeners) notify();
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}

export type ComposerDraft = ReturnType<typeof createComposerDraft>;
type DraftSource = ComposerDraft | string;
const staticDraft = () => () => {};

export function readDraft(source: DraftSource) {
  return typeof source === "string" ? source : source.get();
}

export function useDraftText(source: DraftSource) {
  const read = () => readDraft(source);
  return useSyncExternalStore(
    typeof source === "string" ? staticDraft : source.subscribe,
    read,
    read,
  );
}

// Suggestions hide as soon as typing starts, but whitespace alone does not
// disable editing a previous turn or require a discard confirmation.
export function useDraftPresence(source: DraftSource) {
  const presence = (): "empty" | "blank" | "text" => {
    const text = readDraft(source);
    return !text ? "empty" : text.trim() ? "text" : "blank";
  };
  return useSyncExternalStore(
    typeof source === "string" ? staticDraft : source.subscribe,
    presence,
    presence,
  );
}

export function useDraftProtection(draft: ComposerDraft, otherDirty: boolean) {
  useEffect(() => {
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    let protectedDraft = false;
    function update() {
      const dirty = otherDirty || Boolean(draft.get().trim());
      if (dirty === protectedDraft) return;
      protectedDraft = dirty;
      if (dirty) window.addEventListener("beforeunload", protect);
      else window.removeEventListener("beforeunload", protect);
    }
    update();
    const unsubscribe = draft.subscribe(update);
    return () => {
      unsubscribe();
      window.removeEventListener("beforeunload", protect);
    };
  }, [draft, otherDirty]);
}
