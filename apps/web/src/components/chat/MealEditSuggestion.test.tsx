// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { generateForApp } from "@/components/browserapps/browser-app-model";
import type { MealEditor } from "@/components/browserapps/AppWorkspaceContext";
import { MealEditSuggestion } from "./MealEditSuggestion";

vi.mock("@/components/browserapps/browser-app-model", () => ({ generateForApp: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function mount() {
  const submit = vi.fn().mockReturnValue(true);
  const onApplied = vi.fn();
  const editor = { name: "Sizzle", submit } as unknown as MealEditor;
  const view = render(<MealEditSuggestion editor={editor} summary="Cucumber and rice, 3 servings"
    request="Just two people for dinner" localOnly onApplied={onApplied} />);
  fireEvent.click(screen.getByText("Draft menu change with AI"));
  return { submit, onApplied, ...view };
}

test("a serving suggestion never sends the menu or edits without review", async () => {
  vi.mocked(generateForApp).mockResolvedValue("2");
  const { submit, onApplied } = mount();
  const apply = await screen.findByText("Apply in Sizzle");
  const call = vi.mocked(generateForApp).mock.calls[0]![0];
  expect(call.method).toBe("ai.generateLocal");
  expect(call.params.prompt).not.toContain("Cucumber");
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(apply);
  expect(submit).toHaveBeenCalledExactlyOnceWith("serve 2");
  expect(onApplied).toHaveBeenCalledOnce();
});

test("an invalid count leaves the draft alone", async () => {
  vi.mocked(generateForApp).mockResolvedValue("20");
  const { submit, onApplied } = mount();
  await screen.findByText(/No clear edit/);
  expect(submit).not.toHaveBeenCalled();
  expect(onApplied).not.toHaveBeenCalled();
});

test("a replaced draft invalidates the model job", async () => {
  let finish!: (value: string) => void;
  const job = new Promise<string>(resolve => { finish = resolve; });
  vi.mocked(generateForApp).mockReturnValue(job);
  const { submit, unmount } = mount();
  const call = vi.mocked(generateForApp).mock.calls[0]![0];
  unmount();
  expect(call.signal.aborted).toBe(true);
  expect(call.isCurrent()).toBe(false);
  finish("2");
  await job;
  expect(submit).not.toHaveBeenCalled();
});
