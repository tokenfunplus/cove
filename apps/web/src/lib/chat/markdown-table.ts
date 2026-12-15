// The math pass already protects TeX. Keep escaped pipes, code spans and
// link destinations intact when locating column boundaries.
export function tableRow(source: string): string[] | undefined {
  if (!source.includes("|")) return;
  const line = source.trim();
  const cells: string[] = [];
  let codeTicks = 0;
  let start = 0;
  for (const match of line.matchAll(/\\.|\]\([^\s()]*\)|`+|\|/g)) {
    const token = match[0];
    if (token.startsWith("`")) {
      if (!codeTicks) codeTicks = token.length;
      else if (codeTicks === token.length) codeTicks = 0;
    }
    if (codeTicks || token !== "|") continue;
    if (match.index > 0) cells.push(line.slice(start, match.index).trim());
    start = match.index + 1;
  }
  if (!start || codeTicks) return;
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
