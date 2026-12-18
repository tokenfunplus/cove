// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import type { VisualResult, Formula, TableNode } from "@cove/api-contract";
import { setupControlTests } from "@/test/control-helpers";
import sample from "../../../../../packages/api-contract/fixtures/visual-studio.json";
import { evaluator, formulaText } from "@/lib/chat/visual-expressions";
import { prepareVisual, tableFromNode } from "@/lib/chat/visual-runtime";
import { transition, emptyFrame } from "./use-visual-state";
import { restoreFrame } from "./visual-restore";
import { focusMessages } from "./VisualFocus";
import type { ConversationView } from "@cove/api-contract";
import { createPreview } from "./VisualStream";
import { VisualBoard } from "./VisualReply";

setupControlTests();
afterEach(cleanup);
const root = sample as unknown as VisualResult["visual"];
const prepared = prepareVisual(root)!;
const source = { messageId: "answer", conversationId: "chat", body: "Estimate" };
test("compiled dependencies include references from both branches and shared inputs", () => {
  const total = prepared.nodes.get("total") as Formula;
  expect(new Set(prepared.graph.get("total"))).toEqual(
    new Set(["total", "base", "discount", "hours", "rate", "tier"]),
  );
  const compute = evaluator(prepared.nodes, {
    hours: { value: 6 },
    tier: { text: "Member · 20% off" },
  });
  expect(formulaText(total, compute(total))).toBe("$230.40");
  expect(evaluator(prepared.nodes, {})(total)).toBe(240);
  expect(prepareVisual({ ...total, expr: ["if", 1, 2, "total"] })).toBeUndefined();
});
test("unselected branches are lazy and numeric errors do not become results", () => {
  const check = (expr: Formula["expr"]) => {
    const f: Formula = { id: "f", type: "Formula", label: "Result", expr };
    return evaluator(new Map([["f", f]]), {})(f);
  };
  expect(check(["if", 0, ["div", 1, 0], 5])).toBe(5);
  expect(check(["div", 1, 0])).toBeNaN();
  expect(check(["pow", 9, 500])).toBeNaN();
});
test("history coalesces slider events and branches after undo", () => {
  const initial = { past: [], now: emptyFrame, future: [] };
  const step = (value: number, at: number) => ({
    kind: "fields" as const,
    value: { hours: { value } },
    at,
    group: "hours",
  });
  const a = transition(transition(initial, step(6, 1)), step(7, 50));
  expect(a.past).toHaveLength(1);
  const b = transition(a, step(8, 800));
  const c = transition(b, { kind: "undo" });
  expect(c.now.fields.hours.value).toBe(7);
  expect(transition(c, { kind: "redo" }).now).toBe(b.now);
  expect(transition(c, step(9, 900)).future).toHaveLength(0);
});
test("restore checks the original component and every pinned scenario", () => {
  const valid = { ...emptyFrame, fields: { hours: { value: 10 } } };
  expect(restoreFrame(valid, prepared)).toEqual(valid);
  for (const fields of [
    { hours: { value: 13 } },
    { hours: { slots: { revealed: true } } },
    { tier: { text: "unknown" } },
    { deleted: { value: 1 } },
  ]) {
    expect(restoreFrame({ ...valid, fields }, prepared)).toBeUndefined();
    expect(
      restoreFrame({ ...valid, scenarios: [{ title: "A", fields }] }, prepared),
    ).toBeUndefined();
  }
});
test("incremental previews consume complete strings and numbers across boundaries", () => {
  const scan = createPreview();
  const raw = JSON.stringify({
    cove_ui: 2,
    type: "BudgetPlanner",
    title: 'A "quote"',
    items: [{ label: "Food", amount: 18.25 }],
  });
  for (let i = 0; i < raw.length; i++) scan(raw.slice(0, i));
  expect(scan(raw)).toEqual({
    title: 'A "quote"',
    parts: ["Budget"],
    bars: [{ label: "Food", amount: 18.25 }],
  });
  expect(scan('{"cove_ui":2,"type":"Tabs"')).toEqual({ title: "", parts: ["Tabs"], bars: [] });
  expect(scan('{"cove_ui":1,"type":"Tabs"}')).toBeUndefined();
});
test("all chart variants preserve data and reject incomplete series", () => {
  const chart: TableNode = {
    id: "data",
    type: "Chart",
    headers: ["Site", "A", "B"],
    rows: [
      ["A", "1", "4"],
      ["B", "2", "2"],
      ["C", "3", "3"],
    ],
  };
  for (const kind of ["line", "radar", "scatter", "heatmap", "sankey"] as const) {
    expect(tableFromNode({ ...chart, kind })?.rows).toBe(chart.rows);
    expect(
      tableFromNode({
        ...chart,
        kind,
        rows: [
          ["A", "1", "4"],
          ["B", "2", "unknown"],
        ],
      }),
    ).toBeUndefined();
  }
  expect(
    tableFromNode({
      ...chart,
      kind: "sankey",
      rows: [
        ["A", "B", "0"],
        ["A", "C", "1"],
      ],
    }),
  ).toBeUndefined();
});
test("applying a pinned scenario restores previous values and is reversible", () => {
  render(<VisualBoard source={source} root={root} prepared={prepared} />);
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  click("Compare scenarios");
  click("Pin scenario");
  fireEvent.keyDown(screen.getByRole("slider", { name: "Studio hours" }), { key: "ArrowRight" });
  expect(screen.getByLabelText("Your total").textContent).toBe("$288.00");
  click("Apply Plan A");
  expect(screen.getByLabelText("Your total").textContent).toBe("$240.00");
  click("Undo changes");
  expect(screen.getByLabelText("Your total").textContent).toBe("$288.00");
});

test("immersive history keeps only matched, eligible turns and displayed question text", () => {
  const view = {
    id: "chat",
    messages: [
      { id: "u", role: "user", body: "Expanded source", conversation_id: "chat" },
      {
        id: "a",
        role: "assistant",
        body: "<think>Internal</think>Answer",
        conversation_id: "chat",
      },
      { id: "orphan", role: "user", body: "Unpaired", conversation_id: "chat" },
    ],
    generation_batches: [
      {
        conversation_id: "chat",
        user_message_id: "u",
        submitted_prompt: "Question",
        selected_generation_id: "g",
        selected_answer: { assistant_message_id: "a", generation_id: "g" },
        targets: [
          {
            generation: {
              id: "g",
              state: "completed",
              assistant_message_id: "a",
              configuration_snapshot: {},
            },
          },
        ],
      },
    ],
  } as unknown as ConversationView;
  expect(focusMessages(view, "chat").map((m) => m.body)).toEqual(["Question", "Answer"]);
  expect(focusMessages(view, "other")).toEqual([]);
  const original = view.generation_batches![0];
  for (const patch of [
    { context_skipped: true },
    { selected_generation_id: "other" },
    { attachments: [{ app_context: {} }] },
  ]) {
    expect(
      focusMessages(
        { ...view, generation_batches: [{ ...original, ...patch }] } as ConversationView,
        "chat",
      ),
    ).toEqual([]);
  }
  const generation = original.targets[0].generation;
  for (const patch of [
    { state: "failed" },
    { verification: { status: "pending" } },
    { configuration_snapshot: { mini_app: {} } },
  ]) {
    expect(
      focusMessages(
        {
          ...view,
          generation_batches: [
            { ...original, targets: [{ generation: { ...generation, ...patch } }] },
          ],
        } as ConversationView,
        "chat",
      ),
    ).toEqual([]);
  }
});
