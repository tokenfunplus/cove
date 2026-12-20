import { eventFields, eventOffsets, quantity, taskDate } from "./task-time.ts";
import type { TaskStep } from "@cove/api-contract";

export const targets = {
  receipt: {
    publisher: "cove",
    app: "receipt-ledger",
    name: "Receipt Ledger",
    action: "receipt.add",
    version: "0.3.0",
    hint: "Keep the merchant, date, amount and category in a local ledger.",
    required: ["merchant", "date", "amount", "currency"],
  },
  reading: {
    publisher: "bookshelf",
    app: "reading-inbox",
    name: "Reading Inbox",
    action: "inbox.add",
    version: "3.1.0",
    hint: "Save a link, excerpt and notes for later.",
    required: ["title"],
  },
  japanese: {
    publisher: "cove",
    app: "japanese-review-book",
    name: "Japanese Review Book",
    action: "review.addQuestion",
    version: "3.1.0",
    hint: "Save a question and an answer to practice later.",
    required: ["question", "answer"],
  },
  calendar: {
    publisher: "cove",
    app: "dayflow",
    name: "Dayflow",
    action: "schedule.prepare",
    version: "0.1.8",
    hint: "Review a proposed event in Dayflow, or download a calendar file.",
    required: ["title", "date", "time", "minutes"],
  },
  calculate: {
    publisher: "cove",
    app: "calca",
    name: "Calca",
    action: "sheets.prepare",
    version: "0.7.0",
    hint: "Prepare an editable calculation prompt. Generating in Calca is a separate model request.",
    required: ["description"],
  },
};
export type Destination = keyof typeof targets;
export function isDestination(step: TaskStep): step is Destination {
  return Object.hasOwn(targets, step);
}
export const limits: Record<string, number> = {
  merchant: 120,
  date: 10,
  amount: 16,
  currency: 3,
  category: 70,
  notes: 600,
  title: 180,
  url: 1000,
  passage: 2400,
  note: 3000,
  question: 4096,
  answer: 4096,
  time: 5,
  minutes: 3,
  description: 2000,
};
export const fieldLimit = (dest: Destination, key: string) =>
  dest === "calendar" && key === "title" ? 96 : limits[key];
export type Values = Record<string, string>;

// Rank spans, not whole lines. A service fee next to a paid total is a separate candidate.
function prices(line: string) {
  const matches: { rank: number; value: string; yuan: boolean }[] = [];
  const money =
    /(?<![\d.,\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\u767e\u5343\u4e07\u4ebf])(-?)(\d[\d,.]*\d|\d|[\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]{1,3})\s{0,3}([\u4e07\u5343\u767e\u4ebf]?)(?:(\u5757\u94b1?|\u5143)(?:([\u96f6\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\d])(?:\u6bdb|\u89d2)?([\u96f6\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\d])?(\u5206)?)?)?(?![\d.,]\d|[\u4e07\u5343\u767e\u4ebf\u5757\u5143\u89d2\u6bdb\u5206])/g;
  for (const m of line.matchAll(money)) {
    const [, sign, raw, scale, unit, tenths, ones, fen] = m;
    const before = line.slice(Math.max(0, m.index - 56), m.index);
    const prefix = /([¥\uffe5$€£]|CNY|RMB|USD|EUR|JPY|GBP|HKD|AUD|CAD)\s*$/i.exec(before);
    const label = (prefix ? before.slice(0, prefix.index) : before).replace(/[:\uff1a\s]+$/, "");
    const rank =
      /(?:\u5b9e\u4ed8|\u5b9e\u9645\u652f\u4ed8|\u5b9e\u9645\u4ed8\u6b3e|\u5b9e\u6536|\bpaid)$/i.test(label)
        ? 3
        : /(?:\u5408\u8ba1|\u603b\u8ba1|\btotal)$/i.test(label) && !/sub[ -]?total$/i.test(label)
          ? 2
          : 1;
    const tail = line.slice(m.index + m[0].length);
    if (!unit && !prefix && rank === 1 && !/(?:\u5e94\u4ed8|\u91d1\u989d)$/.test(label)) {
      // Without a currency, require a direct request immediately after the
      // number. A date or quantity following the same noun is not a price.
      if (
        !/(?:\u6253\u8f66\u8d39?|\u8f66\u8d39|\u5496\u5561|\u5348\u9910|\u665a\u9910|\u65e9\u9910|\u5916\u5356)$/.test(
          label,
        ) ||
        !/^\d/.test(raw) ||
        !/^[\uff0c, ]*(?:\u5e2e\u6211)?\u8bb0\u4e00\u4e0b/.test(tail)
      )
        continue;
    }
    const numeric = /^(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,6})?$/.test(raw);
    const plain = numeric ? raw.replaceAll(",", "") : /\d/.test(raw) ? "" : String(quantity(raw));
    let value = "";
    if (plain && Number.isFinite(Number(plain)) && !(tenths && (plain.includes(".") || scale))) {
      if (scale) {
        // Shift decimal digits exactly, preserving sub-unit amounts without floating point rounding.
        const [whole, fraction = ""] = plain.split(".");
        const places = { "\u767e": 2, "\u5343": 3, "\u4e07": 4, "\u4ebf": 8 }[scale]!;
        const digits = whole + fraction.padEnd(places, "0");
        const dot = whole.length + places;
        const part = digits.slice(dot).replace(/0+$/, "");
        value = digits.slice(0, dot).replace(/^0+(?=\d)/, "") + (part ? "." + part : "");
      } else if (tenths) {
        const cents = !ones && fen ? quantity(tenths) : quantity(tenths) * 10 + (ones ? quantity(ones) : 0);
        value = plain + "." + String(cents).padStart(2, "0");
      } else value = plain;
    }
    if (
      /^[\d\u96f6\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\u767e\u5343\u4e07\u4ebf]/.test(
        tail,
      ) ||
      /^[.\uff0c,]\d/.test(tail)
    )
      value = "";
    if (!/^\d{1,9}(?:\.\d{1,3})?$/.test(value)) value = "";
    matches.push({ rank, value: value && sign + value, yuan: !!unit });
  }
  return matches;
}

