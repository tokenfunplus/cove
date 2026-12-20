// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { reduceChatMotion } from "./motion";

afterEach(() => {
  delete document.documentElement.dataset.chatMotion;
  vi.unstubAllGlobals();
});

test("chat actions honor both motion preferences, including changes after mount", () => {
  let reduce = false;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query === "(prefers-reduced-motion: reduce)" }));
  expect(reduceChatMotion()).toBe(false);
  document.documentElement.dataset.chatMotion = "off";
  expect(reduceChatMotion()).toBe(true);
  document.documentElement.dataset.chatMotion = "on";
  reduce = true;
  expect(reduceChatMotion()).toBe(true);
});
