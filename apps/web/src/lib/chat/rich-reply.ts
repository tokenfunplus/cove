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
const planning = /\b(?:plan|planning|agenda|schedule|itinerary|timetable|routine|workshop|session|meeting|timeline)\b|\u65e5\u7a0b|\u884c\u7a0b|\u8ba1\u5212|\u89c4\u5212|\u5b89\u6392|\u6d41\u7a0b|\u65f6\u95f4\u8868/iu;
const bullet = /^(?:[-+*]\s+|\d[.)]\s+|\d\u3001\s*)/u;
const clock = /^(\d{1,2})[:\uff1a]([0-5]\d)(?:\s*([ap])\.?m\.?)?(?!\d)/iu;
const separator = /^(?:[\u2013\u2014:\uff1a\u00b7]|-\s+)\s*/u;

function plain(line: string) {
  return line.replace(/\*\*([^*]+)\*\*/g, "$1").trim();
}

function idea(line: string): Idea | undefined {
  const bold = line.match(/^\*\*([^*]+)\*\*(.*)$/u);
  const parts = line.match(/^(.+?)(?:\s+-\s+|[\u2013\u2014:\uff1a\u00b7])(.+)$/u);
  const title = (bold?.[1] ?? parts?.[1] ?? line).trim()
    .replace(/[:\uff1a]$/u, "")
    .replace(/^(?:"(.+)"|\u201c(.+)\u201d|\u300a(.+)\u300b)$/u, "$1$2$3");
  const description = plain(bold?.[2] ?? parts?.[2] ?? "").replace(separator, "");
  if (!title || title.length > 38 || title.split(/\s+/).length > 7 ||
      /[.!?\u3002\uff01\uff1f]$/u.test(title) || !/\p{L}/u.test(title) ||
      title.includes("*") || description.length > 320) return;
  return { title, description };
}

function minutes(match: RegExpMatchArray, period?: string) {
  const hour = Number(match[1]);
  if (period && (hour < 1 || hour > 12)) return NaN;
  const offset = period?.toLowerCase() === "p" ? 12 : 0;
  return (period ? hour % 12 + offset : hour) * 60 + Number(match[2]);
}

function agenda(rows: string[]): Agenda | undefined {
  const activities: Activity[] = [];
  let meridiem: boolean | undefined;
  for (const row of rows) {
    const line = plain(row);
    const first = line.match(clock);
    if (!first) return;
    const rest = line.slice(first[0].length);
    if (!/^[\s:\uff1a\u2013\u2014\u00b7-]/u.test(rest)) return;
    let label = rest.trim().replace(separator, "");
    const last = /^\s*[-\u2013\u2014]/u.test(rest) ? label.replace(/^-/, "").match(clock) : null;
    if (last) label = label.replace(/^-/, "").slice(last[0].length).trim().replace(separator, "");
    const period = first[3] ?? last?.[3];
    meridiem ??= Boolean(period);
    if (meridiem !== Boolean(period)) return;
    const start = minutes(first, period);
    const duration = label.match(/\s*\((\d{1,3})\s*(?:min(?:ute)?s?|\u5206\u949f)\)$/iu);
    if (duration) label = label.slice(0, duration.index).trim();
    const end = last ? minutes(last, last[3] ?? period) : duration ? start + Number(duration[1]) : undefined;
    if (!label || label.length > 160 || /[\d][:\uff1a]\d{2}|\d+\s*(?:min(?:ute)?s?|hours?|\u5206\u949f)/iu.test(label)) return;
    if (!(start < 1440) || (end !== undefined && !(end > start && end < 1440))) return;
    if (duration && end !== start + Number(duration[1])) return;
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
  if (/[\x60~<>|{}[\]$\\]|\b(?:https?|cove):|^[ \t]+\S|^\s*---/imu.test(body)) return;
  const lines = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length > 11 || lines.some(line => line.length > 384)) return;
  const isRow = (line: string) => bullet.test(line) || (allowAgenda && clock.test(plain(line)));
  const first = lines.findIndex(isRow);
  if (first < 0 || first > 2) return;
  const before = lines.slice(0, first);
  const heading = before.at(-1)?.match(/^#{1,3}\s+(.{1,80})$/u)?.[1];
  if (heading) before.pop();
  const rows = lines.slice(first);
  const outro = !isRow(rows.at(-1)!) ? rows.pop()! : "";
  if (rows.length < 2 || rows.length > 8 || !rows.every(isRow)) return;
  const content = rows.map(row => row.replace(bullet, "").trim());
  if (content.some(row => !row || plain(row).includes("*") || bullet.test(row))) return;
  const copy = { intro: before.join("\n"), heading: heading && plain(heading), outro };
  if (clock.test(plain(content[0]))) {
    const result = allowAgenda && agenda(content);
    return result ? { ...copy, ...result } : undefined;
  }
  if (!allowIdeas || content.length > 4 || !rows.every(row => bullet.test(row))) return;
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
