// Inside a Markdown code span only an equal-length backtick run closes it.
// Backslashes and link syntax have no special meaning here.
export function codeSpanEnd(text: string, start: number, opener: string) {
  const runs = /`+/g;
  runs.lastIndex = start;
  let closing: RegExpExecArray | null;
  while ((closing = runs.exec(text))) {
    if (closing[0] === opener) return runs.lastIndex;
  }
}
