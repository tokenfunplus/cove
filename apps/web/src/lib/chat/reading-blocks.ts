export type Passage = { text: string; heading?: string; code?: string };
export function passages(body: string) {
  const pieces: Passage[] = [];
  let pending: string[] = [];
  let fence = "",
    math = "";
  function flush() {
    const text = pending.join("\n").trim();
    if (text) {
      const code = text.match(/^\s*(?:`{3,}|~{3,})([^\n]*)/)?.[1];
      pieces.push({
        text,
        heading: text.match(/^#{1,3}\s+([^\n]+)$/)?.[1],
        code: code === undefined ? undefined : code.trim() || "Code",
      });
    }
    pending = [];
  }
  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    if (fence) {
      pending.push(line);
      if (line.trim().startsWith(fence) && [...line.trim()].every((c) => c === fence[0])) {
        flush();
        fence = "";
      }
      continue;
    }
    if (math) {
      pending.push(line);
      if (line.includes(math)) {
        flush();
        math = "";
      }
      continue;
    }
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      flush();
      fence = marker[1];
      pending.push(line);
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (/^#{1,3}\s/.test(line)) {
      flush();
      pending.push(line);
      flush();
      continue;
    }
    const formula = line.trimStart();
    if (formula.startsWith("$$") && !formula.slice(2).includes("$$")) math = "$$";
    if (formula.startsWith("\\[") && !formula.includes("\\]")) math = "\\]";
    pending.push(line);
  }
  flush();
  return pieces;
}

// Keep offsets in the original answer, including CRLF line endings. Never match
// an earlier occurrence in hidden reasoning or an unrelated passage.
export function passageOffsets(body: string, prose: string, parts: Passage[]) {
  const start = body.lastIndexOf(prose);
  if (start < 0) return [];
  let cursor = 0;
  const normalized = prose.replace(/\r\n?/g, "\n");
  const offsets: number[] = [];
  if (normalized.length !== prose.length) {
    for (let i = 0; i < prose.length; i++) {
      offsets.push(i);
      if (prose[i] === "\r" && prose[i + 1] === "\n") i++;
    }
    offsets.push(prose.length);
  }
  const raw = (i: number) => start + (offsets[i] ?? i);
  return parts.map(({ text }) => {
    const index = normalized.indexOf(text, cursor);
    if (index < 0) return;
    cursor = index + text.length;
    return { from: raw(index), to: raw(cursor) };
  });
}
