import { expect, test } from "vitest";
import {
  calendarText,
  reviewNotice,
  categoryHint,
  invalidField,
  prepareFields,
  receiptFields,
} from "./fields";

test("select a single paid total and let the user resolve ambiguity", () => {
  const fields = receiptFields(
    "\u5546\u6237\uff1aCity Taxi\n2026\u5e743\u67084\u65e5\n\u5408\u8ba1 39.99\n\u5b9e\u4ed8 \uffe538.50",
  );
  expect(fields).toMatchObject({
    merchant: "City Taxi",
    amount: "38.50",
    currency: "CNY",
    date: "2026-03-04",
    category: "",
  });
  expect(invalidField("receipt", fields)).toBe("");
  expect(categoryHint("\u6253\u8f66\u8d39\u5f52\u5165\u4ea4\u901a\u7c7b\u3002")).toBe("\u4ea4\u901a\u7c7b");
  expect(
    categoryHint("\u6253\u8f66\u8d39\u5f52\u5165\u4ea4\u901a\u7c7b\u3002", "\u6253\u8f66\u8d39 25"),
  ).toBe("\u4ea4\u901a\u7c7b");
  expect(
    categoryHint("\u56fe\u4e66\u5f52\u5165\u5b66\u4e60\u7c7b\u3002", "\u6253\u8f66\u8d39 25"),
  ).toBeUndefined();
  expect(receiptFields("Total USD 234.56\nTotal EUR 123.00")).toMatchObject({ amount: "", currency: "" });
  expect(receiptFields("Total $12.00")).toMatchObject({ amount: "12.00", currency: "" });
  expect(invalidField("receipt", { ...fields, date: "2025-02-29" })).toBeTruthy();
  expect(invalidField("receipt", { ...fields, amount: "1e4" })).toBeTruthy();
});

test("calendar downloads preserve local time and escape arbitrary event text", () => {
  const fields = prepareFields("calendar", "Review\n2026-04-13 09:30");
  const text = calendarText({ ...fields, title: "A, B; C\r\nEND:VEVENT\n" + "\u4f1a".repeat(36) });
  expect(text).toContain("DTSTART:20260413T093000\r\nDURATION:PT30M");
  expect(text).toContain("SUMMARY:A\\, B\\; C\\nEND:VEVENT\\n");
  expect(text.match(/\r\nEND:VEVENT/g)).toHaveLength(1);
  for (const line of text.split("\r\n"))
    expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  expect(() => calendarText({ ...fields, time: "29:00" })).toThrow();
  expect(() => calendarText({ ...fields, minutes: "0" })).toThrow();
});

test("review fields separate questions, answers and reading links", () => {
  expect(prepareFields("japanese", "Q: \u99c5\nA: station")).toEqual({
    question: "\u99c5",
    answer: "station",
  });
  expect(
    prepareFields(
      "japanese",
      "\u65e5\u672c\u8a9e\u306e\u5fa9\u7fd2\n\u99c5\u306f\u3069\u3053\u3067\u3059\u304b\nWhere is the station?",
    ),
  ).toEqual({
    question: "\u99c5\u306f\u3069\u3053\u3067\u3059\u304b",
    answer: "Where is the station?",
  });
  expect(prepareFields("japanese", "Japanese Review\nLesson")).toEqual({
    question: "Japanese Review",
    answer: "Lesson",
  });
  expect(invalidField("japanese", prepareFields("japanese", "single line"))).toBeTruthy();
  expect(prepareFields("reading", "Read this\nhttps://example.invalid")).toMatchObject({
    title: "Read this",
    url: "https://example.invalid",
  });
  expect(invalidField("reading", { title: "test", url: "file:///tmp" })).toBeTruthy();
});

