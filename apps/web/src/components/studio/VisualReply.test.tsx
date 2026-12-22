// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { type VisualResult } from "@cove/api-contract";
import { setupControlTests, chooseOption } from "@/test/control-helpers";
import { prepareVisual, visualText } from "@/lib/chat/visual-runtime";
import sample from "../../../../../packages/api-contract/fixtures/visual-reply.json";
import { VisualBoard } from "./VisualReply";
import { VisualStream, visualPreview } from "./VisualStream";
import { AnswerToolsContext } from "../chat/AnswerActions";
import { StudioContext } from "./StudioContext";

setupControlTests();
afterEach(cleanup);
const source = { messageId: "answer", conversationId: "chat", body: "Plan" };
function show(root: VisualResult["visual"]) {
  const appendDraft = vi.fn();
  const append = vi.fn(() => true);
  const prepared = prepareVisual(root)!;
  render(
    <AnswerToolsContext.Provider value={{ busy: false, ask: vi.fn(), edit: vi.fn(), append }}>
      <StudioContext.Provider value={{ project: "", open: vi.fn(), appendDraft }}>
        <VisualBoard root={root} prepared={prepared} source={source} />
      </StudioContext.Provider>
    </AnswerToolsContext.Provider>,
  );
  return { appendDraft, append };
}
function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}
test("budget, chart, metrics, reset and drafts use the same committed edits", () => {
  const { appendDraft, append } = show(sample as unknown as VisualResult["visual"]);
  click("Set Spending limit to 450");
  expect(screen.getByLabelText("Remaining").textContent).toBe("\u2212$124.5");
  const breakdown = screen.getByRole("region", { name: "Spending breakdown" });
  const before = breakdown.textContent;
  click("Fit to limit");
  expect(breakdown.textContent).not.toBe(before);
  expect(screen.getByLabelText("Remaining").textContent).toBe("$0");
  expect(screen.getByLabelText("Planned").textContent).toBe("$450");
  expect(appendDraft).not.toHaveBeenCalled();
  expect(append).not.toHaveBeenCalled();
  click("Draft follow-up");
  expect(appendDraft).toHaveBeenCalledWith(expect.stringContaining("Total $450"));
  click("Add to canvas");
  expect(append).toHaveBeenCalledWith(source, expect.stringContaining("Total $450"));
  click("Text view");
  expect(screen.getByText(/Stay .* USD 285/)).toBeTruthy();
  click("Show interactive view");
  expect(screen.getByLabelText("Planned").textContent).toBe("$450");
  click("Reset all");
  expect(screen.getByLabelText("Planned").textContent).toBe("$574.5");
  expect(breakdown.isConnected).toBe(false);
  expect(screen.getByRole("region", { name: "Spending breakdown" }).textContent).toBe(before);
});

test("a form updates named outputs and exports only on request", async () => {
  const user = userEvent.setup();
  const { appendDraft } = show({
    type: "Stack",
    id: "root",
    cove_ui: 2,
    children: [
      {
        type: "Form",
        id: "trip",
        title: "Trip",
        children: [
          { type: "TextInput", id: "place", label: "Destination" },
          {
            type: "Select",
            id: "season",
            label: "Season",
            options: ["Spring", "Summer"],
            value: "Spring",
          },
        ],
      },
      { type: "Metric", id: "summary", label: "When", source: "season", field: "value" },
      { type: "Action", id: "follow", action: "followUp", target: "trip" },
      { type: "Action", id: "reset", action: "reset", target: "trip" },
    ],
  });
  await user.type(screen.getByLabelText("Destination"), "Marseille");
  await chooseOption(user, screen.getByRole("combobox", { name: "Season" }), "Summer");
  expect(screen.getByLabelText("When").textContent).toBe("Summer");
  expect(appendDraft).not.toHaveBeenCalled();
  click("Draft follow-up");
  expect(appendDraft).toHaveBeenCalledWith(expect.stringMatching(/Marseille[\s\S]+Summer/));
  click("Reset Trip");
  expect(screen.getByLabelText("When").textContent).toBe("Spring");
  expect((screen.getByLabelText("Destination") as HTMLInputElement).value).toBe("");
});
test("a partial stream previews complete fields without enabling controls", () => {
  const partial =
    '{"cove_ui":2,"title":"Weekend","children":[{"type":"BudgetPlanner","items":[{"label":"Stay","amount":55.25},{"label":"Food","amount":4';
  expect(visualPreview(partial)?.bars).toEqual([{ label: "Stay", amount: 55.25 }]);
  expect(visualPreview('{"cove_ui":1,"title":"Skip"}')).toBeUndefined();
  expect(visualPreview(partial + " ".repeat(32768))).toBeUndefined();
  render(<VisualStream json={partial} />);
  expect(screen.getByText("Stay")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
test("semantic table failures preserve a readable text view", () => {
  for (const type of ["Chart", "DecisionMatrix", "RecipeScaler"] as const) {
    const node = {
      type,
      id: "test",
      headers: ["Name", "Amount", "Rating"],
      rows: [
        ["A", "none", "unknown"],
        ["B", "some", "fine"],
      ],
    };
    expect(prepareVisual(node)).toBeUndefined();
    expect(visualText(node)).toContain("unknown");
  }
});
