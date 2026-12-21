import { changedNumbers } from "./instructions";
import { expect, test } from "vitest";
import {
  compile,
  exportRecipe,
  inlineIntent,
  matchesTrigger,
  proposedRecipe,
  recallTerms,
  recipeFromFile,
  suggestPlan,
  templates,
  validSteps,
} from "./plan";

test("teaching proposes a reviewable recipe without storing the triggering draft", () => {
  const item = proposedRecipe(
    "\u4ee5\u540e\u6211\u53d1\u82f1\u6587\u6280\u672f\u6587\u7ae0\uff0c\u5148\u7ffb\u8bd1\u6210\u4e2d\u6587\uff0c\u603b\u7ed3\u8981\u70b9\uff0c\u6700\u540e\u6536\u85cf\u5230\u9605\u8bfb\u6e05\u5355\u3002",
  );
  expect(item?.steps).toEqual(["translate", "summarize", "reading"]);
  expect(item?.trigger).toBe("\u82f1\u6587\u6280\u672f\u6587\u7ae0");
  expect(matchesTrigger("A useful design note with enough text to read. ".repeat(6), item!)).toBe(true);
  expect(proposedRecipe("Whenever I say recap, extract only the decisions.")?.steps).toEqual([
    "custom",
    "draft",
  ]);
  expect(
    proposedRecipe("\u4ee5\u540e\u6211\u8bf4\u884c\u7a0b\uff0c\u4e0d\u8981\u4fdd\u5b58"),
  ).toBeUndefined();
  expect(matchesTrigger("Don't file a receipt", templates[0])).toBe(false);
  expect(matchesTrigger("receipted", templates[0])).toBe(false);
});

test("a shared skill is a bounded recipe without instance identity or a command channel", () => {
  const rich = { ...templates[0], id: "local-id", revision: 4, private: "sample" };
  expect(JSON.parse(exportRecipe(rich))).toEqual({ format: "cove.skill/1", ...templates[0] });
  expect(recipeFromFile(exportRecipe(rich))).toEqual(templates[0]);
  for (const steps of [
    [],
    ["execute"],
    ["draft", "todos"],
    ["todos", "ocr"],
    ["custom"],
    Array(9).fill("translate"),
  ]) {
    expect(() => recipeFromFile(JSON.stringify({ ...rich, format: "cove.skill/1", steps }))).toThrow();
  }
  expect(templates.every((entry) => validSteps(entry.steps))).toBe(true);
});

test("the planner respects explicit choices and separates recall from writes", () => {
  expect(
    compile(
      "\u5e2e\u6211\u6574\u7406\u8fd9\u6b21\u4f1a\u8bae\u5f55\u97f3\uff0c\u628a\u9700\u8981\u8ddf\u8fdb\u7684\u4e8b\u60c5\u5b89\u6392\u597d",
    ),
  ).toEqual(templates[2].steps);
  expect(
    suggestPlan(
      "\u6211\u4e0a\u4e2a\u6708\u8ba8\u8bba\u7684\u90a3\u4e2a\u672c\u5730\u6a21\u578b\u65b9\u6848\uff0c\u540e\u6765\u4e3a\u4ec0\u4e48\u6ca1\u91c7\u7528",
      false,
      false,
    ),
  ).toEqual(["recall", "draft"]);
  expect(
    recallTerms(
      "\u6211\u4e0a\u4e2a\u6708\u8ba8\u8bba\u7684\u90a3\u4e2a\u672c\u5730\u6a21\u578b\u65b9\u6848\uff0c\u540e\u6765\u4e3a\u4ec0\u4e48\u6ca1\u91c7\u7528",
    ),
  ).toContain("\u672c\u5730\u6a21\u578b");
  expect(suggestPlan("\u4e0d\u8981\u8bb0\u8d26", true, true)).toEqual([]);
  expect(suggestPlan("@Travel log save receipt", false, false)).toEqual([]);
  expect(suggestPlan("Receipt 134", true, true)).toEqual(["receipt"]);
  expect(suggestPlan("\u5e2e\u6211\u590d\u4e60\u65e5\u8bed", false, false)).toEqual(["japanese"]);
  expect(suggestPlan("https://example.invalid/reading", false, true)).toEqual(["reading"]);
  expect(suggestPlan("USD $11 or $16", true, false)).toEqual(["calculate"]);
  expect(suggestPlan("We spoke at the meeting.", false, false)).toEqual([]);
  expect(suggestPlan("\u5b89\u6392\u660e\u5929\u7684\u4f1a\u8bae", false, false)).toEqual(["calendar"]);
  expect(suggestPlan("", true, true)).toEqual(["ocr"]);
});

