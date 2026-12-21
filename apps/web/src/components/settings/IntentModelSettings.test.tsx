// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { setupControlTests } from "@/test/control-helpers";
import { replaceBrowserSession } from "@/api/client";
import { localSuggestions } from "@/api/local-suggestions";
import { useInlineSuggestions } from "@/components/chat/InlineSuggestions";
import { IntentModelSettings } from "./IntentModelSettings";

setupControlTests();
afterEach(() => { cleanup(); replaceBrowserSession(""); vi.restoreAllMocks(); });

function Draft() {
  const { data } = useInlineSuggestions({ draft: "Transcribe this audio", conversationId: "test" }, false);
  return <output aria-label="Suggestion">{data?.matches[0]?.name}</output>;
}

test("drafts stay quiet until a verified install and become quiet again after removal", async () => {
  replaceBrowserSession("fixture");
  const user = userEvent.setup();
  const api = vi.spyOn(localSuggestions, "intentModel")
    .mockResolvedValueOnce({ revision: 0, installed: false })
    .mockRejectedValueOnce(new Error("private URL"))
    .mockResolvedValueOnce({ revision: 1, installed: true })
    .mockResolvedValueOnce({ revision: 2, installed: true })
    .mockRejectedValueOnce(new Error("private URL"))
    .mockResolvedValueOnce({ revision: 0, installed: false });
  const inline = vi.spyOn(localSuggestions, "inline").mockResolvedValue({
    matches: [{ id: "transcribe", kind: "skill", name: "Transcribe audio" }],
    proposals: [], memory_count: 0,
  });
  render(<><IntentModelSettings /><Draft /></>);
  expect(await screen.findByText("Not installed")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Cove Intent" }));
  expect(api.mock.calls).toEqual([["status"]]);
  await user.click(screen.getByText("Install Cove Intent"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Installation failed/);
  expect(inline).not.toHaveBeenCalled();
  expect(screen.queryByText(/private URL/)).toBeNull();
  await user.click(screen.getByText("Install Cove Intent"));
  expect(await screen.findByText("Installed · Revision 1")).toBeTruthy();
  expect(await screen.findByText("Transcribe audio")).toBeTruthy();
  await user.click(screen.getByText("Check and update"));
  expect(await screen.findByText("Installed · Revision 2")).toBeTruthy();
  await user.click(screen.getByText("Check and update"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/still in use/);
  expect(screen.queryByText(/private URL/)).toBeNull();
  expect(await screen.findByText("Transcribe audio")).toBeTruthy();
  const signal = inline.mock.calls.at(-1)?.[5];
  await user.click(screen.getByText("Uninstall"));
  expect(await screen.findByText("Not installed")).toBeTruthy();
  expect(screen.queryByText("Transcribe audio")).toBeNull();
  expect(signal?.aborted).toBe(true);
  expect(api.mock.calls).toEqual([["status"], ["install"], ["install"], ["update"], ["update"], ["remove"]]);
});
