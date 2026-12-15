import { expect, test } from "vitest";
import { agendaLengths, parseRichReply, resizeAgenda, timeLabel } from "./rich-reply";

test("preserves the source names, surrounding prose and Unicode descriptions", () => {
  const body = "A few choices:\n\n## Club names\n1. **Between Tides:** Calm.\n2. \u300a\u65e9\u8bfb\u300b\uff1a\u65e9\u4e0a\u89c1\u3002\n\nTry saying them out loud.";
  const result = parseRichReply(body, "\u5e2e\u6211\u7ed9\u8bfb\u4e66\u4f1a\u53d6\u540d");
  expect(result).toEqual({
    kind: "ideas", intro: "A few choices:", heading: "Club names", outro: "Try saying them out loud.",
    ideas: [
      { title: "Between Tides", description: "Calm." },
      { title: "\u65e9\u8bfb", description: "\u65e9\u4e0a\u89c1\u3002" },
    ],
  });
  if (result?.kind === "ideas") {
    for (const { title } of result.ideas) expect(body.includes(title)).toBe(true);
  }
});

test("leaves ordinary lists, unsupported Markdown and ambiguous content to the usual renderer", () => {
  const names = "- One\n- Two";
  expect(parseRichReply(names)).toBeUndefined();
  expect(parseRichReply(names, "List my dependencies")).toBeUndefined();
  expect(parseRichReply(names, "Give me the names of the first two chapters")).toBeUndefined();
  expect(parseRichReply(names, "Plan my meeting")).toBeUndefined();
  for (const body of [
    "One\nTwo", "- One\n- One", "- One.\n- Two.", names + "\n- Three\n- Four\n- Five",
    "- [One](https://example.com)\n- Two", "\x60\x60\x60md\n" + names + "\n\x60\x60\x60",
    "- **One**\n  - Two\n- Three", "- One\n- $x^2$", names + "\n" + "x".repeat(4097),
  ]) {
    expect(parseRichReply(body, "Give me name ideas"), body.slice(0, 50)).toBeUndefined();
  }
});

test("accepts unambiguous AM/PM or 24-hour schedules and preserves noon", () => {
  const result = parseRichReply("- 11:30 AM - 12:00 PM Lunch\n- 12:00-12:40 PM Walk", "Plan my meeting");
  expect(result).toMatchObject({ kind: "agenda", meridiem: true, activities: [
    { label: "Lunch", start: 690, end: 720 }, { label: "Walk", start: 720, end: 760 },
  ] });
  expect(timeLabel(720, true)).toBe("12:00 PM");
  expect(timeLabel(5, true)).toBe("12:05 AM");
  expect(timeLabel(800, false)).toBe("13:20");
  expect(parseRichReply("09\uff1a00 \u7b7e\u5230\n09\uff1a15 \u9605\u8bfb (45 \u5206\u949f)", "\u65e5\u7a0b"))
    .toMatchObject({ kind: "agenda", meridiem: false, activities: [{ start: 540, end: 555 }, { start: 555, end: 600 }] });
});

test("rejects conflicting, malformed, overlapping, gapped or cross-day times", () => {
  for (const body of [
    "25:00 Coffee\n26:00 Read", "9:60 Coffee\n10:00 Read", "09:00 Coffee\n09:00 Read",
    "9:00-9:20 Coffee\n9:15 Read", "9:00-9:20 Coffee\n9:25 Read", "9:00 AM Coffee\n9:20 Read",
    "11:50 PM Coffee\n12:10 AM Read", "9:00-9:20 Coffee (10 min)\n9:20 Read",
  ]) {
    expect(parseRichReply(body, "Give me a schedule"), body).toBeUndefined();
  }
});

test("resizes locally with exact boundaries and leaves an unspecified end open until chosen", () => {
  const open = [{ start: 540, end: 560, label: "Hello" }, { start: 560, label: "Discuss" }];
  expect(resizeAgenda(open)).toBe(open);
  expect(agendaLengths(open)).toEqual([undefined, 30, 40]);
  expect(resizeAgenda(open, 30)).toEqual([open[0], { ...open[1], end: 570 }]);
  expect(open[1].end).toBeUndefined();
  const full = [{ start: 540, end: 541, label: "Hello" }, { start: 541, end: 660, label: "Discuss" }];
  expect(agendaLengths(full)).toEqual([60, 90, undefined]);
  expect(resizeAgenda(full, 60)).toEqual([full[0], { ...full[1], end: 600 }]);
  expect(full[1].end).toBe(660);
});
