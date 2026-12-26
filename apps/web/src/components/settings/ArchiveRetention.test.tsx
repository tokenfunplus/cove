// @vitest-environment jsdom
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { request } from "@/api/client";
import { ArchiveRetention } from "./ArchiveRetention";

import { setupControlTests } from "@/test/control-helpers";
setupControlTests();
vi.mock("@/api/client", () => ({ request: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("archive cleanup previews and requires a matching confirmation", async () => {
  const user = userEvent.setup();
  vi.mocked(request).mockResolvedValue({ ids: ["old"], revision: "rev", projects: 1, documents: 3 });
  render(<QueryClientProvider client={new QueryClient()}><ArchiveRetention disabled={false} keep="current" /></QueryClientProvider>);
  await user.click(screen.getByRole("combobox"));
  await user.click(await screen.findByRole("option", { name: "365 days" }));
  const review = screen.getByRole("button", { name: "Review cleanup" });
  await user.click(review);
  expect((await screen.findByRole("dialog")).textContent).toContain("older than 365 days");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(request).toHaveBeenCalledTimes(1);
  await user.click(review);
  await user.click(await screen.findByRole("button", { name: "Delete chats" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Deleted 1"));
  expect(request).toHaveBeenCalledTimes(3);
  expect(JSON.parse(String(vi.mocked(request).mock.calls[2][1]?.body))).toEqual({ days: 365, keep: "current", revision: "rev" });
});
