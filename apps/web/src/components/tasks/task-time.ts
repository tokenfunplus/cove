// Resolve relative dates once, at proposal time. Calendar days can span a DST change.
const pad = (n: number) => String(n).padStart(2, "0");
const relative: Record<string, number> = {
  "\u524d\u5929": -2,
  "\u6628\u5929": -1,
  "\u6628\u65e5": -1,
  "\u6628\u665a": -1,
  yesterday: -1,
  "\u4eca\u5929": 0,
  "\u4eca\u65e5": 0,
  "\u4eca\u665a": 0,
  today: 0,
  "\u660e\u5929": 1,
  "\u660e\u65e5": 1,
  "\u660e\u665a": 1,
  tomorrow: 1,
  "\u540e\u5929": 2,
  "\u5927\u540e\u5929": 3,
  "\u5927\u524d\u5929": -3,
};

export function taskDate(text: string, now: Date) {
  const dates = new Set<string>();
  for (const m of text.matchAll(/\b(20\d{2})[-./\u5e74](\d{1,2})[-./\u6708](\d{1,2})(?!\d)/g)) {
    dates.add(m[1] + "-" + pad(+m[2]) + "-" + pad(+m[3]));
  }
  const addDays = (days: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
    dates.add([d.getFullYear(), d.getMonth() + 1, d.getDate()].map(pad).join("-"));
  };
  for (const m of text.matchAll(
    /\u5927\u524d\u5929|\u5927\u540e\u5929|\u524d\u5929|\u6628\u5929|\u6628\u65e5|\u6628\u665a|\u4eca\u5929|\u4eca\u65e5|\u4eca\u665a|\u660e\u5929|\u660e\u65e5|\u660e\u665a|\u540e\u5929|\b(?:today|yesterday|tomorrow)\b/gi,
  )) {
    addDays(relative[m[0].toLowerCase()]);
  }
  for (const m of text.matchAll(
    /(\u4e0b\u4e0b|\u4e0b|\u672c|\u8fd9)(?:\u4e2a)?(?:\u5468|\u661f\u671f|\u793c\u62dc)([\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u65e5\u5929])/g,
  )) {
    const weekday = "\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u65e5".indexOf(m[2].replace("\u5929", "\u65e5"));
    const weeks = m[1] === "\u4e0b\u4e0b" ? 2 : m[1] === "\u4e0b" ? 1 : 0;
    addDays(7 * weeks + weekday - ((now.getDay() + 6) % 7));
  }
  return dates.size === 1 ? [...dates][0] : "";
}

// Short spoken quantities, shared by clock, duration and money fields.
export function quantity(value: string) {
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  const digit = (s: string) =>
    "\u96f6\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d".indexOf(s.replace("\u4e24", "\u4e8c"));
  const match =
    /^([\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d])?\u5341([\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d])?$/.exec(
      value,
    );
  if (match) return (match[1] ? digit(match[1]) : 1) * 10 + (match[2] ? digit(match[2]) : 0);
  return value.length === 1 && digit(value) >= 0 ? digit(value) : NaN;
}

const clock =
  /(?<!\d)(\u4e0a\u5348|\u4e0b\u5348|\u665a\u4e0a|\u65e9\u4e0a|\u4e2d\u5348|\u51cc\u6668|\u4eca\u665a|\u660e\u665a|\u6628\u665a)?\s{0,8}(\d{1,2}|\u5341\u4e8c|\u5341\u4e00|\u5341|[\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d])(?:[:\uff1a](\d{2})|\u70b9(?:\u949f|\u534a|\u4e00\u523b|\u4e09\u523b|\d{1,2}\u5206?|[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]{1,3}\u5206)?|\s{0,8}(?=[ap]m\b))\s{0,8}([ap]m\b)?(?!\d)/gi;

function timeValue(m: RegExpExecArray, inherited?: string) {
  const period = m[1] || m[4] || inherited;
  let hour = quantity(m[2]);
  const suffix = m[0]
    .split("\u70b9")[1]
    ?.trim()
    .replace(/\u5206$|\u949f$/, "");
  const minute =
    suffix === "\u534a"
      ? 30
      : suffix === "\u4e00\u523b"
        ? 15
        : suffix === "\u4e09\u523b"
          ? 45
          : suffix
            ? quantity(suffix)
            : Number(m[3] ?? 0);
  if (!Number.isFinite(hour + minute) || hour > 23 || minute > 59 || (period && (hour < 1 || hour > 12)))
    return;
  if (
    hour === 12 &&
    period &&
    /\u665a\u4e0a|\u4eca\u665a|\u660e\u665a|\u6628\u665a|\u65e9\u4e0a|\u4e0a\u5348/.test(period)
  )
    return;
  if (period)
    hour =
      (hour % 12) +
      (/\u4e0b\u5348|\u665a\u4e0a|\u4e2d\u5348|\u4eca\u665a|\u660e\u665a|\u6628\u665a|pm/i.test(period)
        ? 12
        : 0);
  return hour * 60 + minute;
}

