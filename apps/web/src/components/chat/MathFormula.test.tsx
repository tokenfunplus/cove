// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { MathFormula } from "./MathFormula";

const loading = vi.hoisted(() => {
  let finish!: () => void;
  const ready = new Promise<void>(resolve => { finish = resolve; });
  return { ready, finish, requested: vi.fn() };
});
vi.mock("./typeset-math", async importOriginal => {
  loading.requested();
  await loading.ready;
  return importOriginal();
});
afterEach(cleanup);

test("incomplete math stays local text and a late renderer uses the latest expression", async () => {
  const { container, rerender } = render(
    <MathFormula source="$$x" expression="x" display complete={false} />,
  );
  expect(loading.requested).not.toHaveBeenCalled();
  rerender(<MathFormula source="$$x$$" expression="x" display complete />);
  expect(container.querySelector("[data-math-source]")?.textContent).toBe("$$x$$");
  rerender(<MathFormula source="$$y$$" expression="y" display complete />);
  await act(async () => {
    loading.finish();
    await vi.dynamicImportSettled();
  });
  expect(loading.requested).toHaveBeenCalledTimes(1);
  expect(container.querySelector("math annotation")?.textContent).toBe("y");
});
