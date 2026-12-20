// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import {
  createComposerDraft,
  useDraftPresence,
  useDraftProtection,
  useDraftText,
} from "./use-composer-draft";

afterEach(cleanup);

test("history sees only changes to draft presence while the composer receives every edit", () => {
  const draft = createComposerDraft();
  const input = renderHook(() => useDraftText(draft));
  const seen: string[] = [];
  renderHook(() => { seen.push(useDraftPresence(draft)); });
  for (const text of [" ", "  ", "type", "typing", "pasted\ntext", ""]) {
    act(() => draft.set(text));
    expect(input.result.current).toBe(text);
  }
  expect(seen).toEqual(["empty", "blank", "text", "empty"]);
});

test("a hidden input can receive appends and rebind without listening to the old draft", () => {
  const main = createComposerDraft("Original");
  const side = createComposerDraft("Side question");
  const input = renderHook(useDraftText, { initialProps: main });
  input.rerender(side);
  act(() => {
    main.set(text => text + "\nOne");
    main.set(text => text + "\nTwo");
  });
  expect(input.result.current).toBe("Side question");
  input.rerender(main);
  expect(input.result.current).toBe("Original\nOne\nTwo");
});

test("unload protection follows independent drafts and is removed on cleanup", () => {
  const main = createComposerDraft();
  const side = createComposerDraft();
  const guard = renderHook(() => {
    useDraftProtection(main, false);
    useDraftProtection(side, false);
  });
  const protectedNow = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  main.set("   ");
  expect(protectedNow()).toBe(false);
  main.set("Question");
  expect(protectedNow()).toBe(true);
  side.set("Side question");
  main.set("");
  expect(protectedNow()).toBe(true);
  side.set("");
  expect(protectedNow()).toBe(false);
  main.set("Closing this workspace");
  guard.unmount();
  expect(protectedNow()).toBe(false);
});
