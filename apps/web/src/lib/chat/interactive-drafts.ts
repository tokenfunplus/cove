import { useSyncExternalStore } from "react";
// Identifiers only. Draft content stays with the controller that owns it.
const dirty = new Set<string>();
const listeners = new Set<() => void>();
export function setInteractiveDraftDirty(id: string, value: boolean) {
  const before = dirty.has(id);
  if (value) dirty.add(id);
  else dirty.delete(id);
  if (before !== value) for (const listener of listeners) listener();
}
export function useInteractiveDraftWarning(except?: string) {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    () => dirty.size > (except && dirty.has(except) ? 1 : 0),
    () => false,
  );
}
