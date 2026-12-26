// @vitest-environment jsdom
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, test, expect } from "vitest";
import type { GenerationBatch } from "@cove/api-contract";
import { replyFilename, replyPurpose } from "@/hooks/chat/use-attachment-draft";
import { CurrentReply, asksForSelection, savedSelections } from "./CurrentReply";

afterEach(cleanup);
const batch = (id: string, question: string) =>
  ({
    id,
    submitted_prompt: question,
    conversation_id: "one",
    targets: [{}],
  }) as GenerationBatch;
const selection = {
  id: "doc",
  name: replyFilename,
  app_context: {
    name: "Planner",
    description: replyPurpose,
    result: { items: [{ label: "A and B", content: "You chose A and B." }] },
  },
};
const follow = { ...batch("2", "What did I choose?"), attachments: [selection] } as GenerationBatch;

test("a gap in loaded history cannot attach or carry a selection across missing turns", () => {
  const batches = [batch("1", "Plan"), follow, batch("3", "What did I pick?")]
    .map(b => ({ ...b, user_message_id: b.id }));
  const saved = savedSelections(batches, new Map([["1", 39], ["2", 80], ["3", 120]]));
  expect([...saved.keys()]).toEqual(["2"]);
  expect(savedSelections(batches, new Map([["1", 79], ["2", 80], ["3", 81]])).size).toBe(3);
});

test("only direct recall quotes a saved selection", () => {
  for (const question of [
    "\u6211\u6700\u540e\u9009\u4e86\u54ea\u4e24\u9053\u83dc\uff1f",
    "\u6211\u4eca\u665a\u6700\u7ec8\u51b3\u5b9a\u5403\u4ec0\u4e48\uff1f",
    "\u73b0\u5728\u83dc\u5355\u4e0a\u662f\u54ea\u4e24\u9053\u83dc\uff1f",
    "What's on the menu?",
  ])
    expect(asksForSelection(question)).toBe(true);
  for (const question of [
    "\u6211\u53ef\u4ee5\u6362\u4ec0\u4e48\u83dc\uff1f",
    "\u6211\u6700\u540e\u9009\u4e86\u4ec0\u4e48\uff1f\u80fd\u6362\u6389\u7b2c\u4e8c\u9053\u83dc\u5417\uff1f",
    "What did I choose for breakfast?",
    "How do I cook it?",
  ])
    expect(asksForSelection(question)).toBe(false);
});

test("recall is scoped to consecutive questions after the selected snapshot", () => {
  const selections = savedSelections([
    batch("1", "Plan"),
    follow,
    batch("3", "What did I pick?"),
    batch("4", "How do I cook it?"),
    batch("5", "What did I pick?"),
  ]);
  expect(selections.get("1")?.documentId).toBe("doc");
  expect(selections.get("3")?.recall).toBe(true);
  expect(selections.has("4")).toBe(false);
  expect(selections.has("5")).toBe(false);
  expect(
    savedSelections([follow, { ...batch("3", "What did I pick?"), conversation_id: "two" }]).has("3"),
  ).toBe(false);
});

test.each(["A and C", '{"exact_names":"A and B"}'])(
  "quote the record for an incorrect or raw response · %s",
  (raw) => {
    const saved = savedSelections([batch("1", "Plan"), follow]).get("2");
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CurrentReply saved={saved} answer={raw}>
          <span>{raw}</span>
        </CurrentReply>
      </QueryClientProvider>,
    );
    expect(screen.getByText("A and B")).toBeTruthy();
    expect(screen.getByText(/Planner/)).toBeTruthy();
    expect(screen.getByText(raw).closest("[data-slot=disclosure-content]")?.hasAttribute("hidden")).toBe(true);
  },
);
