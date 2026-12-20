import { expect, test } from "vitest";
import { createStreamingChunks } from "./MarkdownMessage";

test.each([["~~~ts", "~~~"], ["````", "````"], ["$$", "$$"], ["\\[", "\\]"], ["`", "`"]])(
  "keeps blank lines inside %s and seals the completed block", (open, close) => {
    const split = createStreamingChunks();
    const first = open + "\n" + "a".repeat(550) + "\n\nmore";
    expect(split(first)).toEqual([first]);
    const completed = first + "\n" + close;
    expect(split(completed + "\n\nnext")).toEqual([completed, "next"]);
    expect(split(completed + "\n\nnext!")).toEqual([completed, "next!"]);
    expect(split("retry")).toEqual(["retry"]);
  },
);

test("a fence with a short inner delimiter is not sealed", () => {
  const text = "~~~~ts\n" + "long\n".repeat(150) + "~~~\n\ntail";
  expect(createStreamingChunks()(text)).toEqual([text]);
});