test("translation review flags changed numbers and missing values without requiring word order", () => {
  expect(changedNumbers("Cost 38.50 at 15:30", "15:30 \u8f66\u8d39 38.50")).toBe(false);
  expect(changedNumbers("Cost 38.50", "\u4e09\u5341\u516b.\u4e94\u5143")).toBe(true);
  expect(changedNumbers("15:30", "05:30")).toBe(true);
  expect(changedNumbers("38.50 and 38.50", "38.50")).toBe(true);
  expect(changedNumbers("no numbers", "none")).toBe(false);
});

test("quoted labels, code and declined actions stay in chat", () => {
  for (const text of [
    'Translate "Save this receipt" to Spanish',
    "Don\u2019t save this receipt",
    "\u522b\u518d\u8bb0\u8d26",
    "Here is some code: \x60\x60\x60 save this receipt",
  ]) {
    expect(suggestPlan(text, true, true)).toEqual([]);
    expect(matchesTrigger(text, templates[0])).toBe(false);
  }
});

test.each([
  "\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u534a\u5f00\u4ea7\u54c1\u5468\u4f1a\uff0c\u65f6\u957f45\u5206\u949f",
  "\u4e0b\u5468\u4e00\u4e0a\u5348\u5341\u70b9\u5f00\u4f1a\uff0c\u6301\u7eed90\u5206\u949f",
  "\u660e\u5929\u7684\u4f1a\u4ece\u4e0b\u5348\u4e24\u70b9\u6539\u5230\u56db\u70b9\uff0c\u5e2e\u6211\u6392\u4e00\u4e0b\u65e5\u7a0b",
])("proposes dates in chat and quick tasks for %s", (text) => {
  expect(suggestPlan(text, false, false)).toEqual(["calendar"]);
  expect(compile(text)).toEqual(["calendar"]);
});
test.each([
  "\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u7684\u4f1a\u5df2\u7ecf\u53d6\u6d88\u4e86\uff0c\u4e0d\u8981\u518d\u5b89\u6392\u3002",
  "\u660e\u5929\u7684\u4ea7\u54c1\u5468\u4f1a\u53d6\u6d88\u4e86",
  "\u540c\u4e8b\u8bf4“\u5e2e\u6211\u628a\u8fd9\u5f20\u56fe\u7684\u80cc\u666f\u53bb\u6389”\uff0c\u6211\u8be5\u600e\u4e48\u56de\u590d\uff1f",
])("declines discussed actions for %s", (text) => {
  expect(suggestPlan(text, true, true)).toEqual([]);
  expect(compile(text)).toEqual(["draft"]);
});
test("accepts an incoming report as the trigger for a reviewed routine", () => {
  expect(
    proposedRecipe(
      "\u4ee5\u540e\u6536\u5230\u82f1\u6587\u5468\u62a5\uff0c\u5148\u7ffb\u8bd1\u6210\u4e2d\u6587\uff0c\u518d\u63d0\u70bc\u91cd\u70b9\uff0c\u6700\u540e\u6536\u85cf\u3002",
    )?.steps,
  ).toEqual(["translate", "summarize", "reading"]);
});

test("recognize a short purchase, but leave questions and hypothetical expenses alone", () => {
  for (const draft of [
    "\u6628\u5929\u5728\u57ce\u5e02\u51fa\u79df\u8f66\u6253\u8f66\u82b1\u4e86 38.50 \u5143\uff0c\u5e2e\u6211\u8bb0\u4e00\u7b14",
    "\u4eca\u5929\u5728\u661f\u6cb3\u5496\u5561\u82b1\u4e86 17 \u5143",
    "\u6628\u5929\u6253\u8f66\u82b1\u4e86 58 \u5143",
    "I paid USD 12.50 at Blue Cafe yesterday",
    "\u6628\u5929\u6253\u8f66 38.5\uff0c\u5e2e\u6211\u8bb0\u4e00\u4e0b",
    "Log this expense at Blue Cafe today for USD 12",
  ])
    expect(suggestPlan(draft, false, false)).toEqual(["receipt"]);
  for (const draft of [
    "\u6628\u5929\u6ca1\u6709\u82b1\u4e86 58 \u5143",
    "\u5982\u679c\u6211\u6628\u5929\u5b9e\u4ed8 38 \u5143\uff0c\u80fd\u62a5\u9500\u5417\uff1f",
    "\u6628\u5929\u6253\u8f66\u82b1\u4e86 58 \u5143\u8d35\u5417",
    "\u5e2e\u6211\u770b\u770b\u600e\u4e48\u8bb0\u8d26\uff0c\u6628\u5929\u5b9e\u4ed8 38 \u5143",
    "How do I log this expense?",
    "Do not save this receipt",
  ])
    expect(suggestPlan(draft, false, false)).toEqual([]);
});