test("calendar proposals use the local day, handle year boundaries and leave conflicting dates blank", () => {
  const now = new Date(2026, 11, 31, 22);
  expect(
    prepareFields(
      "calendar",
      "\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u534a\u5f00\u4f1a\uff0c\u65f6\u957f45\u5206\u949f",
      now,
    ),
  ).toMatchObject({ date: "2027-01-01", time: "15:30", minutes: "45" });
  expect(prepareFields("calendar", "Schedule a meeting tomorrow at 3:40 PM", now)).toMatchObject({
    date: "2027-01-01",
    time: "15:40",
  });
  expect(prepareFields("calendar", "\u4eca\u5929\u6216\u660e\u5929 00:20", now)).toMatchObject({
    date: "",
    time: "00:20",
  });
  expect(prepareFields("calendar", "\u540e\u5929\u4e0a\u5348\u4e5d\u70b9", now)).toMatchObject({
    date: "2027-01-02",
    time: "09:00",
  });
});

const sunday = new Date(2026, 11, 20, 23, 45);
test.each([
  ["\u660e\u5929\u4e0b\u5348\u4e24\u70b9\u5f00\u4f1a\uff0c\u5f00\u4e00\u4e2a\u5c0f\u65f6", "14:00", "60"],
  [
    "\u8bf7\u628a\u660e\u5929\u4e0b\u5348\u4e24\u70b9\u7684\u4f1a\u8bae\u6539\u5230\u4e0b\u5348\u56db\u70b9\uff0c\u65f6\u957f45\u5206\u949f",
    "16:00",
    "45",
  ],
  [
    "\u660e\u5929\u7684\u4f1a\u4ece\u4e0b\u5348\u4e24\u70b9\u6539\u5230\u56db\u70b9\uff0c\u5e2e\u6211\u6392\u4e00\u4e0b\u65e5\u7a0b",
    "16:00",
    "30",
  ],
  ["\u660e\u5929\u4e0b\u5348\u4e24\u70b9\u5230\u4e09\u70b9\u5f00\u4f1a", "14:00", "60"],
  ["\u660e\u5929\u4e0b\u5348\u4e24\u70b9\u534a\u5230\u56db\u70b9\u5f00\u4f1a", "14:30", "90"],
  [
    "\u660e\u5929\u65e9\u4e0a\u4e5d\u70b9\u5f00\u4f1a\uff0c\u5f00\u4e00\u4e2a\u534a\u5c0f\u65f6",
    "09:00",
    "90",
  ],
  ["\u660e\u5929\u665a\u4e0a\u4e03\u70b9\u5f00\u4f1a\u534a\u4e2a\u5c0f\u65f6", "19:00", "30"],
  [
    "\u660e\u5929\u4e0a\u5348\u5341\u70b9\u5f00\u4f1a\uff0c\u6301\u7eed\u4e00\u5c0f\u65f6\u5341\u4e94\u5206\u949f",
    "10:00",
    "75",
  ],
  ["\u660e\u5929\u4e0b\u53483\u70b9\u5f00\u4f1a\uff0c\u5f0060\u5206\u949f", "15:00", "60"],
  ["Reschedule tomorrow's meeting from 2 pm to 4 pm for one hour", "16:00", "60"],
  ["Meeting tomorrow at 14:30 for 1.5 hours", "14:30", "90"],
  ["Meeting tomorrow 08:30-10:15", "08:30", "105"],
])("calendar review and download agree for %s", (input, time, minutes) => {
  const fields = prepareFields("calendar", input, sunday);
  expect(fields).toMatchObject({ date: "2026-12-21", time, minutes });
  expect(calendarText(fields)).toContain(
    "DTSTART:20261221T" + time.replace(":", "") + "00\r\nDURATION:PT" + minutes + "M",
  );
});
test("weekly dates resolve across Sundays and the new year", () => {
  expect(
    prepareFields(
      "calendar",
      "\u4e0b\u5468\u4e00\u4e0a\u5348\u5341\u70b9\u5f00\u4f1a\uff0c\u6301\u7eed90\u5206\u949f",
      sunday,
    ),
  ).toMatchObject({ date: "2026-12-21", time: "10:00", minutes: "90" });
  expect(
    prepareFields(
      "calendar",
      "\u4e0b\u661f\u671f\u4e94\u4e0a\u5348\u4e5d\u70b9\u4f8b\u4f1a",
      new Date(2026, 11, 30),
    ).date,
  ).toBe("2027-01-08");
});
test.each([
  "\u660e\u5929\u4e09\u70b9\u6216\u56db\u70b9\u5f00\u4f1a",
  "\u660e\u5929\u5341\u70b9\u5230\u4e5d\u70b9\u5f00\u4f1a",
  "\u660e\u5929\u4e0a\u5348\u4e5d\u70b9\u5230\u5341\u70b9\uff0c\u65f6\u957f45\u5206\u949f",
  "\u660e\u5929\u4e0a\u5348\u4e5d\u70b9\uff0c\u65f6\u957f\u4e24\u4e09\u5c0f\u65f6",
  "\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u6539\u5230\u56db\u70b9\u6216\u4e94\u70b9\u5f00\u4f1a",
  "\u660e\u59293\u70b9\u6216\u540e\u59295\u70b9\u5f00\u4f1a",
  "\u660e\u5929\u4e0a\u5348\u4e5d\u70b9\u5f00\u4f1a\uff0c\u65f6\u957f0\u5206\u949f",
])("conflicting proposals need manual review for %s", (input) => {
  const fields = prepareFields("calendar", input, sunday);
  expect(invalidField("calendar", fields)).toBeTruthy();
  expect(() => calendarText(fields)).toThrow();
});
test.each([
  ["\u5e2e\u6211\u8bb0\u4e00\u7b14\uff0c\u6628\u5929\u6253\u8f66\u82b1\u4e8638\u57575\u3002", "38.50"],
  ["\u6628\u5929\u6253\u8f66\u5b9e\u4ed838\u57575\u6bdb", "38.50"],
  ["\u6628\u5929\u82b1\u4e86\u4e09\u5341\u516b\u5757\u4e94\uff0c\u8bb0\u4e00\u7b14", "38.50"],
  ["\u6628\u5929\u6253\u8f66\u8d3938.50\u5143", "38.50"],
  ["\u6628\u5929\u82b1\u4e8618\u575705", "18.05"],
])("prefills the spoken fare without inventing a merchant for %s", (input, amount) => {
  expect(prepareFields("receipt", input, sunday)).toMatchObject({
    amount,
    currency: "CNY",
    date: "2026-12-19",
    merchant: "",
  });
});
test("distinguishes tenths from explicit cents", () => {
  expect(receiptFields("\u6628\u5929\u6253\u8f66\u5b9e\u4ed838\u51435\u5206").amount).toBe("38.05");
  expect(receiptFields("\u6628\u5929\u6253\u8f66\u5b9e\u4ed838\u57575\u6bdb2\u5206").amount).toBe("38.52");
});

