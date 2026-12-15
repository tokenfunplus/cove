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
    "- **Blue**\r\rDiscarded\n- Green", "- Blue\r\rDiscarded\n- Green",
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

test("does not treat the start of an activity name as a meridiem marker", () => {
  const agenda = parseRichReply("09:00-09:30 PMO briefing\n09:30-10:00 AMA session", "Plan my meeting");
  expect(agenda).toMatchObject({ kind: "agenda", meridiem: false, activities: [
    { start: 540, end: 570, label: "PMO briefing" },
    { start: 570, end: 600, label: "AMA session" },
  ] });
});

test("reads emphasized headings, titles and descriptions without changing literal underscores", () => {
  const body = [
    "## _Shortlist_",
    "1. _Between Tides_ \u2014 A **quiet** morning.",
    "2. __Still Water:__ _Calm_ and clear.",
    "3. *Sea: Salt* - Brisk.",
    "4. blue_sky: Bright.",
  ].join("\r\n");
  expect(parseRichReply(body, "Give me name ideas")).toEqual({
    kind: "ideas", heading: "Shortlist", intro: "", outro: "",
    ideas: [
      { title: "Between Tides", description: "A quiet morning." },
      { title: "Still Water", description: "Calm and clear." },
      { title: "Sea: Salt", description: "Brisk." },
      { title: "blue_sky", description: "Bright." },
    ],
  });
});

// Shortened samples from local Llama 3.2 runs with a fictional coastal cafe.
test.each([
  ["1B", "\u2022", "Coastal Cravings", "The Shoreline Cafe"],
  ["3B", "*", "Sea Salt & Sugar", "Driftwood Cafe"],
])("reads nested emphasis and list markers from Llama 3.2 %s", (_, marker, second, third) => {
  const names = ["Tidal Table", second, third];
  const body = [
    "Here are three name ideas for a little coastal cafe:", "",
    ...names.map(name => marker + " *_" + name + "_* - A nod to the ocean's tides."),
  ].join("\n");
  expect(parseRichReply(body, "Give me three name ideas for a little coastal cafe.")).toMatchObject({
    kind: "ideas", intro: "Here are three name ideas for a little coastal cafe:",
    ideas: names.map(title => ({ title, description: "A nod to the ocean's tides." })),
  });
});

test("reads Chinese list markers, title quotes and full-width separators", () => {
  const body = [
    "\uff081\uff09__\u300a\u6d77\u98ce\u300b__\uff1a\u5b89\u9759\u3002",
    "\uff082\uff09_\u300a\u6f6e\u6c50\u300b_\uff1a\u671f\u5f85\u3002",
  ].join("\n");
  expect(parseRichReply(body, "\u5e2e\u6211\u7ed9\u8bfb\u4e66\u4f1a\u53d6\u540d")).toMatchObject({
    kind: "ideas", ideas: [
      { title: "\u6d77\u98ce", description: "\u5b89\u9759\u3002" },
      { title: "\u6f6e\u6c50", description: "\u671f\u5f85\u3002" },
    ],
  });
});

test("keeps every option when the model omits a space after the last number", () => {
  const body = "1. **Morning Light** A quiet start.\n2. Blue\n3.**Gold**";
  expect(parseRichReply(body, "Suggest names for a cafe")).toMatchObject({
    kind: "ideas", outro: "", ideas: [
      { title: "Morning Light", description: "A quiet start." },
      { title: "Blue" }, { title: "Gold" },
    ],
  });
});

test("quoted titles keep their internal separators for saving and drafting", () => {
  const body = [
    "1. \u300a\u6f6e\u6c50\uff1a\u5f52\u6765\u300b\uff1a\u5173\u4e8e\u6d77\u3002",
    "2. \u201cNorth: A Story\u201d \u2014 Quiet.",
    '3. "Soft - Spoken" - Calm.',
    "4. **\u300aLight \u2014 Dark\u300b**: Contrast.",
  ].join("\n");
  expect(parseRichReply(body, "Suggest novel titles")).toMatchObject({ kind: "ideas", ideas: [
    { title: "\u6f6e\u6c50\uff1a\u5f52\u6765", description: "\u5173\u4e8e\u6d77\u3002" },
    { title: "North: A Story", description: "Quiet." },
    { title: "Soft - Spoken", description: "Calm." },
    { title: "Light \u2014 Dark", description: "Contrast." },
  ] });
  expect(parseRichReply('- "North: Open\n- South', "Suggest novel titles")).toBeUndefined();
});

test("recognizes whole hours with explicit periods and verifies hour durations", () => {
  const body = "11:30 AM - 12 PM Read (0.5 hr)\n12 PM - 1 PM Lunch (1 h)\n1 PM Share \uff081\u5c0f\u65f6\uff09";
  expect(parseRichReply(body, "Plan a meeting")).toMatchObject({ kind: "agenda", activities: [
    { start: 690, end: 720, label: "Read" },
    { start: 720, end: 780, label: "Lunch" },
    { start: 780, end: 840, label: "Share" },
  ] });
});

