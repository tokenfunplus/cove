import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { compactHistory, condense, repeatedMessages } from "@/lib/chat/context-budget";
import { conversationTimeline } from "@/lib/chat/timeline";
import { expect, test } from "vitest";
import {
  fitBudget,
  timeOrder,
  visualTable,
  ingredient,
  markdownTable,
  rankOptions,
} from "@/lib/chat/visual-table";
import { passageOffsets, passages } from "@/lib/chat/reading-blocks";
import { figureChecks } from "./Arena";
import { preference } from "./MemoryMatch";
import { price } from "./Insights";
import { harborLight } from "../chat/SkinIllustration";

test("portable drafts use original prompts without staging attachment text or reasoning", () => {
  const { completedView, completedBatch } = createWorkspaceFixture();
  completedBatch.selected_generation_id = completedBatch.targets[0].generation.id;
  completedBatch.input_content = "A test prompt\n\nprivate source text";
  const ids = [completedBatch.selected_generation_id];
  completedView.messages[1].body = "<think>private reasoning</think>Public reply";
  const preview = [
    { role: "system", content: "provider instructions" },
    { role: "user", content: completedBatch.input_content },
    { role: "assistant", content: completedView.messages[1].body + "\n\nprivate cited web source" },
    { role: "user", content: "Next" },
  ];
  const history = compactHistory(completedView, preview, ids);
  expect(history).toEqual([
    { role: "user", content: "A test prompt" },
    { role: "assistant", content: "Public reply" },
  ]);
  expect(condense(history, ["pin", "pin"], "Next")).not.toMatch(/private|provider instructions/);
  const changed = [...preview];
  changed[1] = { role: "user", content: "A different turn from another tab" };
  expect(compactHistory(completedView, changed, ids)).toEqual([]);
  expect(compactHistory(completedView, preview, ["different-answer"])).toEqual([]);
  expect(compactHistory(completedView, preview)).toEqual([]);
  completedBatch.context_skipped = true;
  expect(compactHistory(completedView, preview, ids)).toEqual([]);
});
test("compaction follows a saved selection through retries and excludes card payloads", () => {
  const { completedView, completedBatch } = createWorkspaceFixture();
  const reply = completedView.messages[1];
  const id = "previous-attempt";
  completedBatch.selected_generation_id = id;
  completedBatch.selected_answer = {
    generation_id: id,
    assistant_message_id: reply.id,
    model_id: "model",
    provider_name: "Provider",
  };
  completedBatch.interactive = true;
  reply.body = 'Read this.\n\x60\x60\x60cove-ui\n{"cove_ui":1}\n\x60\x60\x60';
  const preview = [
    { role: "user", content: "A test prompt" },
    { role: "assistant", content: "Interactive card: title" },
    { role: "user", content: "Next" },
  ];
  const history = compactHistory(completedView, preview, [id]);
  expect(history[1].content.trim()).toBe("Read this.");
  completedBatch.selected_answer.assistant_message_id = "missing";
  expect(compactHistory(completedView, preview, [id])).toEqual([]);
});

test("excluding repeats keeps the first remaining occurrence of each role", () => {
  const user = { role: "user", content: "Repeat this" };
  const history = [user, { ...user, role: "assistant" }, user, user];
  expect(repeatedMessages(history, ["skip"])).toEqual([false, false, false, true]);
  expect(repeatedMessages(history, ["pin"])).toEqual([false, false, true, true]);
});

