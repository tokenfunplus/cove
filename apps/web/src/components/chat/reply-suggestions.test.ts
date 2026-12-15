import { expect, test } from "vitest";
import { isLetterRequest, suggestFollowUps } from "./reply-suggestions";

const answer = "The brightness of the dawn changes as the sun comes over the horizon.";

test("suggestions stay out of greetings, ambiguous short answers and absent requests", () => {
  expect(suggestFollowUps("Hello", "Hello, how can I help?")).toEqual([]);
  expect(suggestFollowUps("Okay", answer)).toEqual([]);
  expect(suggestFollowUps("", answer.repeat(12))).toEqual([]);
  expect(suggestFollowUps("Tell me more", answer.repeat(12))[0].label).toBe("Key takeaways");
});

test.each([
  ["Explain twilight", "Give an example"],
  ["Write an invitation", "Make it shorter"],
  ["Plan the afternoon", "Make a checklist"],
  ["Compare these two recipes", "Compare side by side"],
  ["Suggest some names", "Try a new angle"],
  ["\u4fee\u6539\u8fd9\u6bb5\u4ee3\u7801", "Add tests"],
  ["\u63a8\u8350\u98df\u8c31", "Shopping list"],
])("matches useful follow-ups to %s", (question, label) => {
  const suggestions = suggestFollowUps(question, answer);
  expect(suggestions).toHaveLength(2);
  expect(suggestions[0].label).toBe(label);
  expect(suggestions.every(item => item.prompt && !item.prompt.includes(answer))).toBe(true);
});

test("letters are distinguished from unrelated words", () => {
  expect(isLetterRequest("Draft a welcome note.")).toBe(true);
  expect(isLetterRequest("Help with lettering")).toBe(false);
  expect(isLetterRequest("\u5199\u4e00\u5c01\u9080\u8bf7\u51fd")).toBe(true);
});
