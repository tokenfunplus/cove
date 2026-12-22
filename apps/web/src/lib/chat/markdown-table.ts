import { codeSpanEnd } from "./markdown-code";

// The math pass already protects TeX. Keep escaped pipes, code spans and
// link destinations intact when locating column boundaries.
export function tableRow(source: string): string[] | undefined {
  if (!source.includes("|")) return;
  const line = source.trim();
  const cells: string[] = [];
  const syntax = /\\.|\]\([^\s()]*\)|`+|\|/g;
  let start = 0;
  let match: RegExpExecArray | null;
  while ((match = syntax.exec(line))) {
    const token = match[0];
    if (token.startsWith("`")) {
      const end = codeSpanEnd(line, syntax.lastIndex, token);
      if (end === undefined) return;
      syntax.lastIndex = end;
      continue;
    }
    if (token !== "|") continue;
    if (match.index > 0) cells.push(line.slice(start, match.index).trim());
    start = match.index + 1;
  }
  if (!start) return;
  if (start < line.length) cells.push(line.slice(start).trim());
  return cells.map(text => text.replaceAll("\\|", "|"));
}

export function tableHeader(line: string, divider?: string) {
  if (!divider?.includes("|") || !divider.includes("-") || !/^[\s:|-]+$/.test(divider)) return;
  const headers = tableRow(line);
  const rules = tableRow(divider);
  if (!headers?.length || rules?.length !== headers.length || !rules.every(rule => /^:?-+:?$/.test(rule))) return;
  const align = rules.map(rule => {
    if (!rule.endsWith(":")) return "text-start";
    return rule.startsWith(":") ? "text-center" : "text-end";
  });
  return { headers, align };
}
