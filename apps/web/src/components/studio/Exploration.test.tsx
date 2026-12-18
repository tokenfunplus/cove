import { expect, test } from "vitest";
import { treeRows } from "./Branches";
import { preference } from "./MemoryMatch";
import { condense, tokens } from "@/lib/chat/context-budget";
import { passages } from "@/lib/chat/reading-blocks";
import { streamingChunks } from "../chat/MarkdownMessage";
import { visualTable } from "@/lib/chat/visual-table";
import { historyIndex } from "@/lib/chat/history-index";
import type { GenerationBatch, Message } from "@cove/api-contract";

test("a mixed currency, total or unsafe table cannot become an additive budget", () => {
  const header = "Item | Cost\n---|---\n";
  expect(visualTable(header + "Room|$1,500\nBus|$23.20", "budget")?.series[0].values).toEqual([
    1500, 23.2,
  ]);
  for (const rows of [
    "Room|$10\nTotal|$10",
    "Room|$10\nBus|€10",
    "Room|$10\nRoom|$10",
    "<a>|$10\nBus|$5",
  ])
    expect(visualTable(header + rows, "budget")?.budget).toBeFalsy();
});
test("compaction honors pinned, shortened and excluded excerpts", () => {
  const full = "Z".repeat(500);
  const draft = condense(
    [
      { role: "user", content: full },
      { role: "assistant", content: "skip" },
      { role: "assistant", content: "A".repeat(501) },
    ],
    ["pin", "skip", "short"],
    "next",
  );
  expect(draft).toContain(full);
  expect(draft).not.toContain("skip");
  expect(draft).toContain("[…]");
  expect(draft.endsWith("next")).toBe(true);
  expect(tokens("\u6d77\u6d0b")).toBe(2);
});
test("tree paths stay inside the visible family, including broken links", () => {
  const links = [
    { parent: "a", id: "b", batch: "p" },
    { parent: "b", id: "c", batch: "q" },
  ];
  expect(treeRows(["a", "b", "c", "d"], links, "b").map((r) => r.depth)).toEqual([0, 1, 2]);
  expect(treeRows(["c", "d"], links, "c")).toEqual([{ id: "c", depth: 0 }]);
  expect(
    treeRows(["a", "b", "c"], [...links, { parent: "c", id: "a", batch: "r" }], "c"),
  ).toHaveLength(3);
});
test("reader headings and streaming boundaries preserve fenced content", () => {
  const source = "## First\n\n~~~md\n## not a heading\n\ntext\n~~~\n\n## Second";
  expect(passages(source).map((p) => p.heading)).toEqual(["First", undefined, "Second"]);
  const stream = "hello ".repeat(120) + "\n\n" + source;
  expect(streamingChunks(stream)).toEqual(["hello ".repeat(120), source]);
  expect(streamingChunks("$$" + stream + "$$")).toHaveLength(1);
});
test("a preference cue stays distinct from an ordinary request", () => {
  expect(preference("Walk now. I prefer trails. Next.")).toBe("I prefer trails");
  expect(preference("Find a path.")).toBeUndefined();
});
test("history maps handle 1000 messages and preserve message order for parallel targets", () => {
  const batches = Array.from({ length: 500 }, (_, i) => ({
    id: "b" + i,
    user_message_id: "u" + i,
    targets: [{ id: "t" + i, generation: { assistant_message_id: "a" + i, id: "g" + i } }],
  })) as GenerationBatch[];
  batches[0].targets.push({
    id: "alternate",
    generation: { id: "alternate", assistant_message_id: "first" },
  } as GenerationBatch["targets"][number]);
  const messages = [
    { id: "first" },
    ...batches.flatMap((_, i) => [{ id: "u" + i }, { id: "a" + i }]),
  ] as Message[];
  const history = historyIndex(batches, messages, new Map());
  expect(history.userBatches.size).toBe(500);
  expect(history.comparisonFirstAssistantMessageID.get("b0")).toBe("first");
  expect(history.batchTargetByAssistantMessageID.get("a499")?.target.id).toBe("t499");
});
