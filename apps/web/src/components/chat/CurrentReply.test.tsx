// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as generations from "@/api/generations";
import { afterEach, test, expect, vi } from "vitest";
import type { AttachmentSnapshot, GenerationBatch } from "@cove/api-contract";
import { replyFilename, replyPurpose } from "@/hooks/chat/use-attachment-draft";
import { CurrentReply, asksForSelection, savedSelections } from "./CurrentReply";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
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

test("long punctuation runs are scanned without changing recall matching", () => {
  expect(asksForSelection("?".repeat(40000) + "x")).toBe(false);
  expect(asksForSelection("What did I choose" + "?!.\uff1f\u3002".repeat(10000))).toBe(true);
});

test("an ordinary context with the same filename is not a selection", () => {
  for (const extra of [{ description: "Notes" }, { guide: "Read" }, { fields: [{ name: "id", description: "ID" }] }]) {
    const document = { ...selection, app_context: { ...selection.app_context, ...extra } };
    expect(savedSelections([batch("1", "Plan"), { ...follow, attachments: [document] } as GenerationBatch]).size).toBe(0);
  }
});

test("a failed deferred selection can be retried beside the original answer", async () => {
  const snapshot = follow.attachments![0];
  const header = { ...snapshot, deferred: true, app_context: { name: "Planner" } } as AttachmentSnapshot;
  const saved = savedSelections([batch("1", "Plan"), { ...follow, attachments: [header] }]).get("1");
  const load = vi.spyOn(generations, "getAttachmentSnapshot").mockRejectedValueOnce(new Error("Unavailable"))
    .mockResolvedValueOnce(snapshot);
  render(<QueryClientProvider client={new QueryClient()}>
    <CurrentReply saved={saved}><p>Original answer</p></CurrentReply>
  </QueryClientProvider>);
  const original = screen.getByText("Original answer");
  expect((await screen.findByRole("alert")).textContent).toContain("Could not load");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("You chose A and B.")).toBeTruthy();
  expect(screen.getByText("Original answer")).toBe(original);
  expect(load).toHaveBeenCalledTimes(2);
});

test("only direct recall quotes a saved selection", () => {
  expect(asksForSelection("What is my final choice?")).toBe(true);
  expect(asksForSelection("\u6211\u6700\u540e\u9009\u4e86\u54ea\u4e24\u672c\u4e66\uff1f")).toBe(true);
  expect(asksForSelection("What did I choose for tomorrow?")).toBe(false);
  expect(asksForSelection("What did I pick? Can I change it?")).toBe(false);
});

test("recall is scoped to consecutive questions after the selected snapshot", () => {
  const selections = savedSelections([
    batch("1", "Plan"),
    follow,
    batch("3", "What did I pick?"),
    batch("4", "How do I change it?"),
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
    expect(screen.getByText(raw).closest("aside, [hidden]")).toBeNull();
    expect(screen.getByRole("complementary").textContent).toContain("Planner · App selection");
  },
);

test("publishing or removing a summary keeps the original answer mounted", () => {
  const answer = <input aria-label="Answer control" defaultValue="original" />;
  const { rerender } = render(<CurrentReply>{answer}</CurrentReply>);
  const control = screen.getByRole("textbox");
  control.focus();
  rerender(<CurrentReply live={{ messageId: "m", name: "Reader", text: "Chapter 1" }}>{answer}</CurrentReply>);
  expect(screen.getByText("Chapter 1")).toBeTruthy();
  expect(document.activeElement).toBe(control);
  rerender(<CurrentReply>{answer}</CurrentReply>);
  expect(screen.queryByText("Chapter 1")).toBeNull();
  expect(document.activeElement).toBe(control);
});