// A shift and an alert are offsets, never part of the event length.
export function eventOffsets(text: string) {
  const alerts: number[] = [],
    moves: number[] = [];
  const rest = text.replace(
    /(\u63d0\u524d|\u63a8\u8fdf|\u63a8\u540e|\u5ef6\u540e|\u5f80\u540e\u632a|\u5f80\u524d\u632a|\u63d0\u9192\u6211?\s*\u63d0\u524d|\b(?:delay|postpone|move|shift)(?:\s+by)?\s+|\bremind(?: me)?\s+)?((?:\d{1,4}(?:\.\d+)?|[\u96f6\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]{1,4}|\u534a|one|two|half)\s{0,8}\u4e2a?\u534a?\s{0,8}(?:\u5c0f\u65f6|\u949f\u5934|\u5206\u949f|\u523b\u949f|hours?\b|hrs?\b|minutes?\b|mins?\b)\u534a?(?:\d{1,2}\u5206\u949f|[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]{1,3}\u5206\u949f)?)\s{0,8}(\u63d0\u9192|\u901a\u77e5|\u53eb\u6211|\u4e4b\u524d\u63d0\u9192|before\b|early\b|earlier\b|later\b)?/gi,
    (whole, before: string | undefined, value: string, after: string | undefined) => {
      if (!before && !after) return whole;
      const n = duration(value) ?? NaN;
      if (/\u63d0\u9192|\u901a\u77e5|\u53eb\u6211|remind|before/i.test(whole)) alerts.push(n);
      else moves.push((/\u63d0\u524d|\u5f80\u524d|earlier|early/i.test(whole) ? -1 : 1) * n);
      return " ";
    },
  );
  const alert = alerts[0];
  return {
    rest,
    move: moves.length > 1 ? NaN : (moves[0] ?? 0),
    alert:
      alerts.length === 1 && Number.isInteger(alert) && alert > 0 && alert <= 10080 ? alert : undefined,
  };
}

function duration(text: string) {
  const units =
    /(?<![\d.])(\d{1,3}(?:\.\d+)?|[\u96f6\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]{1,3}|\u534a|one|two|half)\s{0,8}(?:\u4e2a)?(\u534a)?\s{0,8}(\u5c0f\u65f6|\u949f\u5934|\u5206\u949f|\u523b\u949f|hours?\b|hrs?\b|minutes?\b|mins?\b)(\u534a)?/gi;
  let hours: number | undefined, mins: number | undefined;
  for (const m of text.matchAll(units)) {
    const n = /^\u534a$|^half$/i.test(m[1])
      ? 0.5
      : /^one$/i.test(m[1])
        ? 1
        : /^two$/i.test(m[1])
          ? 2
          : quantity(m[1]);
    if (/\u5206\u949f|\u523b\u949f|^m/i.test(m[3])) {
      if (mins !== undefined || m[2] || m[4]) return NaN;
      mins = m[3] === "\u523b\u949f" ? n * 15 : n;
    } else {
      if (hours !== undefined || (m[2] && m[4])) return NaN;
      hours = n + (m[2] || m[4] ? 0.5 : 0);
    }
  }
  if (hours === undefined && mins === undefined) {
    return /\u5c0f\u65f6|\u949f\u5934|\u5206\u949f|\u523b\u949f|\u65f6\u957f|\b(?:hours?|minutes?|duration)\b/i.test(
      text,
    )
      ? NaN
      : undefined;
  }
  return (hours ?? 0) * 60 + (mins ?? 0);
}

export function eventFields(text: string, now: Date) {
  // In "from 2 to 4 pm" the suffix applies to both ends unless the range crosses noon.
  text = text.replace(
    /\bfrom\s+(\d{1,2})(:\d{2})?\s+(to|until)\s+(\d{1,2})(:\d{2})?\s*(am|pm)\b/gi,
    (_, a, m, join, b, n, suffix) => {
      const first = +a % 12 > +b % 12 && /^pm$/i.test(suffix) ? "am" : suffix;
      return "from " + a + (m ?? "") + " " + first + " " + join + " " + b + (n ?? "") + " " + suffix;
    },
  );
  const { rest, move } = eventOffsets(text);
  const matches = [...text.matchAll(clock)];
  const [first, second] = matches;
  let start = first ? timeValue(first) : undefined;
  let minutes = duration(rest);
  if (matches.length === 2 && start !== undefined) {
    const gap = text.slice(first.index + first[0].length, second.index).trim();
    const replaceStart =
      /(?:\u6539\u5230|\u6539\u6210|\u6539\u4e3a|\u8c03\u6574\u5230|\u8c03\u6574\u4e3a|\u632a\u5230|\u79fb\u5230|\u63a8\u8fdf\u5230|\u63d0\u524d\u5230|\u63a8\u540e\u5230|\u53d8\u66f4\u4e3a|\u6539\u81f3|\u8c03\u81f3)$/.test(
        gap,
      ) ||
      (/^to$/i.test(gap) && /\b(?:move|reschedule|change|shift)\b/i.test(text));
    const range = /^(?:\u5230|\u81f3|[-~–—\uff5e]|to|until)$/i.test(gap);
    const inherited = first[1] || first[4];
    const next = timeValue(second, quantity(second[2]) <= 12 ? inherited : undefined);
    if (replaceStart) start = next;
    else if (range && next !== undefined) {
      const span = next - start;
      minutes = minutes === undefined || minutes === span ? span : NaN;
    } else start = undefined;
  } else if (matches.length > 1) start = undefined;
  if (move !== 0 && start !== undefined) {
    const shifted = start + move;
    start =
      matches.length === 1 && Number.isInteger(shifted) && shifted >= 0 && shifted < 1440
        ? shifted
        : undefined;
  }
  return {
    date: taskDate(text, now),
    time: start === undefined ? "" : pad(Math.floor(start / 60)) + ":" + pad(start % 60),
    minutes:
      minutes === undefined
        ? "30"
        : Number.isInteger(minutes) && minutes > 0 && minutes <= 720
          ? String(minutes)
          : "",
  };
}
