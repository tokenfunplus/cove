// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { setupControlTests } from "@/test/control-helpers";
import { defaultWorkspaceSettings } from "./settings-model";
import { WorkspaceSettingsPanel } from "./WorkspaceSettingsPanel";

setupControlTests();
afterEach(cleanup);

test("equivalent numeric formats stay saved while invalid parameters and prompt edits count as changes", async () => {
  const user = userEvent.setup();
  const settings = { ...defaultWorkspaceSettings, temperature: 1, top_p: 0.5, max_tokens: 128 };
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<WorkspaceSettingsPanel settings={settings} onSave={onSave} />);
  const change = (name: string, value: string) =>
    fireEvent.change(screen.getByRole("spinbutton", { name }), { target: { value } });

  change("Temperature", "1.0");
  change("Top P", "0.50");
  change("Max tokens", "0128");
  await user.click(screen.getByRole("button", { name: "Save settings" }));
  await screen.findByText("Settings saved");
  expect(onSave).toHaveBeenCalledWith(settings);
  expect(screen.queryByText("Unsaved changes")).toBeNull();

  change("Temperature", "3");
  expect(screen.getByText("Unsaved changes")).toBeTruthy();
  change("Temperature", "");
  expect(screen.getByText("Unsaved changes")).toBeTruthy();
  change("Temperature", "1");
  expect(screen.queryByText("Unsaved changes")).toBeNull();
  await user.type(screen.getByRole("textbox", { name: "System Prompt" }), " ");
  expect(screen.getByText("Unsaved changes")).toBeTruthy();
});

test("an oversized paste stays editable and only corrected Unicode input is saved", async () => {
  const user = userEvent.setup();
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<WorkspaceSettingsPanel settings={defaultWorkspaceSettings} onSave={onSave} />);
  const input = screen.getByRole("textbox", { name: "System Prompt" });
  const submit = screen.getByRole("button", { name: "Save settings" });
  const limit = "\u{1f680}".repeat(8192);
  fireEvent.change(input, { target: { value: limit + "x" } });
  expect(input).toHaveProperty("value", limit + "x");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByRole("alert").textContent).toContain("8,192");
  expect(submit).toHaveProperty("disabled", true);
  fireEvent.submit(input.closest("form")!);
  expect(onSave).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: limit } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(input.hasAttribute("aria-invalid")).toBe(false);
  await user.click(submit);
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ system_prompt: limit }));
});

test("a pending save prevents duplicate writes and a failed save keeps the draft", async () => {
  const user = userEvent.setup();
  let reject!: () => void;
  const onSave = vi.fn(() => new Promise<void>((_, fail) => { reject = () => fail(new Error("Unavailable")); }));
  render(<WorkspaceSettingsPanel settings={defaultWorkspaceSettings} onSave={onSave} />);
  const input = screen.getByRole("textbox", { name: "System Prompt" });
  await user.type(input, "Keep me");
  await user.click(screen.getByRole("button", { name: "Save settings" }));
  expect(screen.getByRole("button", { name: "Saving..." })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Dark" })).toHaveProperty("disabled", true);
  fireEvent.submit(input.closest("form")!);
  expect(onSave).toHaveBeenCalledTimes(1);
  reject();
  await screen.findByText("Could not save settings");
  expect(input).toHaveProperty("value", "Keep me");
  expect(input).toHaveProperty("readOnly", false);
  expect(screen.getByRole("button", { name: "Save settings" })).toHaveProperty("disabled", false);
});

test("refresh keeps dirty defaults and adopts equivalent numeric fields from another window", async () => {
  const user = userEvent.setup();
  const initial = { ...defaultWorkspaceSettings, temperature: 1 };
  const current = { ...initial, temperature: 0.8, max_tokens: 64, revision: "b".repeat(64) };
  const onSave = vi.fn().mockResolvedValue(undefined);
  const { rerender } = render(<WorkspaceSettingsPanel settings={initial} onSave={onSave} />);
  const prompt = screen.getByRole("textbox", { name: "System Prompt" });
  const temperature = screen.getByRole("spinbutton", { name: "Temperature" });
  fireEvent.change(prompt, { target: { value: "Draft" } });
  fireEvent.change(temperature, { target: { value: "1.0" } });
  rerender(<WorkspaceSettingsPanel settings={current} onSave={onSave} />);
  expect(temperature).toHaveProperty("value", "0.8");
  expect(screen.getByRole("spinbutton", { name: "Max tokens" })).toHaveProperty("value", "64");
  expect(prompt).toHaveProperty("value", "Draft");
  await user.click(screen.getByRole("button", { name: "Save settings" }));
  expect(onSave).toHaveBeenCalledWith({ ...current, system_prompt: "Draft" });
});

test.each(["Keep my edits", "Use saved values"])(
  "concurrent edits to the same default require an explicit choice (%s)",
  async choice => {
    const user = userEvent.setup();
    const current = { ...defaultWorkspaceSettings, system_prompt: "Remote", revision: "b".repeat(64) };
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<WorkspaceSettingsPanel settings={defaultWorkspaceSettings} onSave={onSave} />);
    const prompt = screen.getByRole("textbox", { name: "System Prompt" });
    fireEvent.change(prompt, { target: { value: "Draft" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Temperature" }), { target: { value: "0.7" } });
    rerender(<WorkspaceSettingsPanel settings={current} onSave={onSave} />);
    expect(screen.getByRole("alert").textContent).toContain("System Prompt");
    expect(screen.getByRole("alert").textContent).not.toContain("Temperature");
    expect(prompt).toHaveProperty("value", "Draft");
    const save = screen.getByRole("button", { name: "Save settings" });
    expect(save).toHaveProperty("disabled", true);
    fireEvent.submit(prompt.closest("form")!);
    expect(onSave).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: choice }));
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(save);
    expect(onSave).toHaveBeenCalledWith({
      ...current, system_prompt: choice === "Keep my edits" ? "Draft" : "Remote", temperature: 0.7,
    });
  },
);

test("an unsuccessful appearance change restores the latest theme and preserves the draft", async () => {
  const user = userEvent.setup();
  let reject!: () => void;
  const onSave = vi.fn(() => new Promise<void>((_, fail) => { reject = () => fail(new Error("Conflict")); }));
  const { rerender } = render(<WorkspaceSettingsPanel settings={defaultWorkspaceSettings} onSave={onSave} />);
  const prompt = screen.getByRole("textbox", { name: "System Prompt" });
  fireEvent.change(prompt, { target: { value: "Draft" } });
  await user.click(screen.getByRole("button", { name: "Dark" }));
  rerender(<WorkspaceSettingsPanel settings={{ ...defaultWorkspaceSettings, theme: "light" }} onSave={onSave} />);
  reject();
  await screen.findByText("Could not save settings");
  expect(screen.getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("true");
  expect(prompt).toHaveProperty("value", "Draft");
});
