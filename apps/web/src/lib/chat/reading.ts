const readingPrefix = "cove.reading.";
export type Position = { key: string; index: number; offset: number };
export function readPosition(chat: string): Position | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(readingPrefix + chat) ?? "null");
    if (
      typeof saved?.key === "string" &&
      Number.isSafeInteger(saved.index) &&
      Number.isFinite(saved.offset)
    )
      return saved;
  } catch {
    /* A broken or unavailable entry falls back to the latest message. */
  }
}
export function savePosition(chat: string, value?: Position) {
  try {
    if (value) localStorage.setItem(readingPrefix + chat, JSON.stringify(value));
    else localStorage.removeItem(readingPrefix + chat);
  } catch {
    /* Position restoration is optional. */
  }
}
export function removeReadingData(ids?: string[]) {
  const prefixes = [readingPrefix, "cove.memory-origin.", "cove.preferred.", "cove.decisions."];
  try {
    for (const key of Object.keys(localStorage)) {
      if (
        prefixes.some(
          (prefix) => key.startsWith(prefix) && (!ids || ids.includes(key.slice(prefix.length))),
        )
      )
        localStorage.removeItem(key);
    }
  } catch {
    /* Ignore unavailable browser storage. */
  }
}
