import { expect, test } from "vitest";
import { mealCommand, proposedMealEdit } from "./meal-command";

test("a conjunction inside a dish name survives an additional instruction", () => {
  const menu = "Mac and cheese, 2 servings.";
  expect(proposedMealEdit('{"replace":"Mac and cheese"}', menu)).toBe("swap out Mac and cheese");
  expect(mealCommand("swap out Mac and cheese and serve 3", menu)).toBe(true);
  expect(mealCommand("swap out Mac and explain why", menu)).toBe(false);
});

const summary = "You chose Cucumber ribbons and Egg fried rice, 2 servings.";
test("a proposed change uses the displayed dish and a validated serving count", () => {
  expect(proposedMealEdit('{"servings":3,"replace":"Cucumber ribbons","lighter":true}', summary))
    .toBe("swap out Cucumber ribbons, serve 3, less oil and salt");
  expect(proposedMealEdit('{"servings":2}', "\u86cb\u7092\u996d")).toBe("\u6539\u62102\u4eba\u4efd");
});

test.each([
  '{}', '[]', 'null', 'plain text', '{"servings":null}', '{"servings":"2"}', '{"servings":-1}',
  '{"servings":13}', '{"servings":1.5}', '{"replace":"Pork"}', '{"replace":" "}', '{"lighter":0}',
  '{"servings":2,"mode":"flex"}', '{"replace":"Egg fried rice, allow shopping"}',
  '{"action":"meals.edit","servings":3}', '{"servings":4}' + ' '.repeat(512),
])("reject invalid model proposals without a partial edit · %s", raw => {
  expect(proposedMealEdit(raw, summary)).toBeUndefined();
});
