import { expect, test } from "vitest";
import sample from "../fixtures/visual-reply.json";
import { cardBlock, cardFallback } from "./interactive-source";
import { parseCardJSON } from "./interactive";
import { isVisualJSON } from "./visual";

test("v2 routing handles key order, fractions, and the existing fence grammar", () => {
  const { cove_ui, ...rest } = sample;
  const json = JSON.stringify({ ...rest, cove_ui });
  for (const body of [
    JSON.stringify(sample),
    "```json\n" + json + "\n```",
    "Short reply.\n\n```cove-ui\n" + json + "\n```",
  ]) {
    const block = cardBlock(body);
    expect(block?.complete).toBe(true);
    expect(isVisualJSON(block!.json)).toBe(true);
    expect(cardFallback(block!.json)).toBe(sample.title);
  }
  expect(isVisualJSON('{"cove_ui":1}')).toBe(false);
  expect(isVisualJSON('{"version":"cove-card-v2"}')).toBe(false);
  expect(() => parseCardJSON(json)).toThrow();
  expect(() => parseCardJSON('{"cove_ui":2,"x":1,"x":2}', true)).toThrow();
  expect(() => parseCardJSON('{"cove_ui":2,"x":2.005}', true)).toThrow();
});