test("the timeline cannot give away a blind comparison before reveal", () => {
  const { completedView, completedBatch } = createWorkspaceFixture(2);
  const hidden = conversationTimeline(
    completedView,
    undefined,
    (key) => key === completedBatch.client_request_id,
  );
  expect(hidden[0].excerpt).toBe("Blind comparison");
  expect(conversationTimeline(completedView, undefined, () => false)[0].excerpt).toContain(
    "Answer from",
  );
  completedBatch.selected_generation_id = completedBatch.targets[1].generation.id;
  expect(conversationTimeline(completedView, undefined, () => true)[0].excerpt).toContain(
    "model-two",
  );
});
test("memory candidates respect the editor's UTF-16 length limit", () => {
  expect(preference("I prefer " + "\u{1f30a}".repeat(1000))).toBeUndefined();
});
test("budget reductions preserve the limit down to the last cent", () => {
  expect(fitBudget([1, 1, 1], 1)).toEqual([0.33, 0.34, 0.33]);
  expect(fitBudget([0, 0], 20)).toEqual([0, 0]);
  expect(fitBudget([3, 7], 0)).toEqual([0, 0]);
  expect(fitBudget([5, 10], 20)).toEqual([5, 10]);
});
test("budgets require one monetary measure and consistent units", () => {
  const withQuantity = "Item|Quantity|Cost\n---|---|---\nBus|2|$5\nTrain|1|\u20ac10";
  const byCurrency = "Item|Amount|Currency\n---|---|---\nBus|12|USD\nTrain|24|EUR";
  expect(visualTable(withQuantity, "budget")?.budget).toBe(false);
  expect(visualTable(byCurrency, "expenses")?.budget).toBe(false);
  expect(visualTable(byCurrency.replace("EUR", "USD"), "expenses")?.budget).toBe(true);
  expect(visualTable("Task|Hours\n---|---\nA|2\nB|5", "budget")?.budget).toBe(false);
  expect(visualTable("Item|Cost\n---|---\nA|20\nB|50", "budget")?.budget).toBe(true);
});
test("time sorting stays inside the date, leaves skipped stops and declines ambiguous times", () => {
  const headers = ["Day", "Time"];
  const rows = [
    ["Fri", "11:10"],
    ["Fri", "12:20"],
    ["Fri", "9:30"],
    ["Sat", "07:00"],
  ];
  const order = [0, 1, 2, 3];
  expect(timeOrder(headers, rows, order, [0, 2, 3])).toEqual([2, 1, 0, 3]);
  rows[2][1] = "9 PM";
  expect(timeOrder(headers, rows, order, order)).toEqual(order);
});
test("workshops only activate for structurally compatible answers and requests", () => {
  const route = "Day | Time | Activity\n---|---|---\nMon|9:00|Walk\nMon|10:00|Swim";
  expect(visualTable(route, "itinerary")?.tool).toBe("itinerary");
  expect(visualTable(route, "generic data")).toBeUndefined();
  const cards = "Question | Answer\n---|---\nOne|First\nTwo|Second";
  expect(visualTable(cards, "Study cards")?.tool).toBe("study");
  expect(visualTable(cards, "Compare")?.tool).toBeUndefined();
  expect(visualTable(cards + "\nTwo|Second", "Study cards")).toBeUndefined();
  expect(
    visualTable("\u95ee\u9898|\u7b54\u6848\n---|---\nQ|A\nY|Z", "\u590d\u4e60\u5361")?.tool,
  ).toBe("study");
  expect(markdownTable(["Time", "Activity"], [["09:00", "Tea | coffee\nand toast"]])).toContain(
    "Tea \\| coffee and toast",
  );
});
test("recipes reject ambiguous units, ranges, and invalid divisors", () => {
  expect(ingredient("1 1/2 cups")?.quantity).toBe(1.5);
  expect(ingredient("1/4 cup")).toEqual({ quantity: 0.25, unit: "cup" });
  for (const s of ["0 g", "1/0 kg", "2-3 g", "2 x 30 ml", "2.5.1"])
    expect(ingredient(s)).toBeUndefined();
  const recipe = "Ingredient | Amount\n---|---\nTea|1/2 tsp\nWater|";
  expect(visualTable(recipe + "250 ml", "recipe")?.tool).toBe("recipe");
  expect(visualTable(recipe + "to taste", "recipe")?.tool).toBeUndefined();
});
test("decision scores normalize units, respect direction and ignore constant criteria", () => {
  const table = visualTable(
    "Place|Cost|Days|Stars\n---|---|---|---\nA|$500|2|5\nB|$600|5|5",
    "compare",
  );
  expect(table?.tool).toBe("decision");
  const criteria = [
    { weight: 3, lower: true },
    { weight: 1, lower: false },
    { weight: 5, lower: true },
  ];
  expect(rankOptions(table!.series, criteria)).toEqual([
    { i: 0, score: 75 },
    { i: 1, score: 25 },
  ]);
  expect(
    rankOptions(
      table!.series,
      criteria.map((c) => ({ ...c, weight: 0 })),
    ),
  ).toEqual([]);
});
test("figure checks require different answers, preserve units and skip fenced snippets", () => {
  const a = ["1. Walk 2 km", "Same", "~~~js\nconst v=12\n~~~"];
  const b = ["3. Walk 2 km", "Same", "~~~js\nconst v=13\n~~~"];
  expect(figureChecks([a, b])).toEqual([]);
  expect(figureChecks([a, ["Walk 5 mi"]])).toEqual([]);
  expect(figureChecks([a, ["Walk 5 km"]])).toEqual([
    [
      { index: 0, line: a[0] },
      { index: 1, line: "Walk 5 km" },
    ],
  ]);
  expect(figureChecks([["Walk 1 km", "Walk 3 km"], ["Walk 3 km"]])).toEqual([]);
});
test("reader references distinguish duplicate passages after hidden text and CRLF", () => {
  const prose = "Repeated\r\nline\r\n\r\nRepeated\r\nline";
  const body = "<think>Repeated\r\nline</think>\r\n" + prose;
  const offsets = passageOffsets(body, prose, passages(prose));
  expect(offsets.map((v) => body.slice(v?.from, v?.to))).toEqual([
    "Repeated\r\nline",
    "Repeated\r\nline",
  ]);
  expect(offsets[1]?.from).toBe(body.lastIndexOf("Repeated"));
  expect(offsets[0]?.from).toBe(body.indexOf(prose));
});
test("memory candidates preserve decimal values and never save a truncated preference", () => {
  expect(preference("I prefer 1.5 km walks. Next.")).toBe("I prefer 1.5 km walks");
  expect(preference("I prefer " + "x".repeat(2000))).toBeUndefined();
});
test("fractional estimated charges stay distinct from zero", () => {
  expect(price(0)).toBe("$0.0000");
  expect(price(0.000005)).toBe("<$0.0001");
  expect(price(0.0001)).toBe("$0.0001");
});
test("light changes at each local boundary", () => {
  expect([4, 5, 8, 9, 16, 17, 19, 20].map(harborLight)).toEqual([
    "night",
    "dawn",
    "dawn",
    "day",
    "day",
    "sunset",
    "sunset",
    "night",
  ]);
});
