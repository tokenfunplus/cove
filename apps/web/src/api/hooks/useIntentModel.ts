import { useSyncExternalStore } from "react";
import type { IntentModelStatus } from "@cove/api-contract";
import { browserSessionHeaders } from "@/api/client";
import { localSuggestions } from "@/api/local-suggestions";

type Action = "status" | "install" | "update" | "remove";
interface Snapshot {
  model?: IntentModelStatus;
  pending?: Action;
  failed?: boolean;
  message?: string;
}

// The Local Service owns installation state. Never persist an optimistic flag
// in browser preferences, or send a draft while the initial status is unknown.
const listeners = new Set<() => void>();
const initial: Snapshot = {};
let state = initial;

function publish(value: Snapshot) {
  state = value;
  for (const notify of listeners) notify();
}

export async function manageIntentModel(action: Action) {
  if (state.pending) return;
  const previous = state.model;
  publish({ model: previous, pending: action });
  try {
    const model = await localSuggestions.intentModel(action);
    const message = action === "install" ? "Cove Intent installed."
      : action === "remove" ? "Model removed. Your local corrections are saved."
      : action === "update" ? (previous?.revision === model.revision ? "Cove Intent is up to date." : "Update installed.")
      : undefined;
    publish({ model, message });
  } catch {
    const message = action === "status" ? "Could not read the installation status."
      : action === "remove" ? "Could not remove the model. Try again."
      : action === "install" ? "Installation failed. Check your network settings and try again."
      : "Could not verify or download the update. Your current model is still in use.";
    publish({ model: action === "status" ? undefined : previous, failed: true, message });
  }
}

// A status check is local only. Refresh after switching between Cove windows.
function refresh() {
  if (browserSessionHeaders()["X-Cove-Session-Token"]) void manageIntentModel("status");
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) {
    window.addEventListener("focus", refresh);
    refresh();
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) window.removeEventListener("focus", refresh);
  };
}

export function useIntentModel() {
  return useSyncExternalStore(subscribe, () => state, () => initial);
}
