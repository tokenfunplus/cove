// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { setupControlTests } from "@/test/control-helpers";
import { localSuggestions } from "@/api/local-suggestions";
import { IntentModelSettings } from "./IntentModelSettings";

setupControlTests();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("checking for a model is explicit and reversible", async () => {
  const user = userEvent.setup();
  const api = vi.spyOn(localSuggestions, "intentModel")
    .mockResolvedValueOnce({ revision: 1, bundled: true })
    .mockResolvedValueOnce({ revision: 2, bundled: false })
    .mockRejectedValueOnce(new Error("private URL"))
    .mockResolvedValueOnce({ revision: 1, bundled: true });
  render(<IntentModelSettings />);
  expect(api).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Cove Intent" }));
  expect(await screen.findByText("Built in · Revision 1")).toBeTruthy();
  expect(api.mock.calls).toEqual([["status"]]);
  await user.click(screen.getByText("Check and update"));
  expect(await screen.findByText("Downloaded · Revision 2")).toBeTruthy();
  await user.click(screen.getByText("Check and update"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/still in use/);
  expect(screen.queryByText(/private URL/)).toBeNull();
  expect(screen.getByText("Downloaded · Revision 2")).toBeTruthy();
  await user.click(screen.getByText("Use built-in model"));
  expect(await screen.findByText("Built in · Revision 1")).toBeTruthy();
  expect(screen.queryByText("Use built-in model")).toBeNull();
  expect(api.mock.calls).toEqual([["status"], ["update"], ["update"], ["restore"]]);
});
