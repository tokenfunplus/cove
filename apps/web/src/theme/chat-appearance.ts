import { useSyncExternalStore } from "react";

export const chatChoices = {
  font: ["sans", "serif", "mono"],
  width: ["narrow", "standard", "wide"],
  bubble: ["tinted", "mint", "neutral"],
  background: ["plain", "mist", "dots"],
} as const;

export type ChatAppearance = {
  [K in keyof typeof chatChoices]: (typeof chatChoices)[K][number];
} & {
  visualReplies: boolean;
  followUpSuggestions: boolean;
};

export const defaultChatAppearance: ChatAppearance = {
  font: "sans",
  width: "standard",
  bubble: "tinted",
  background: "plain",
  visualReplies: true,
  followUpSuggestions: true,
};

const key = "cove.appearance.chat";
let current = defaultChatAppearance;
const listeners = new Set<() => void>();

function read(): ChatAppearance {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
    return {
      font: chatChoices.font.find(value => value === saved.font) ?? defaultChatAppearance.font,
      width: chatChoices.width.find(value => value === saved.width) ?? defaultChatAppearance.width,
      bubble: chatChoices.bubble.find(value => value === saved.bubble) ?? defaultChatAppearance.bubble,
      background: chatChoices.background.find(value => value === saved.background) ?? defaultChatAppearance.background,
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
  root.chatFont = value.font;
  root.chatWidth = value.width;
  root.chatBubble = value.bubble;
  root.chatBackground = value.background;
  for (const listener of listeners) listener();
}

export function initializeChatAppearance() {
  apply(read());
  const sync = (event: StorageEvent) => {
    if (event.key === key || event.key === null) apply(read());
  };
  window.addEventListener("storage", sync);
  return () => window.removeEventListener("storage", sync);
}

export function setChatAppearance(changes: Partial<ChatAppearance>) {
  apply({ ...current, ...changes });
  try {
    localStorage.setItem(key, JSON.stringify(current));
  } catch {
    // Keep the selected presentation in this window if storage is unavailable.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useChatAppearance() {
  return useSyncExternalStore(subscribe, () => current, () => defaultChatAppearance);
}
