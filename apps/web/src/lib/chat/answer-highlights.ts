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

export function readHighlights(key: string): HighlightRef[] {
  try {
    const refs: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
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

// Use rendered text to keep Markdown punctuation out of quotes and distinguish
// repeated passages. Skip controls, reasoning, math markup and App outputs.
function paragraphs(root: HTMLElement) {
  const blocks = root.querySelectorAll<HTMLElement>(
    ".message__markdown :is(p,h1,h2,h3,li,pre,td,th)",
  );
  let length = 0;
  const parts = [];
  for (const block of blocks) {
    if (
      block.closest("[data-reasoning], [role=alert], [hidden]") ||
      block.querySelector("[data-math],p,li,pre")
    ) continue;
    const text = block.textContent ?? "";
    if (!text) continue;
    parts.push({ block, text, offset: length });
    length += text.length + 1;
  }
  return { parts, length };
}

export function quoteReference(root: HTMLElement, id: string, range: Range): HighlightRef | undefined {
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
  const { parts, length } = paragraphs(root);
  if (length !== ref.length) return;
  const ranges: Range[] = [];
  for (const { block, text, offset } of parts) {
    const from = Math.max(ref.from - offset, 0);
    const to = Math.min(ref.to - offset, text.length);
    if (from >= to) continue;
    const range = rangeWithin(block, from, to);
    if (range) ranges.push(range);
  }
  if (ranges.length) return { ranges, text: ranges.map(range => range.toString()).join("\n") };
}
