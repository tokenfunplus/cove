import { removeReadingData } from "./reading";
import { withStorageLock } from "@/lib/storage-lock";

export const highlightPrefix = "cove.chat.highlights.";
const deletionListeners = new Set<(keys?: Set<string>) => void>();

// A tab without Web Locks can finish an existence check started before
// another tab cleaned up. Invalidate those checks without retaining chat IDs.
const cleanupKey = "cove.chat.highlight-cleanup";

export function highlightCleanupVersion() {
  try {
    return localStorage.getItem(cleanupKey);
  } catch {
    return undefined;
  }
}

export function onHighlightsDeleted(listener: (keys?: Set<string>) => void) {
  deletionListeners.add(listener);
  return () => { deletionListeners.delete(listener); };
}

// Use the same lock as saves, including when a queued write has no key yet.
// Only remove this feature's references after the service confirms deletion.
export function removeHighlights(conversationIds?: string[]) {
  removeReadingData(conversationIds);
  const keys = conversationIds && new Set(conversationIds.map(id => highlightPrefix + id));
  return withStorageLock(highlightPrefix, () => {
    try {
      const stored = keys ?? Object.keys(localStorage).filter(key => key.startsWith(highlightPrefix));
      for (const key of stored) localStorage.removeItem(key);
      localStorage.setItem(cleanupKey, crypto.randomUUID());
    } catch {
      // Storage may be unavailable. Still forget window-only references.
    }
    for (const listener of deletionListeners) listener(keys);
  });
}

/** Only references belong in browser storage. Offsets are UTF-16, like DOM Range. */
export type HighlightRef = {
  id: string;
  kind: "answer" | "quote" | "idea";
  from: number;
  to: number;
  length: number;
};

export function highlightKey(item: HighlightRef) {
  return [item.id, item.kind, item.from, item.to, item.length].join(":");
}

export function readHighlights(key: string): HighlightRef[] | undefined {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    // An unreadable list must not be treated as empty by a writer.
    return undefined;
  }
  try {
    const refs: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(refs)) return [];
    const valid = new Map<string, HighlightRef>();
    for (const ref of refs) {
      if (!ref || typeof ref !== "object") continue;
      const { id, kind, from, to, length } = ref;
      if (
        typeof id !== "string" || !id ||
        !["answer", "quote", "idea"].includes(kind) ||
        ![from, to, length].every(Number.isSafeInteger) ||
        from < 0 || from >= to || to > length ||
        (kind === "answer" && (from !== 0 || to !== length))
      ) continue;
      const item: HighlightRef = { id, kind, from, to, length };
      valid.set(highlightKey(item), item);
    }
    return Array.from(valid.values());
  } catch {
    return [];
  }
}

export function writeHighlights(key: string, entries: HighlightRef[]) {
  try {
    if (entries.length) window.localStorage.setItem(key, JSON.stringify(entries));
    else window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

// Use rendered text to keep Markdown punctuation out of quotes and distinguish
// repeated passages. The visual view is not part of the original Markdown.
function paragraphs(root: HTMLElement, skipMathBlocks = false) {
  const blocks = root.querySelectorAll<HTMLElement>(
    ".message__markdown :is(p,h1,h2,h3,li,pre,td,th)",
  );
  let length = 0;
  const parts = [];
  for (const block of blocks) {
    if (
      block.closest("[data-reasoning], [role=alert], [data-visual-content], [hidden]:not([data-quote-source])") ||
      block.querySelector("p,li,pre") ||
      (skipMathBlocks && block.querySelector("[data-math]"))
    ) continue;
    const text = block.textContent ?? "";
    if (!text) continue;
    parts.push({ block, text, offset: length });
    length += text.length + 1;
  }
  return { parts, length };
}

function intersectsMath(root: HTMLElement, range: Range) {
  for (const formula of root.querySelectorAll("[data-math]")) {
    if (range.intersectsNode(formula)) return true;
  }
  return false;
}

export function quoteReference(root: HTMLElement, id: string, range: Range): HighlightRef | undefined {
  if (intersectsMath(root, range)) return;
  const { parts, length } = paragraphs(root);
  let from: number | undefined;
  let to = 0;
  const pieces: string[] = [];
  for (const { block, offset } of parts) {
    if (!range.intersectsNode(block)) continue;
    const clipped = document.createRange();
    clipped.selectNodeContents(block);
    let start = 0;
    if (block.contains(range.startContainer)) {
      const prefix = clipped.cloneRange();
      prefix.setEnd(range.startContainer, range.startOffset);
      start = prefix.toString().length;
      clipped.setStart(range.startContainer, range.startOffset);
    }
    if (block.contains(range.endContainer))
      clipped.setEnd(range.endContainer, range.endOffset);
    const piece = clipped.toString();
    if (!piece.trim()) continue;
    from ??= offset + start + piece.length - piece.trimStart().length;
    to = offset + start + piece.trimEnd().length;
    pieces.push(piece);
  }
  // Never silently save only part of a selection crossing unsupported content.
  const compact = (text: string) => text.replace(/\s/g, "");
  if (from === undefined || compact(pieces.join("")) !== compact(range.toString())) return;
  return { id, kind: "quote", from, to, length };
}

function rangeWithin(block: HTMLElement, from: number, to: number) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const end = offset + (node.textContent?.length ?? 0);
    if (from >= offset && from < end) range.setStart(node, from - offset);
    if (to <= end) {
      range.setEnd(node, to - offset);
      return range;
    }
    offset = end;
  }
}

export function resolveQuote(root: HTMLElement, ref: HighlightRef) {
  let layout = paragraphs(root);
  // Earlier references omitted the whole paragraph containing a formula.
  if (layout.length !== ref.length && root.querySelector("[data-math]")) layout = paragraphs(root, true);
  if (layout.length !== ref.length) return;
  const ranges: Range[] = [];
  for (const { block, text, offset } of layout.parts) {
    const from = Math.max(ref.from - offset, 0);
    const to = Math.min(ref.to - offset, text.length);
    if (from >= to) continue;
    const range = rangeWithin(block, from, to);
    if (range) ranges.push(range);
  }
  if (!ranges.length) return;
  const span = ranges[0].cloneRange();
  const last = ranges.at(-1)!;
  span.setEnd(last.endContainer, last.endOffset);
  if (intersectsMath(root, span)) return;
  return { ranges, text: ranges.map(range => range.toString()).join("\n") };
}
