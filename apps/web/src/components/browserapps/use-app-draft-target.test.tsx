// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { useAppDraftTarget } from "./use-app-draft-target";

test("panel handoff appends to the latest opening draft and fences navigation, busy and teardown", () => {
  const change = vi.fn();
  const initial = { id: "first", draft: "Original", busy: false, change };
  const hook = renderHook(useAppDraftTarget, { initialProps: initial });
  const attach = hook.result.current();
  hook.rerender({ ...initial, draft: "More recent" });
  act(() => {
    attach("One");
    attach("Two");
  });
  expect(change).toHaveBeenLastCalledWith("More recent\n\nOne\n\nTwo");
  hook.rerender({ ...initial, busy: true });
  expect(() => attach("During send")).toThrow("busy");
  hook.rerender({ ...initial, id: "second" });
  expect(() => attach("Late result")).toThrow("destination changed");
  const next = hook.result.current();
  hook.unmount();
  expect(() => next("After close")).toThrow("destination changed");
  expect(change).toHaveBeenCalledTimes(2);
});
