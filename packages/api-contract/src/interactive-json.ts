// Plain responses need to detect card blocks without loading the component
// catalogs and validation rules used by the interactive renderer.
export const fail = (): never => {
  throw new Error("Interactive card is invalid or unsupported.");
};
export const bytes = (s: string) => new TextEncoder().encode(s).length;

// A small JSON reader preserves duplicate-key/depth checks before JSON.parse
// could discard information. No expression or application code is evaluated.
export function parseCardJSON(source: string, visual = false): unknown {
  if (bytes(source) > 32768) fail();
  let pos = 0;
  const ws = () => {
    while (pos < source.length && " \t\r\n".includes(source[pos])) pos++;
  };
  const read = (depth: number): unknown => {
    ws();
    if (depth > 16) return fail();
    const c = source[pos++];
    if (c === "{") {
      const m: Record<string, unknown> = Object.create(null);
      ws();
      if (source[pos] === "}") {
        pos++;
        return m;
      }
      do {
        ws();
        if (source[pos] !== '"') fail();
        const k = read(depth + 1) as string;
        ws();
        if (source[pos++] !== ":" || Object.hasOwn(m, k)) fail();
        m[k] = read(depth + 1);
        ws();
        const next = source[pos++];
        if (next === "}") return m;
        if (next !== ",") fail();
      } while (pos < source.length);
      return fail();
    }
    if (c === "[") {
      const a: unknown[] = [];
      ws();
      if (source[pos] === "]") {
        pos++;
        return a;
      }
      do {
        a.push(read(depth + 1));
        ws();
        const next = source[pos++];
        if (next === "]") return a;
        if (next !== ",") fail();
      } while (pos < source.length);
      return fail();
    }
    if (c === '"') {
      const start = pos - 1;
      let escaped = false;
      while (pos < source.length) {
        const ch = source[pos++];
        if (ch === '"' && !escaped) {
          const s = JSON.parse(source.slice(start, pos)) as string;
          if (
            [...s].some(
              (c) =>
                c === "\ufffd" || (c.length === 1 && /[\ud800-\udfff]/.test(c)),
            )
          )
            fail();
          return s;
        }
        if (ch === "\\" && !escaped) escaped = true;
        else escaped = false;
      }
      return fail();
    }
    pos--;
    const pattern = visual
      ? /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d{1,2})?)/
      : /^(?:true|false|null|-?(?:0|[1-9]\d*))/;
    const match = pattern.exec(source.slice(pos));
    if (!match) return fail();
    pos += match[0].length;
    const value = JSON.parse(match[0]);
    if (typeof value === "number" && !Number.isSafeInteger(value) && !(visual && value >= 0 && value < 1e9)) fail();
    return value;
  };
  const result = read(0);
  ws();
  if (pos !== source.length) fail();
  return result;
}
