import { tableHeader, tableRow } from "./markdown-table";

export type VisualTable = {
  headers: string[];
  rows: string[][];
  intro: string;
  outro: string;
  series: { column: number; unit: string; values: number[] }[];
  budget: boolean;
  timeline: boolean;
  tool?: "study" | "recipe" | "decision" | "itinerary";
};

export function numericSeries(headers: string[], rows: string[][]) {
  return headers.flatMap((_, column) => {
    if (!column) return [];
    const parsed = rows.map((row) =>
      /^([$€£¥]?)\s*(\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?\s*(%?)$/u.exec(row[column]),
    );
    const unit = parsed[0]?.[1] || parsed[0]?.[4] || "";
    if (!parsed.every((p) => p && p[1] + p[4] === unit)) return [];
    return [
      {
        column,
        unit,
        values: parsed.map((p) => Number(p![2].replaceAll(",", "") + "." + (p![3] || "0"))),
      },
    ];
  });
}

// Accept a single, bounded Markdown table. All labels stay inert.
export function visualTable(text: string, prompt: string): VisualTable | undefined {
  if (text.length > 16000 || !text.includes("|") || /[\x60<>]|\]\(/.test(text)) return;
  const lines = text.trim().split(/\r?\n/);
  const start = lines.findIndex((row, i) => !!tableHeader(row, lines[i + 1]));
  if (start < 0) return;
  const headers = tableRow(lines[start])!;
  if (
    headers.length < 2 ||
    headers.length > 7 ||
    new Set(headers).size !== headers.length ||
    headers.some((h) => !h || h.length > 44)
  )
    return;
  const rows: string[][] = [];
  let end = start + 2;
  for (; end < lines.length; end++) {
    const row = tableRow(lines[end]);
    if (!row) break;
    if (row.length !== headers.length || row.some((c) => !c || c.length > 180) || rows.length >= 24)
      return;
    rows.push(row);
  }
  if (
    rows.length < 2 ||
    lines.slice(end).some((l) => l.includes("|")) ||
    new Set(rows.map((row) => JSON.stringify(row))).size !== rows.length
  )
    return;
  const timeline = /itinerary|schedule|timeline|roadmap|\u884c\u7a0b|\u65f6\u95f4\u7ebf/iu.test(
    prompt,
  );
  const compare = /compare|comparison|matrix|versus|\u5bf9\u6bd4|\u6bd4\u8f83/iu.test(prompt);
  const study =
    /flash\s*cards?|study cards?|\u5355\u8bcd\u5361|\u95ea\u5361|\u590d\u4e60\u5361/iu.test(
      prompt,
    ) &&
    headers.length === 2 &&
    /^(question|term|front|word|\u95ee\u9898|\u6b63\u9762|\u5355\u8bcd)$/iu.test(headers[0]) &&
    /^(answer|definition|back|meaning|\u7b54\u6848|\u80cc\u9762|\u91ca\u4e49)$/iu.test(headers[1]);
  const recipe =
    /recipe|ingredients|servings|\u98df\u8c31|\u914d\u65b9/iu.test(prompt) &&
    /^(ingredients?|\u98df\u6750|\u539f\u6599)$/iu.test(headers[0]) &&
    /^(amount|quantity|qty|\u7528\u91cf|\u6570\u91cf)$/iu.test(headers[1]) &&
    rows.every((row) => ingredient(row[1]) !== undefined);
  const itinerary =
    timeline &&
    headers.some((h) =>
      /^(time|date|day|start|activity|stop|\u65f6\u95f4|\u6d3b\u52a8|\u65e5\u671f)$/iu.test(h),
    );
  if (
    !itinerary &&
    !study &&
    !recipe &&
    (rows.length > 12 || new Set(rows.map((row) => row[0])).size !== rows.length)
  )
    return;
  const budget = /budget|expenses?|spending|\u9884\u7b97|\u652f\u51fa/iu.test(prompt);
  const series = numericSeries(headers, rows);
  if (!series.length && !timeline && !compare && !study && !recipe) return;
  // A count can be the only parseable column when the actual costs use
  // mixed currencies. Never turn that count into an editable spending limit.
  const amount = series[0];
  const monetary =
    amount &&
    amount.unit !== "%" &&
    (!!amount.unit ||
      /\b(?:amount|costs?|expenses?|spending|budget|price|allocation|usd|eur|gbp|cny|jpy)\b|[$€£¥]|\u91d1\u989d|\u8d39\u7528|\u6210\u672c|\u9884\u7b97|\u652f\u51fa/iu.test(
        headers[amount.column],
      ));
  const mixedUnits = headers.some(
    (header, i) =>
      /\b(?:currency|units?)\b|\u5e01\u79cd|\u8d27\u5e01|\u5355\u4f4d/iu.test(header) &&
      rows.some((row) => row[i].toLowerCase() !== rows[0][i].toLowerCase()),
  );
  const additive =
    budget &&
    !itinerary &&
    !recipe &&
    !study &&
    series.length === 1 &&
    monetary &&
    !mixedUnits &&
    !rows.some((row) => /total|subtotal|balance|remaining|\u5408\u8ba1|\u603b\u8ba1/i.test(row[0]));
  return {
    headers,
    rows,
    series,
    budget: additive,
    timeline,
    tool: study
      ? "study"
      : recipe
        ? "recipe"
        : itinerary
          ? "itinerary"
          : compare && series.length >= 2
            ? "decision"
            : undefined,
    intro: lines.slice(0, start).join("\n").trim(),
    outro: lines.slice(end).join("\n").trim(),
  };
}

// Keep the model's unit text intact. Reject ranges, ambiguous packs and zero divisors.
export function ingredient(text: string) {
  const parts =
    /^(?:(\d{1,5}(?:\.\d{1,4})?)|(?:(\d{1,3})\s+)?(\d{1,3})\/(\d{1,3}))\s*([\p{L}]{1,14})?$/u.exec(
      text,
    );
  if (!parts || /^x$/i.test(parts[5] ?? "")) return;
  const quantity = parts[1]
    ? Number(parts[1])
    : Number(parts[2] ?? 0) + Number(parts[3]) / Number(parts[4]);
  if (
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    (parts[2] && Number(parts[3]) >= Number(parts[4]))
  )
    return;
  return { quantity, unit: parts[5] ?? "" };
}

// Carry fractional cents across category boundaries so the final sum is exact.
export function fitBudget(values: number[], limit: number) {
  const cents = values.map((value) => Math.round(value * 100));
  const total = cents.reduce((a, b) => a + b, 0);
  const cap = Math.round(limit * 100);
  if (!total || cap < 0 || cap >= total || !Number.isFinite(cap)) return values;
  let running = 0,
    allocated = 0;
  return cents.map((value) => {
    running += value;
    const end = Math.round((running / total) * cap);
    const share = end - allocated;
    allocated = end;
    return share / 100;
  });
}

// Restrict automatic ordering to explicit 24-hour times and the same date.
// Hidden, excluded and ambiguous stops retain their original positions.
export function timeOrder(
  headers: string[],
  rows: string[][],
  order: number[],
  included: number[],
) {
  const time = headers.findIndex((h) => /^(time|start|start time|\u65f6\u95f4)$/iu.test(h));
  if (time < 0) return order;
  const day = headers.findIndex((h) => /^(day|date|\u65e5\u671f)$/iu.test(h));
  const groups = new Map<string, { id: number; index: number; minutes: number }[]>();
  for (const id of included) {
    const value = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(rows[id][time].trim());
    if (!value) return order;
    const key = rows[id][day] ?? "";
    const group = groups.get(key) ?? [];
    group.push({ id, index: order.indexOf(id), minutes: Number(value[1]) * 60 + Number(value[2]) });
    groups.set(key, group);
  }
  const next = order.slice();
  for (const group of groups.values()) {
    const positions = group.map((g) => g.index);
    group
      .sort((a, b) => a.minutes - b.minutes)
      .forEach((stop, i) => (next[positions[i]] = stop.id));
  }
  return next;
}

export function markdownTable(headers: string[], rows: string[][]) {
  const line = (cells: string[]) =>
    "| " +
    cells
      .map((cell) =>
        cell
          .replaceAll("\\", "\\\\")
          .replaceAll("|", "\\|")
          .replace(/[\r\n]+/g, " "),
      )
      .join(" | ") +
    " |";
  return [line(headers), line(headers.map(() => "---")), ...rows.map(line)].join("\n");
}

export type Criterion = { weight: number; lower: boolean };
export function rankOptions(series: VisualTable["series"], criteria: Criterion[]) {
  const scores = series[0].values.map(() => 0);
  let weights = 0;
  series.forEach(({ values }, i) => {
    const { weight, lower } = criteria[i];
    const lo = Math.min(...values),
      hi = Math.max(...values);
    if (!weight || lo === hi) return;
    weights += weight;
    values.forEach((v, row) => {
      scores[row] += (weight * (lower ? hi - v : v - lo)) / (hi - lo);
    });
  });
  if (!weights) return [];
  return scores
    .map((score, i) => ({ i, score: Math.round((100 * score) / weights) }))
    .sort((a, b) => b.score - a.score);
}
