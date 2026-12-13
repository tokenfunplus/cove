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