test("keeps uncertain totals, currencies and dates reviewable", () => {
  expect(
    receiptFields("\u6628\u65e5\u9910\u8d3940\u5143\uff0c\u4eca\u5929\u65e9\u99108\u5143", sunday),
  ).toMatchObject({ amount: "", date: "" });
  expect(receiptFields("Total ¥28.00").currency).toBe("");
  expect(
    receiptFields("\u5496\u5561\n\u539f\u4ef7 32\u5143\n\u4f18\u60e06\u5143\n\u5b9e\u4ed8 26\u5143").amount,
  ).toBe("26");
});

test.each([
  [
    "\u660e\u5929\u4e0b\u5348\u4e24\u70b9\u5f00\u4f1a\uff0c\u5f00\u4e00\u4e2a\u5c0f\u65f6\uff0c\u63d0\u524d15\u5206\u949f\u63d0\u9192\u6211",
    "14:00",
    "60",
    "15",
  ],
  [
    "\u660e\u5929\u4e0a\u5348\u5341\u70b9\u5230\u5341\u4e00\u70b9\u5f00\u4f1a\uff0c\u63d0\u524d15\u5206\u949f\u63d0\u9192\u6211",
    "10:00",
    "60",
    "15",
  ],
  [
    "\u628a\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u7684\u4f1a\u8bae\u63a8\u8fdf\u4e00\u5c0f\u65f6\uff0c\u4f1a\u8bae\u65f6\u957f\u4fdd\u630130\u5206\u949f",
    "16:00",
    "30",
    "",
  ],
  [
    "\u628a\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u7684\u4f1a\u8bae\u63a8\u8fdf\u4e00\u4e2a\u5c0f\u65f6",
    "16:00",
    "30",
    "",
  ],
  [
    "\u628a\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u7684\u4f1a\u8bae\u63d0\u524d\u534a\u5c0f\u65f6\uff0c\u6301\u7eed45\u5206\u949f",
    "14:30",
    "45",
    "",
  ],
  [
    "\u660e\u5929\u4e0a\u5348\u4e5d\u70b9\u5f00\u4f1a\uff0c\u53ea\u5f00\u4e00\u523b\u949f",
    "09:00",
    "15",
    "",
  ],
  ["Schedule a meeting tomorrow from 2 to 4 pm", "14:00", "120", ""],
  ["Schedule a meeting tomorrow from 11 to 1 pm", "11:00", "120", ""],
  ["Meeting tomorrow at 2pm for 60 minutes, remind me 10 minutes before", "14:00", "60", "10"],
])("keeps offsets separate from duration in %s", (source, time, minutes, alert) => {
  const fields = prepareFields("calendar", source, sunday);
  expect(fields).toMatchObject({ time, minutes });
  const file = calendarText(fields, source);
  if (alert) {
    expect(file).toContain("BEGIN:VALARM\r\nTRIGGER:-PT" + alert + "M\r\nACTION:DISPLAY");
    expect(reviewNotice("calendar", source)).toContain("calendar app");
  } else expect(file).not.toContain("VALARM");
});
test("resolves three days and blocks ambiguous midnight, conflicts and shifting across days", () => {
  expect(
    prepareFields(
      "calendar",
      "\u5927\u540e\u5929\u4e0a\u5348\u5341\u70b9\u5f00\u4f1a\uff0c\u6301\u7eed45\u5206\u949f",
      sunday,
    ).date,
  ).toBe("2026-12-23");
  for (const source of [
    "\u660e\u5929\u665a\u4e0a\u5341\u4e8c\u70b9\u5f00\u4f1a\uff0c\u65f6\u957f\u4e00\u5c0f\u65f6",
    "\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u5f00\u4f1a\uff0c\u53d6\u6d88\u539f\u5b9a\u7684\u4e94\u70b9\u573a",
    "\u660e\u5929\u665a\u4e0a\u5341\u4e00\u70b9\u5f00\u4f1a\uff0c\u63a8\u8fdf2\u5c0f\u65f6",
  ]) {
    expect(prepareFields("calendar", source, sunday).time).toBe("");
  }
});
test.each([
  ["\u5b9e\u4ed8 \uffe51,280.00\u5143\uff0c\u542b\u670d\u52a1\u8d39 50\u5143", "1280.00"],
  ["\u5b9e\u4ed8 \uffe51.2\u4e07\u5143", "12000"],
  ["\u5b9e\u4ed8 \uffe50.012345\u4e07\u5143", "123.45"],
  ["\u5b9e\u4ed8 \uffe538\u57575\uff08\u542b\u914d\u9001\u8d39\uff09", "38.50"],
  ["\u539f\u4ef7 45\u5143\uff0c\u4f18\u60e05\u5143\uff0c\u5b9e\u4ed840\u5143", "40"],
  ["\u5408\u8ba1 \uffe588.00\n\u5b9e\u4ed8 \uffe588.00\n\u9000\u6b3e \uffe520.00", ""],
  ["\u5b9e\u4ed8 \uffe580\u5143\uff0c\u5b9e\u4ed8 \uffe570\u5143", ""],
  ["\u5b9e\u4ed8 \uffe51,28.00\u5143\uff0c\u670d\u52a1\u8d39 50\u5143", ""],
  ["\u5b9e\u4ed8 \uffe538.1\u57575\uff08\u542b\u914d\u9001\u8d39\uff09", ""],
])("reviews the actual receipt total for %s", (source, amount) => {
  const fields = receiptFields("\u5546\u6237\uff1aTest\n2026-12-19\n" + source + "\n\u8bb0\u8d26");
  expect(fields).toMatchObject({ amount, currency: "CNY" });
  if (!amount) expect(invalidField("receipt", fields)).toBeTruthy();
  if (/\u9000\u6b3e|\u670d\u52a1\u8d39|\u4f18\u60e0/.test(source))
    expect(reviewNotice("receipt", source)).toBeTruthy();
});

