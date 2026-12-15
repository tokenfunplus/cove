import { fromMarkdown } from "mdast-util-from-markdown";

// These projections only change the reading view of complete, plain-text
// answers. Unknown markup, nested content and ambiguous times stay in Markdown.
type Idea = { title: string; description: string };
type Activity = { start: number; end?: number; label: string };
type Agenda = { kind: "agenda"; activities: Activity[]; meridiem: boolean };
export type RichReplyData = { intro: string; heading?: string; outro: string } & (
  | { kind: "ideas"; ideas: Idea[] }
  | Agenda
);

const creative = /\b(?:brainstorm|naming|taglines?|slogans?|name (?:our|my|this)|(?:name|title) ideas|(?:ideas?|names?|titles?) for|what (?:should|could|can) (?:we|i) call)\b|\u8d77\u540d|\u53d6\u540d|\u547d\u540d|\u521b\u610f|\u70b9\u5b50/iu;
const suggest = /\b(?:suggest|propose|invent|generate|give (?:us|me)|come up with|create|write|recommend)\b|[\u5e2e\u60f3\u7ed9\u8d77\u53d6\u5199]|\u63a8\u8350/iu;
const subjects = /\b(?:names?|titles?|concepts?|ideas?)\b(?! of\b)|\u540d\u5b57|\u6807\u9898|\u540d\u79f0/iu;
const planning = /\b(?:plan|planning|agenda|schedule|itinerary|timetable|routine|workshop|session|meeting|timeline)\b|\u65e5\u7a0b|\u8bae\u7a0b|\u884c\u7a0b|\u8ba1\u5212|\u89c4\u5212|\u5b89\u6392|\u6d41\u7a0b|\u65f6\u95f4\u8868/iu;
const bullet = /^(?:[-+*\u2022]\s+|(?:\d[.)\u3001\uff09\uff0e](?!\d)|\uff08\d\uff09|\(\d\))\s*)/u;
// Recognize more time-like rows than we can safely convert. A malformed or
// unsupported activity must never silently become the intro or outro.
const clockStart = /^[_*]*(?:(?:[\u4e0a\u4e0b\u4e2d]\u5348|\u665a\u4e0a|\u65e9\u4e0a)\s*)?\d{1,2}\s*(?:[:\uff1a\u70b9\u65f6]|[ap]\.?m\b|[-\u2013\u2014~\uff5e\u81f3\u5230]\s*\d)/iu;
const clock = /^(\d{1,2})(?:[:\uff1a]([0-5]\d)|(?=\s*[ap]\.?m\b))(?:\s*([ap])\.?m\.?)?(?![:\uff1a]\d{2})(?=$|[\s:\uff1a\u2013\u2014\u00b7~\uff5e\u81f3\u5230-])/iu;
const separator = /^(?:[\u2013\u2014]{1,2}|[:\uff1a\u00b7]|-\s+)\s*/u;

type Row = { source: string; text: string; leading?: string };

// Flatten only emphasis around intact text. Keep the first emphasized span
// separate so a colon in a title is not mistaken for a description separator.
function readRow(source: string): Row | undefined {
  if (!/[*_\r]/.test(source)) return { source, text: source };
  const blocks = fromMarkdown(source).children;
  if (blocks.length !== 1) return;
  const [block] = blocks;
  if (block.type !== "paragraph") return;
  let text = "";
  let leading: string | undefined;
  for (const span of block.children) {
    let node = span;
    while ((node.type === "emphasis" || node.type === "strong") && node.children.length === 1) {
      node = node.children[0];
    }
    // A stray delimiter is ambiguous. Preserve literal intraword underscores.
    if (node.type !== "text" || /\*|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/u.test(node.value)) return;
    if (!text && span !== node) {
      const rest = source.slice(span.position?.end.offset);
      // Partial-word emphasis must not split a name into a title and a caption.
      if (!rest || /[:\uff1a]$/u.test(node.value) || separator.test(rest.trimStart()) ||
          (span.type === "strong" && /^\s+[^*_\u2013\u2014:\uff1a\u00b7]+$/u.test(rest))) {
        leading = node.value;
      }
    }
    text += node.value;
  }
  return { source, text, leading };
}

