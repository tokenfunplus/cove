// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { replaceBrowserSession, request } from "@/api/client";
import { setupControlTests } from "@/test/control-helpers";
import { SharingReview } from "./SharingReview";

setupControlTests();
afterEach(() => {
  cleanup();
  replaceBrowserSession("");
});

function challenge(message = "Send to Test Provider?") {
  const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({
    error: { code: "review_required", message },
  }, { status: 409, headers: { "X-Cove-Review": "test-review" } })));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

test("sharing only retries the reviewed request once", async () => {
  const message = "Send to Test Provider?\n\nApprove new project destinations for 15 minutes.";
  const fetch = challenge(message);
  const user = userEvent.setup();
  render(<SharingReview />);
  const result = request("/api/test").catch(error => error.envelope.error.code);
  expect((await screen.findByRole("dialog")).textContent).toContain(message);
  expect(document.activeElement?.textContent).toBe("Cancel");
  expect(fetch).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Approve and send" }));
  expect(await result).toBe("review_required");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][1].headers.get("X-Cove-Review")).toBe("test-review");
});

test.each(["escape", "abort", "unmount", "new session", "missing reviewer"])(
  "sharing stops on %s", async reason => {
    const fetch = challenge();
    const user = userEvent.setup();
    const controller = new AbortController();
    const view = render(reason === "missing reviewer" ? null : <SharingReview />);
    const result = request("/api/test", { signal: controller.signal }).catch(error => error.envelope.error.code);
    if (reason !== "missing reviewer") await screen.findByText("Send to Test Provider?");
    if (reason === "escape") await user.keyboard("{Escape}");
    if (reason === "abort") act(() => controller.abort());
    if (reason === "unmount") view.unmount();
    if (reason === "new session") {
      replaceBrowserSession("replacement");
      await user.click(screen.getByRole("button", { name: "Approve and send" }));
    }
    expect(await result).toBe("review_cancelled");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  },
);
