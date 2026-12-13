import { useSyncExternalStore } from "react";

const key = "cove.chat.app-suggestions";
const change = "cove-app-suggestions-changed";
let sessionPreference: boolean | undefined;

function read() {
  try {
    return sessionPreference ?? localStorage.getItem(key) !== "off";
  } catch {
    return sessionPreference ?? true;
  }
}
function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) {
      sessionPreference = undefined;
      notify();
    }
  };
  window.addEventListener(change, notify);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(change, notify);
    window.removeEventListener("storage", storage);
  };
}
export function useAppSuggestionsPreference() {
  return useSyncExternalStore(subscribe, read, () => true);
}
export function setAppSuggestionsPreference(enabled: boolean) {
  try {
    localStorage.setItem(key, enabled ? "on" : "off");
    sessionPreference = undefined;
  } catch {
    sessionPreference = enabled;
  }
  window.dispatchEvent(new Event(change));
}