function idea({ source, text, leading }: Row): Idea | undefined {
  // A separator within a quoted name is part of the title.
  const quoted = text.match(/^(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|\u300a([^\u300b]+)\u300b)/u);
  if (!quoted && /^["\u201c\u300a]/u.test(text)) return;
  const parts = text.match(/^(.+?)(?:\s+-\s+|[\u2013\u2014:\uff1a\u00b7])(.+)$/u);
  const prefix = quoted?.[0] ?? leading;
  const rest = (prefix ? text.slice(prefix.length) : parts?.[2] ?? "").trim();
  if (quoted && rest && !separator.test(rest) && !leading) return;
  const title = (quoted?.[1] ?? quoted?.[2] ?? quoted?.[3] ??
    (leading ?? parts?.[1] ?? text).replace(/[:\uff1a]$/u, "")).trim();
  const description = rest.replace(separator, "");
  // Saved ideas refer to one contiguous range in the original answer.
  if (!title || !source.includes(title) || title.length > 38 || title.split(/\s+/).length > 7 ||
      /[.!?\u3002\uff01\uff1f]$/u.test(title) || !/\p{L}/u.test(title) ||
      description.length > 320) return;
  return { title, description };
}

function minutes(match: RegExpMatchArray, period?: string) {
  const hour = Number(match[1]);
  if (period && (hour < 1 || hour > 12)) return NaN;
  const offset = period?.toLowerCase() === "p" ? 12 : 0;
  return (period ? hour % 12 + offset : hour) * 60 + Number(match[2] ?? 0);
}

function agenda(rows: Row[]): Agenda | undefined {
  const activities: Activity[] = [];
  let meridiem: boolean | undefined;
  for (const { text: line } of rows) {
    const first = line.match(clock);
    if (!first) return;
    const rest = line.slice(first[0].length).trim();
    const range = rest.match(/^[-\u2013\u2014~\uff5e\u81f3\u5230]\s*(?=\d)/u);
    const last = range && rest.slice(range[0].length).match(clock);
    if (range && !last) return;
    let label = (range && last ? rest.slice(range[0].length + last[0].length) : rest)
      .trim().replace(separator, "");
    const period = first[3] ?? last?.[3];
    meridiem ??= Boolean(period);
    if (meridiem !== Boolean(period)) return;
    const start = minutes(first, period);
    const duration = label.match(/[(\uff08](\d{1,3}(?:\.\d+)?)\s*(min(?:ute)?s?|\u5206\u949f|h(?:rs?|ours?)?|\u5c0f\u65f6)[)\uff09]$/iu);
    let durationEnd: number | undefined;
    if (duration) {
      if (duration[0].startsWith("(") !== duration[0].endsWith(")")) return;
      const inHours = /^(?:h|\u5c0f)/iu.test(duration[2]);
      const length = Number(duration[1]) * (inHours ? 60 : 1);
      if (!Number.isInteger(length) || length <= 0) return;
      durationEnd = start + length;
      label = label.slice(0, duration.index).trim();
    }
    const end = last ? minutes(last, last[3] ?? period) : durationEnd;
    if (!/\p{L}/u.test(label) || label.length > 160 ||
        /[~\uff5e]|\d[:\uff1a]\d{2}|\d+\s*(?:min(?:ute)?s?|h(?:rs?|ours?)?\b|\u5206\u949f|\u5c0f\u65f6)/iu.test(label)) return;
    if (!(start < 1440) || (end !== undefined && !(end > start && end < 1440))) return;
    if (durationEnd !== undefined && end !== durationEnd) return;
    const previous = activities.at(-1);
    if (previous) {
      if (previous.start >= start || (previous.end ?? start) !== start) return;
      previous.end = start;
    }
    activities.push({ start, end, label });
  }
  return { kind: "agenda", activities, meridiem: Boolean(meridiem) };
}

export function parseRichReply(body: string, prompt?: string): RichReplyData | undefined {
  if (!prompt || body.length > 4096 || !body.includes("\n")) return;
  const request = prompt.slice(0, 1024);
  const allowAgenda = planning.test(request);
  const allowIdeas = creative.test(request) || (suggest.test(request) && subjects.test(request));
  if (!allowAgenda && !allowIdeas) return;
  if (/[\x60<>|{}[\]$\\]|~~|\b(?:https?|cove):|^[ \t]+\S|^\s*---/imu.test(body)) return;
  const lines = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length > 11 || lines.some(line => line.length > 384)) return;
  const isRow = (line: string) => bullet.test(line) || (allowAgenda && clockStart.test(line));
  const first = lines.findIndex(isRow);
  if (first < 0 || first > 2) return;
  const before = lines.slice(0, first);
  const headingSource = before.at(-1)?.match(/^#{1,3}\s+(.{1,80})$/u)?.[1];
  const heading = headingSource && readRow(headingSource)?.text;
  if (headingSource && !heading) return;
  if (heading) before.pop();
  const rows = lines.slice(first);
  const outro = !isRow(rows.at(-1)!) ? rows.pop()! : "";
  if (rows.length < 2 || rows.length > 8 || !rows.every(isRow)) return;
  const content: Row[] = [];
  for (const row of rows) {
    const parsed = readRow(row.replace(bullet, "").trim());
    if (!parsed?.text || bullet.test(parsed.text)) return;
    content.push(parsed);
  }
  const copy = { intro: before.join("\n"), heading, outro };
  if (clockStart.test(content[0].text)) {
    const result = allowAgenda && agenda(content);
    return result ? { ...copy, ...result } : undefined;
  }
  if (!allowIdeas || body.includes("~") || content.length > 4 || !rows.every(row => bullet.test(row))) return;
  const ideas: Idea[] = [];
  for (const row of content) {
    const parsed = idea(row);
    if (!parsed || ideas.some(item => item.title === parsed.title)) return;
    ideas.push(parsed);
  }
  return { ...copy, kind: "ideas", ideas };
}

export function timeLabel(minutes: number, meridiem: boolean) {
  const hour = Math.floor(minutes / 60);
  const suffix = meridiem ? (hour < 12 ? " AM" : " PM") : "";
  return (meridiem ? hour % 12 || 12 : hour) + ":" + String(minutes % 60).padStart(2, "0") + suffix;
}

export function agendaLengths(activities: Activity[]) {
  const start = activities[0].start;
  const last = activities.at(-1)!;
  const total = last.end === undefined ? undefined : last.end - start;
  // When the last event has no stated length, leave every start time intact.
  const options = total === undefined
    ? [last.start - start + 10, last.start - start + 20]
    : total >= 60 && total <= 120
      ? [60, 90, 120]
      : [Math.round(total * .75), Math.round(total * 1.25)];
  const available = options.filter(n => n !== total && n >= activities.length && start + n < 1440);
  if (total === undefined) return [undefined, ...available];
  return [...available, total].sort((a, b) => a - b).map(n => n === total ? undefined : n);
}

export function resizeAgenda(activities: Activity[], length?: number): Activity[] {
  if (length === undefined) return activities;
  const first = activities[0].start;
  const end = activities.at(-1)?.end;
  let start = first;
  return activities.map((item, index) => {
    const remaining = activities.length - index - 1;
    // Round cumulative boundaries so the total stays exact and every activity
    // gets at least one minute, even when a short slot rounds down to zero.
    const next = end === undefined
      ? item.end ?? first + length
      : first + Math.round((item.end! - first) * length / (end - first));
    const stop = Math.min(first + length - remaining, Math.max(start + 1, next));
    const adjusted = { ...item, start, end: stop };
    start = stop;
    return adjusted;
  });
}