test("does not promote a fee when a paid amount is unreadable or uses partial units", () => {
  for (const line of [
    "\u5b9e\u4ed8 \uffe51\u4e072\uff0c\u670d\u52a1\u8d39 50\u5143",
    "\u5b9e\u4ed8\u91d1\u989d\u5f85\u6838\u5bf9\uff0c\u670d\u52a1\u8d39 50\u5143",
    "\u5b9e\u4ed8 \uffe51.23456789\u4e07\u5143",
  ]) {
    expect(receiptFields(line).amount).toBe("");
  }
  expect(receiptFields("\u5b9e\u4ed8 45\u5143\uff0c\u542b\u670d\u52a1\u8d39 $2").currency).toBe("");
});

test("spoken expenses keep the payee separate from the amount and instruction", () => {
  const now = new Date(2026, 0, 1, 9);
  expect(
    receiptFields(
      "\u6628\u5929\u5728\u57ce\u5e02\u51fa\u79df\u8f66\u6253\u8f66\u82b1\u4e86 38.50 \u5143\uff0c\u5e2e\u6211\u8bb0\u4e00\u7b14",
      now,
      true,
    ),
  ).toEqual({
    date: "2025-12-31",
    merchant: "\u57ce\u5e02\u51fa\u79df\u8f66",
    currency: "CNY",
    amount: "38.50",
    category: "",
    notes: "",
  });
  expect(
    receiptFields(
      "\u4eca\u5929\u5728\u661f\u6cb3\u5496\u5561\u6d88\u8d39\u4e86 17 \u5143\uff0c\u5f52\u5165\u9910\u996e",
      now,
      true,
    ),
  ).toMatchObject({
    merchant: "\u661f\u6cb3\u5496\u5561",
    category: "\u9910\u996e",
    amount: "17",
    date: "2026-01-01",
  });
  expect(receiptFields("\u6628\u5929\u6253\u8f66\u82b1\u4e86 58 \u5143", now, true).merchant).toBe("");
  expect(
    receiptFields(
      "\u5e2e\u6211\u8bb0\u4e00\u7b14\u6253\u8f66\u8d39\n\u5546\u6237\uff1a\u57ce\u5e02\u51fa\u79df\u8f66\n\u6628\u5929\u5b9e\u4ed8 38.50 \u5143",
      now,
      true,
    ).merchant,
  ).toBe("\u57ce\u5e02\u51fa\u79df\u8f66");
  expect(receiptFields("I paid USD 12.50 at Blue Cafe yesterday", now, true)).toMatchObject({
    merchant: "Blue Cafe",
    date: "2025-12-31",
    amount: "12.50",
    currency: "USD",
  });
  expect(receiptFields("Merchant: Finch, Inc.\nPaid USD 42 today", now, true).merchant).toBe("Finch, Inc.");
  expect(
    receiptFields("\u8bb0\u4e00\u7b14 2026-12-18 \u5546\u6237\uff1a\u661f\u5df4\u514b 38\u5143", now, true)
      .merchant,
  ).toBe("\u661f\u5df4\u514b");
  expect(receiptFields("Keep this private\nPaid USD 42 today", now, true).merchant).toBe("");
});

test("short requests need a currency and equal amounts can belong to distinct expenses", () => {
  expect(receiptFields("\u8bb0\u4e00\u7b14\uff0c\u5496\u5561 2026-12-19").amount).toBe("");
  expect(receiptFields("\u8bb0\u4e00\u7b14\uff0c\u5496\u5561 2 \u676f").amount).toBe("");
  expect(receiptFields("\u6628\u5929\u6253\u8f66 38.5\uff0c\u5e2e\u6211\u8bb0\u4e00\u4e0b")).toMatchObject({
    amount: "38.5",
    currency: "",
  });
  expect(
    receiptFields(
      "\u5e2e\u6211\u8bb0\u4e00\u7b14\uff0c\u4eca\u5929\u5728\u661f\u6cb3\u5496\u5561\u82b1\u4e86 20 \u5143\uff0c\u4eca\u5929\u5728\u5546\u573a\u82b1\u4e86 20 \u5143",
    ).amount,
  ).toBe("");
});
