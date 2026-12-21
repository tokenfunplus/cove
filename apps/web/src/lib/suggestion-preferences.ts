import { useIntentModel } from "@/api/hooks/useIntentModel";
import { useSyncExternalStore } from "react";

const changed = "cove:suggestion-preferences";

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(changed, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(changed, refresh);
  };
}

function preference(name: string, initial: boolean) {
  const key = "cove.local-suggestions." + name;
  let fallback: boolean | undefined;
  function read() {
    if (fallback !== undefined) return fallback;
    try {
      const value = window.localStorage.getItem(key);
      return value === null ? initial : value === "true";
    } catch {
      return initial;
    }
  }
  function set(value: boolean) {
    try {
      window.localStorage.setItem(key, String(value));
      fallback = undefined;
    } catch {
      // Keep controls usable when this window cannot persist preferences.
      fallback = value;
    }
    window.dispatchEvent(new Event(changed));
  }
  return { read, set };
}

const automatic = preference("automatic", true);
const extraction = preference("extraction", false);

export function useSuggestionPreferences() {
  const { model } = useIntentModel();
  const enabled = useSyncExternalStore(subscribe, automatic.read);
  const extract = useSyncExternalStore(subscribe, extraction.read);
  return {
    revision: model?.installed ? model.revision : 0,
    automatic: !!model?.installed && enabled,
    extraction: !!model?.installed && extract,
    setAutomatic: automatic.set,
    setExtraction: extraction.set,
  };
}
