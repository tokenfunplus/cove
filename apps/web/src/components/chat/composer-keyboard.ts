import { type KeyboardEvent } from "react";

export function shouldSubmitComposerKey(
  event: Pick<KeyboardEvent<HTMLTextAreaElement>, "key" | "shiftKey"> & {
    isComposing?: boolean;
  },
): boolean {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing;
}

export function composerShortcut(event: Pick<KeyboardEvent, "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "repeat">) {
  if (event.altKey || event.metaKey === event.ctrlKey || event.repeat) return;
  if (!event.shiftKey && event.code === "Slash") return "models";
  if (event.shiftKey && event.code === "KeyU") return "files";
}