// Parse only a named payee. Leave a bare activity such as a taxi ride for the user to name.
function namedMerchant(source: string) {
  const label =
    /(?:\u5546\u5bb6|\u5546\u6237|\u6536\u6b3e\u65b9|merchant|vendor)\s*[:\uff1a]\s*([^\n]+)/i.exec(source);
  if (label) {
    return label[1]
      .split(
        /[\uff0c\u3002;\uff1b]|[,\s]+(?=(?:\u4eca\u5929|\u6628\u5929|\u5b9e\u4ed8|\u5408\u8ba1|paid\b|total\b|20\d\d[-./]|[¥\uffe5$€£]\s*\d|\d+(?:\.\d+)?\s*(?:\u5143|\u5757)))/i,
      )[0]
      .trim();
  }
  const en = /\bat +([a-z0-9][\w .&'-]{0,48}?)(?= +(?:today|yesterday|for |paid |on \d)|[,!\n]|\.?$)/i.exec(
    source,
  );
  if (en) return en[1].trim();
  const text = source.replace(
    /^(?:\u8bf7)?(?:\u5e2e\u6211)?(?:\u8bb0\u4e00\u7b14|\u8bb0\u4e2a\u8d26|\u8bb0\u8d26)?[\uff0c,:\uff1a\s]*(?:\u6211)?(?:\u4eca\u5929|\u6628\u5929|\u6628\u665a|\u524d\u5929)?(?:\u6211)?/,
    "",
  );
  const zh =
    /^(?:\u5728|\u7528|\u53bb|\u5750)?([\p{L}\d·]{2,24}?)(?=(?:\u6253\u8f66|\u82b1\u4e86|\u6d88\u8d39\u4e86?|\u4ed8\u4e86|\u5b9e\u4ed8|\u652f\u4ed8\u4e86?|\u4e70\u4e86|\u5403\u4e86)\s*(?:\u82b1\u4e86|\u4ed8\u4e86|\u5b9e\u4ed8)?\s*[¥\uffe5\d])/u.exec(
      text,
    );
  if (
    zh &&
    !/\u5e2e\u6211|\u8bf7|\u8bb0[\u8d26\u4e2a\u4e00]|\u4eca\u5929|\u6628\u5929|\u6628\u665a|\u524d\u5929|^\u7684|^\u6253\u8f66|^(?:\u5348\u9910|\u665a\u9910|\u5403\u996d|\u6253\u8f66\u8d39|\u4e70\u5496\u5561)$/.test(
      zh[1],
    )
  )
    return zh[1];
}

export function receiptFields(source: string, now = new Date(), explicitMerchant = false) {
  const lines = source
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const amounts = lines.flatMap(prices);
  const rank = amounts.reduce((best, m) => Math.max(m.rank, best), 0);
  // Two purchases for the same price still require separate review.
  const choices = amounts.filter((m) => m.rank === rank);
  const currencies = new Set(
    Array.from(source.matchAll(/\b(CNY|USD|JPY|EUR|GBP|HKD|AUD|CAD|RMB)\b/gi), (m) =>
      m[1].toUpperCase().replace("RMB", "CNY"),
    ),
  );
  if (source.includes("\u4eba\u6c11\u5e01") || amounts.some((m) => m.yuan)) currencies.add("CNY");
  if (source.includes("€")) currencies.add("EUR");
  if (source.includes("£")) currencies.add("GBP");
  if (!currencies.size && source.includes("\uffe5")) currencies.add("CNY");
  const merchant =
    namedMerchant(source) ??
    (explicitMerchant
      ? ""
      : lines.find(
          (line) =>
            line.length <= 80 &&
            !prices(line).length &&
            !/\d|[¥\uffe5$€£]|\u5c0f\u7968|\u6536\u636e|\u53d1\u7968|receipt|invoice|\u5408\u8ba1|\u5b9e\u4ed8|\u8bb0\u8d26|\u8bb0\u4e00\u7b14|\u8bb0\u4e2a\u8d26|\u91d1\u989d|total|\b(?:expense|purchase|payment|today|yesterday)\b/i.test(
              line,
            ),
        ));
  return {
    merchant: merchant ?? "",
    date: taskDate(source, now),
    amount:
      choices.length === 1 &&
      !refund.test(source) &&
      !(
        rank < 3 &&
        /\u5b9e\u4ed8|\u5b9e\u9645\u652f\u4ed8|\u5b9e\u9645\u4ed8\u6b3e|\u5b9e\u6536|\bpaid\b/i.test(source)
      )
        ? choices[0].value
        : "",
    currency:
      currencies.size === 1 &&
      !(source.includes("$") && !["USD", "CAD", "AUD", "HKD"].some((code) => currencies.has(code)))
        ? [...currencies][0]
        : "",
    category:
      /(?:^|[\s\uff0c,\u3002])(?:\u5206\u7c7b[\uff1a:]?|\u5f52\u5165|\u5f52\u4e3a|\u8ba1\u5165|\bcategory:)\s*([a-z\p{Script=Han}][\p{L}\d -]{0,30})(?=[\uff0c,\u3002.\n]|$)/iu
        .exec(source)?.[1]
        .trim() ?? "",
    notes: "",
  };
}

const refund =
  /\u9000\u6b3e|\u9000\u56de|\u9000\u8d27|\u8fd4\u73b0|\u51b2\u9500|\b(?:refund(?:ed)?|cashback|chargeback)\b/i;

export function reviewNotice(step: Destination, source: string) {
  if (step === "receipt") {
    if (refund.test(source))
      return "Refund or credit detected. Enter the signed amount to record and check the currency.";
    if (
      /\d\s*[\u4e07\u5343\u767e\u4ebf]|[\u5143\u5757]\s*[\u96f6\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\d]|\u670d\u52a1\u8d39|\u4f18\u60e0|\b(?:discount|service fee)\b/i.test(
        source,
      )
    )
      return "Check the final amount, including any units, fees or discounts.";
  }
  if (step === "calendar") {
    const alert = eventOffsets(source).alert;
    const messages: string[] = [];
    if (/\u63d0\u9192|\u901a\u77e5|\u53eb\u6211|\b(?:remind\w*|alert\w*)\b/i.test(source))
      messages.push(
        alert
          ? "Calendar file only: a reminder " +
              alert +
              " minutes before the event. Set it separately in Dayflow."
          : "Add the reminder separately. No alert will be included.",
      );
    if (
      /\u63a8\u8fdf|\u63a8\u540e|\u63d0\u524d(?![^\uff0c\u3002,\n]{0,12}\u63d0\u9192)|\u5ef6\u540e|\u6539\u5230|\u6539\u4e3a|\u53d6\u6d88|\u5f80[\u524d\u540e]\u632a|\b(?:reschedule|move|postpone|delay|cancel)\b/i.test(
        source,
      )
    )
      messages.push(
        "Check the new start and duration. This creates an event and leaves existing events unchanged.",
      );
    return messages.join(" ");
  }
  return "";
}

const categoryRule =
  /(?:\u5f52\u5165|\u5f52\u4e3a|\u8ba1\u5165|\u8bb0\u5728|\u5206\u5230|\u5f52\u5230|\bunder |\bas |\bcategory[: ]+)\s*([^,\uff0c\u3002.;\n]{1,32})/i;

export function categoryHint(text: string, source?: string) {
  const match = text.match(categoryRule);
  if (!match) return;
  if (source !== undefined) {
    const subject = text.slice(0, match.index).trim().toLowerCase();
    if (subject.length < 2 || !source.toLowerCase().includes(subject)) return;
  }
  return match[1].trim();
}

export function prepareFields(step: Destination, source: string, now = new Date()): Values {
  const text = source.trim();
  const [first = "", ...rest] = text.split(/\r?\n/).filter((line) => line.trim());
  switch (step) {
    case "receipt":
      return receiptFields(text, now);
    case "calendar":
      return {
        title: first.replace(/^[-*#\s]+/, ""),
        ...eventFields(text, now),
      };
    case "japanese": {
      // Only skip a recognized review heading followed by a complete card.
      const heading =
        rest.length >= 2 &&
        /^(?:\u65e5\u672c\u8a9e(?:\u306e)?\u5fa9\u7fd2|\u65e5\u8bed\u590d\u4e60|japanese review)$/i.test(
          first.trim(),
        );
      const question = heading ? rest[0] : first;
      return {
        question: question.replace(/^Q(?:uestion)?[:\uff1a]\s*/i, ""),
        answer: (heading ? rest.slice(1) : rest).join("\n").replace(/^A(?:nswer)?[:\uff1a]\s*/i, ""),
      };
    }
    case "reading":
      return {
        title: first.slice(0, 100),
        url: text.match(/https?:\/\/[^\s<>"\uff0c\u3002]+/)?.[0] ?? "",
        passage: text,
        note: "",
      };
    case "calculate":
      return { description: text };
  }
}

export function validDate(value: string) {
  const d = new Date(value);
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
}

export function invalidField(step: Destination, fields: Values) {
  if (targets[step].required.some((name) => !fields[name]?.trim())) return "Complete the required fields.";
  if (Object.keys(fields).some((name) => Array.from(fields[name]).length > fieldLimit(step, name)))
    return "Shorten the highlighted fields.";
  if ("date" in fields && !validDate(fields.date)) return "Check the date.";
  if (
    step === "receipt" &&
    (!/^[A-Z]{3}$/.test(fields.currency) || !/^-?(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(fields.amount))
  )
    return "Use a three-letter currency and a decimal amount.";
  if (
    step === "calendar" &&
    (!/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.time) ||
      !/^[1-9]\d{0,2}$/.test(fields.minutes) ||
      +fields.minutes > 720)
  )
    return "Check the time and duration (1–720 minutes).";
  if (step === "reading" && fields.url && !/^https?:\/\/\S+$/i.test(fields.url))
    return "Enter a full HTTP or HTTPS link.";
  return "";
}

// Floating local times preserve the wall-clock values the user reviewed.
export function calendarText(values: Values, source = "") {
  const { alert } = eventOffsets(source);
  if (invalidField("calendar", values)) throw Error("Invalid event");
  const title = values.title
    .replace(/\\/g, "\\\\")
    .replace(/\r\n?|\n/g, "\\n")
    .replace(/[,;]/g, (c) => "\\" + c);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const start = values.date.replaceAll("-", "") + "T" + values.time.replace(":", "") + "00";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Cove//Personal tasks//EN",
    "BEGIN:VEVENT",
    "UID:" + crypto.randomUUID() + "@cove.local",
    "DTSTAMP:" + stamp,
    "DTSTART:" + start,
    "DURATION:PT" + values.minutes + "M",
    "SUMMARY:" + title,
    ...(alert
      ? [
          "BEGIN:VALARM",
          "TRIGGER:-PT" + alert + "M",
          "ACTION:DISPLAY",
          "DESCRIPTION:Event reminder",
          "END:VALARM",
        ]
      : []),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  return lines
    .map((line) => {
      let folded = "",
        size = 0;
      const encoder = new TextEncoder();
      for (const c of line) {
        const bytes = encoder.encode(c).length;
        if (size + bytes > 75) {
          folded += "\r\n ";
          size = 1;
        }
        folded += c;
        size += bytes;
      }
      return folded;
    })
    .join("\r\n");
}

export function download(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
