import { useSyncExternalStore } from "react";
import { withStorageLock } from "@/lib/storage-lock";

export const chatChoices = {
  font: ["sans", "serif", "mono"],
  size: ["small", "medium", "large"],
  width: ["narrow", "standard", "wide"],
  bubble: ["tinted", "mint", "neutral"],
  background: ["plain", "mist", "dots"],
} as const;

export type ChatAppearance = {
  [K in keyof typeof chatChoices]: (typeof chatChoices)[K][number];
} & {
  motion: boolean;
  visualReplies: boolean;
  followUpSuggestions: boolean;
};

export const defaultChatAppearance: ChatAppearance = {
  font: "sans",
  size: "medium",
  width: "standard",
  bubble: "tinted",
  background: "plain",
  motion: true,
  visualReplies: true,
  followUpSuggestions: true,
};

const key = "cove.appearance.chat";
let current = defaultChatAppearance;
let pending: Partial<ChatAppearance> = {};
let saving = false;
const listeners = new Set<() => void>();

function read(): ChatAppearance {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
    return {
      font: chatChoices.font.find(value => value === saved.font) ?? defaultChatAppearance.font,
      size: chatChoices.size.find(value => value === saved.size) ?? defaultChatAppearance.size,
      width: chatChoices.width.find(value => value === saved.width) ?? defaultChatAppearance.width,
      bubble: chatChoices.bubble.find(value => value === saved.bubble) ?? defaultChatAppearance.bubble,
      background: chatChoices.background.find(value => value === saved.background) ?? defaultChatAppearance.background,
      motion: saved.motion !== false,
      visualReplies: saved.visualReplies !== false,
      followUpSuggestions: saved.followUpSuggestions !== false,
    };
  } catch {
    return defaultChatAppearance;
  }
}

function apply(value: ChatAppearance) {
  current = value;
  const root = document.documentElement.dataset;
  root.chatMotion = value.motion ? "on" : "off";
  root.chatFont = value.font;
  root.chatSize = value.size;
  root.chatWidth = value.width;
  root.chatBubble = value.bubble;
  root.chatBackground = value.background;
  for (const listener of listeners) listener();
}

export function initializeChatAppearance() {
  apply(read());
  const sync = (event: StorageEvent) => {
    if (event.key === key || event.key === null) apply({ ...read(), ...pending });
  };
  window.addEventListener("storage", sync);
  return () => window.removeEventListener("storage", sync);
}

export function setChatAppearance(changes: Partial<ChatAppearance>) {
  pending = { ...pending, ...changes };
  if (!saving) {
    saving = true;
    void withStorageLock(key, () => {
      saving = false;
      const next = { ...read(), ...pending };
      try {
        localStorage.setItem(key, JSON.stringify(next));
        pending = {};
      } catch {
        // Retain unsaved fields when a later edit retries the write.
      }
      apply(next);
    });
  }
  // Keep the preview responsive while another window owns the lock.
  if (saving) apply({ ...current, ...changes });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useChatAppearance() {
  return useSyncExternalStore(subscribe, () => current, () => defaultChatAppearance);
}