test.each([
  "9:00 AM - 9:30 AM Coffee\n9:30 AM - 10:00 AM Read\n1 PM - 2 PM Lunch",
  "8am Coffee\n09:00 Read\n09:30 End", "09:00 Read\n09:30 End\n\u665a\u4e0a7:00 Dinner",
  "09:00 Coffee\n09:15 Read\n11\u70b9 Lunch", "09:00 Coffee\n09:15 Read\n11-12 Lunch",
  "09:00-09:30 Read (1 hr)\n09:30-10:00 Share", "9:00 Read (1h)\n9:30 Share",
  "09:00-09:30 Read \uff081\u5c0f\u65f6\uff09\n09:30 Share", "09:00 Read (1 hr 15 min)\n09:30 Share",
])("rejects partial schedules and conflicting durations (%#)", body => {
  expect(parseRichReply(body, "Plan my meeting")).toBeUndefined();
});

test("keeps the mixed-language activity labels from a local Llama 3.2 3B agenda", () => {
  const labels = [
    "welcome\u548c introductions",
    "\u7b2c\u4e00\u90e8\u5206\u9605\u8bfb\u5206\u4eab",
    "\u95ee\u7b54\u73af\u8282\u548c\u7ed3\u8bba",
  ];
  const intro = "\u4e0b\u5348\u8bfb\u4e66\u4f1a\u65e5\u7a0b\uff1a";
  const body = [intro, "", "14:00-14:10\uff1a" + labels[0], "14:10-14:30\uff1a" + labels[1],
    "14:30-15:00\uff1a" + labels[2]].join("\n");
  expect(parseRichReply(body, "\u5b89\u6392\u8bfb\u4e66\u4f1a\u65e5\u7a0b")).toMatchObject({
    kind: "agenda", intro, activities: [
      { start: 840, end: 850, label: labels[0] },
      { start: 850, end: 870, label: labels[1] },
      { start: 870, end: 900, label: labels[2] },
    ],
  });
});

test("reads emphasized times and labels, Chinese ranges and full-width durations", () => {
  const body = [
    "### **\u8bfb\u4e66\u4f1a**",
    "_14\uff1a00 \u81f3 14\uff1a10_\uff1a**\u7b7e\u5230**",
    "__14:10\uff5e14:30__ \u9605\u8bfb",
    "14:30 _\u8ba8\u8bba_\uff0830\u5206\u949f\uff09",
  ].join("\n");
  expect(parseRichReply(body, "\u8bfb\u4e66\u4f1a\u8bae\u7a0b")).toMatchObject({
    kind: "agenda", heading: "\u8bfb\u4e66\u4f1a", activities: [
      { start: 840, end: 850, label: "\u7b7e\u5230" },
      { start: 850, end: 870, label: "\u9605\u8bfb" },
      { start: 870, end: 900, label: "\u8ba8\u8bba" },
    ],
  });
});

test("accepts a tilde only as a time range separator", () => {
  expect(parseRichReply("9:00~9:15 Coffee\n9:15 ~ 10:00 Read", "Plan a meeting"))
    .toMatchObject({ kind: "agenda", activities: [{ start: 540, end: 555 }, { start: 555, end: 600 }] });
  expect(parseRichReply("9:00 ~~Coffee~~\n9:15 Read", "Plan a meeting")).toBeUndefined();
});

test.each([
  "- _Open\n- Closed", "- **One*\n- Two", "- ___\n- Two",
  "- _One_\n- **One**", "- Blue _and_ Gold: Warm.\n- Green: Cool.",
  "- _Blue_ and Gold: Warm.\n- Green: Cool.", "- *Day*break - Sun\n- Dusk",
  "- **The** **Moon**\n- The Sun",
  "- _North_ - **unfinished\n- South", "## _Missing\n- One\n- Two",
  "- _First_\n  - Nested\n- _Second_", "| Name | Why |\n| --- | --- |\n| A | B |",
  "- **A**\n- **B**\n- **C**\n- **D**\n- **E**",
])("keeps unsupported or ambiguous ideas in Markdown (%#)", body => {
  expect(parseRichReply(body, "Give me name ideas")).toBeUndefined();
});

test.each([
  "14:00-14:10 Coffee\nMore on the first event.\n14:10-14:30 Read",
  "09:00-09:10 Coffee\n  + Tea\n09:10 Read",
  "9:60 Start\n10:00 Read\n10:30 End", "9:00 Start\n9:30 Read\n10:65 End",
  "09:00\u81f309:15 Coffee\n09:20 Read", "09:00-09:15 Coffee \uff0810\u5206\u949f\uff09\n09:15 Read",
  "09:00 Coffee\n09:15-09:85 Read", "09:00 Coffee\n09:15 _Read",
  "09:00 Coffee\n09:15 Read\n09:xx End", "09:00 Coffee\n09:15 Read\n09:30-",
  "09:00 Coffee\n09:15:34 Read", "09:00 Coffee\n09:15 Read (30 min\uff09",
  "09:00 Coffee\n09:15 Read\n\u4e0b\u53483:00 End",
])("keeps incomplete or conflicting agendas in Markdown (%#)", body => {
  expect(parseRichReply(body, "Plan a meeting")).toBeUndefined();
});
