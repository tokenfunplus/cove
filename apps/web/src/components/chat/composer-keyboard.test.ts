import { composerShortcut, shouldSubmitComposerKey } from "@/components/chat/composer-keyboard";
import { expect, test } from "vitest";

test("composer submits on Enter but preserves newlines and IME composition", () => {
  expect(
    shouldSubmitComposerKey({
      key: "Enter",
      shiftKey: false,
      isComposing: false,
    }),
  ).toBe(true);
  expect(
    shouldSubmitComposerKey({
      key: "Enter",
      shiftKey: true,
      isComposing: false,
    }),
  ).toBe(false);
  expect(
    shouldSubmitComposerKey({
      key: "Enter",
      shiftKey: false,
      isComposing: true,
    }),
  ).toBe(false);
});

test("model and file shortcuts work with Command or Control without capturing AltGr", () => {
  const event = { code: "Slash", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, repeat: false };
  expect(composerShortcut(event)).toBe("models");
  expect(composerShortcut({ ...event, metaKey: true, ctrlKey: false, shiftKey: true, code: "KeyU" })).toBe("files");
  expect(composerShortcut({ ...event, altKey: true })).toBeUndefined();
  expect(composerShortcut({ ...event, repeat: true })).toBeUndefined();
});
