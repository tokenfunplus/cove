// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { setupControlTests } from "@/test/control-helpers";
import {
  defaultChatAppearance,
  initializeChatAppearance,
  setChatAppearance,
  useChatAppearance,
} from "@/theme/chat-appearance";
import { WorkspaceSettingsPanel } from "./WorkspaceSettingsPanel";
import { defaultWorkspaceSettings } from "./settings-model";

const key = "cove.appearance.chat";
let dispose: () => void;

setupControlTests();
afterEach(() => {
  cleanup();
  dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setChatAppearance(defaultChatAppearance);
  localStorage.removeItem(key);
});

test("changing appearance updates chat immediately without saving workspace settings", async () => {
  dispose = initializeChatAppearance();
  const user = userEvent.setup();
  const onSave = vi.fn();
  const { result } = renderHook(useChatAppearance);
  render(<WorkspaceSettingsPanel settings={defaultWorkspaceSettings} onSave={onSave} />);
  const toggle = screen.getByRole("button", { name: "Chat appearance" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  await user.click(toggle);
  for (const name of ["Serif", "Small", "Wide", "Mint", "Dots"]) {
    await user.click(screen.getByRole("radio", { name }));
  }
  for (const name of ["Visual replies", "Follow-up suggestions", "Chat motion"]) {
    const checkbox = screen.getByRole("checkbox", { name });
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    await user.click(checkbox);
  }
  expect(result.current).toEqual({
    font: "serif", size: "small", width: "wide", bubble: "mint", background: "dots",
    motion: false, visualReplies: false, followUpSuggestions: false,
  });
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(result.current);
  expect(document.documentElement.dataset).toMatchObject({
    chatFont: "serif", chatSize: "small", chatWidth: "wide", chatBubble: "mint", chatBackground: "dots",
  });
  await user.click(screen.getByRole("button", { name: "Reset chat appearance" }));
  expect(result.current).toEqual(defaultChatAppearance);
  expect(document.documentElement.dataset.chatSize).toBe("medium");
  expect(screen.queryByText("Unsaved changes")).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
});

test("only recognized settings are restored at startup and after another tab changes them", () => {
  localStorage.setItem(key, JSON.stringify({ font: "invalid", size: "invalid", bubble: "neutral", visualReplies: "false" }));
  dispose = initializeChatAppearance();
  const { result } = renderHook(useChatAppearance);
  expect(result.current).toEqual({ ...defaultChatAppearance, bubble: "neutral" });
  function sync(value: string) {
    localStorage.setItem(key, value);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key })); });
  }
  sync(JSON.stringify({ visualReplies: false, size: "large", width: "narrow" }));
  expect(result.current).toEqual({ ...defaultChatAppearance, visualReplies: false, size: "large", width: "narrow" });
  sync("broken");
  expect(result.current).toEqual(defaultChatAppearance);
});

test("a window with browser storage disabled can still customize the chat", () => {
  const deny = () => { throw new Error("Access denied"); };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(deny);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(deny);
  dispose = initializeChatAppearance();
  const { result } = renderHook(useChatAppearance);
  act(() => setChatAppearance({ font: "mono", followUpSuggestions: false }));
  act(() => setChatAppearance({ width: "wide" }));
  expect(result.current).toEqual({ ...defaultChatAppearance, font: "mono", width: "wide", followUpSuggestions: false });
  expect(document.documentElement.dataset.chatFont).toBe("mono");
});

test("updates only the edited setting before another window's storage event arrives", () => {
  dispose = initializeChatAppearance();
  const { result } = renderHook(useChatAppearance);
  localStorage.setItem(key, JSON.stringify({ visualReplies: false }));
  act(() => setChatAppearance({ font: "serif" }));
  expect(result.current).toMatchObject({ visualReplies: false, font: "serif" });
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(result.current);
});

test("a queued preview merges rapid changes with the latest settings under the lock", () => {
  dispose = initializeChatAppearance();
  const { result } = renderHook(useChatAppearance);
  let release!: () => void;
  const request = vi.fn(async (_key: string, write: () => void) => { release = write; });
  vi.stubGlobal("navigator", { locks: { request } });
  act(() => {
    setChatAppearance({ font: "serif" });
    setChatAppearance({ bubble: "mint" });
  });
  expect(request).toHaveBeenCalledOnce();
  expect(result.current).toMatchObject({ font: "serif", bubble: "mint" });
  localStorage.setItem(key, JSON.stringify({ visualReplies: false }));
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key })); });
  expect(result.current).toMatchObject({ font: "serif", bubble: "mint", visualReplies: false });
  act(() => release());
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(result.current);
});