test("distinguish a purchase from a request to record it", () => {
  for (const text of [
    "\u6628\u5929\u5728\u661f\u5df4\u514b\u82b1\u4e8638\u5143",
    "I paid USD 12.50 at Blue Cafe yesterday",
  ]) {
    expect(inlineIntent(text, false, suggestPlan(text, false, false)[0])).toBe("quiet");
  }
  for (const text of [
    "\u6628\u5929\u5728\u661f\u5df4\u514b\u5b9e\u4ed838\u5143\uff0c\u503c\u5417",
    "\u5e2e\u6211\u7ffb\u8bd1\uff1a\u6628\u5929\u5728\u661f\u5df4\u514b\u5b9e\u4ed838\u5143",
    "\u660e\u5929\u7684\u4f1a\u8bae\u8981\u8ba8\u8bba\u9884\u7b97\uff0c\u5e2e\u6211\u5199\u4e00\u6bb5\u5f00\u573a\u767d",
    "\u6211\u60f3\u5199\u4e00\u4e2a\u8bb0\u8d26\u7684\u5c0f\u7a0b\u5e8f",
    "\u6211\u8fd8\u8bb0\u5f97\u6211\u4eec\u4e0a\u6b21\u7684\u804a\u5929",
    "https://example.com/receipt",
    "Do not save this receipt",
  ]) {
    expect(inlineIntent(text, false, suggestPlan(text, false, false)[0])).toBe("none");
  }
  for (const text of [
    "\u6628\u5929\u5728\u661f\u5df4\u514b\u82b1\u4e8638\u5143\uff0c\u5e2e\u6211\u8bb0\u4e00\u7b14",
    "Log this expense at Blue Cafe today for USD 12",
    "\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u5f00\u4f1a\uff0c\u5f00\u4e00\u4e2a\u5c0f\u65f6",
    "\u8bf7\u628a\u660e\u5929\u4e0b\u5348\u4e24\u70b9\u7684\u4f1a\u8bae\u6539\u5230\u4e0b\u5348\u56db\u70b9\uff0c\u65f6\u957f45\u5206\u949f",
  ]) {
    expect(inlineIntent(text, false, suggestPlan(text, false, false)[0])).toBe("show");
  }
});

test("a mention of a past experience, meeting or habit is not an instruction", () => {
  const presentation = (text: string) => inlineIntent(text, false, suggestPlan(text, false, false)[0]);
  for (const draft of [
    "\u4e0a\u6b21\u6211\u4eec\u53bb\u4e0a\u6d77\uff0c\u5403\u5230\u4e86\u5f88\u597d\u5403\u7684\u9762",
    "\u4e0a\u6b21\u4e70\u7684\u8033\u673a\u53c8\u574f\u4e86\uff0c\u6362\u4ec0\u4e48\u597d",
    "\u6211\u660e\u5929\u8981\u5f00\u4f1a\uff0c\u6709\u70b9\u7d27\u5f20",
    "\u660e\u5929\u7684\u4f1a\u8bae\u5728\u54ea\u91cc",
    "\u6211\u4eca\u5929\u5f00\u4f1a\u5f00\u4e86\u4e00\u6574\u5929",
    "\u4eca\u5929\u5f00\u4f1a\u65f6\u53d1\u751f\u4e86\u4e00\u4ef6\u633a\u6709\u610f\u601d\u7684\u4e8b",
    "\u6211\u6700\u8fd1\u5f00\u59cb\u8bb0\u8d26\u4e86",
    "\u6211\u6253\u7b97\u517b\u6210\u8bb0\u8d26\u4e60\u60ef",
    "\u6211\u53ea\u662f\u60f3\u804a\u804a\u8bb0\u8d26\u8fd9\u4ef6\u4e8b",
    "Thanks for your help last time!",
    "I was exhausted after the meeting last time.",
    "\u5982\u679c\u6211\u4e70\u4e86\u5496\u5561\uff0c\u80fd\u5e2e\u6211\u8bb0\u4e00\u7b14\u5417\uff1f",
  ])
    expect(presentation(draft), draft).toBe("none");
  for (const draft of [
    "\u4e0a\u6b21\u6211\u4eec\u804a\u5230\u54ea\u4e86\uff1f",
    "\u4f60\u8fd8\u8bb0\u5f97\u4e0a\u6b21\u4f1a\u8bae\u4e0a\u6211\u4eec\u51b3\u5b9a\u4e86\u4ec0\u4e48\u5417\uff1f",
    "Do you remember what we agreed on last time?",
    "\u6628\u5929\u6253\u8f6638\u5143\uff0c\u80fd\u5e2e\u6211\u8bb0\u4e00\u7b14\u5417\uff1f",
    "\u8bc6\u522b\u8fd9\u5f20\u6253\u8f66\u5c0f\u7968\u7684\u91d1\u989d\uff0c\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u8bb0\u8d26\u3002",
    "\u8bb0\u8d26\uff0c\u6628\u5929\u5728\u661f\u5df4\u514b\u82b1\u4e8638\u5143",
    "\u5b89\u6392\u660e\u5929\u7684\u4f1a\u8bae",
  ])
    expect(presentation(draft), draft).toBe("show");
});
