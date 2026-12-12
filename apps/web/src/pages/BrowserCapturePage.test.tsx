// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserCapturePage } from "./BrowserCapturePage";
import * as service from "@/api";
import * as handoff from "@/api/browser-captures";
import type { BrowserCaptureDraft } from "@/api/browser-captures";

import { setupControlTests } from "@/test/control-helpers";

setupControlTests();
const create = vi.hoisted(() => vi.fn());
vi.mock("@/api/hooks/useConversations", () => ({
  useConversations: () => ({ data: [{ id: "old", title: "Book fair" }] }),
  useCreateConversation: () => ({ mutateAsync: create }),
}));
vi.mock("@/api/hooks/useSettings", () => ({ useSettings: () => ({ data: { theme: "light" } }) }));
vi.mock("@/api", () => ({ getConversation: vi.fn(), previewAttachment: vi.fn() }));
vi.mock("@/api/browser-captures", async (load) => ({
  ...await load<typeof import("@/api/browser-captures")>(),
  getBrowserCapture: vi.fn(), updateBrowserCapture: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.mocked(handoff.getBrowserCapture).mockResolvedValue({
    id: "clip", status: "pending", capture: {
      id: "clip", version: 1, intent: "mind-map", text: "First line.\nSecond line.",
      domain: "bookfair.example", url: "https://bookfair.example/notes",
    },
  });
  vi.mocked(service.previewAttachment).mockResolvedValue({ id: "prepared" } as BrowserCaptureDraft["snapshot"]);
  vi.mocked(service.getConversation).mockResolvedValue({ id: "old" } as Awaited<ReturnType<typeof service.getConversation>>);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function openReview() {
  const onOpen = vi.fn(), onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><BrowserCapturePage id="clip" onOpen={onOpen} onClose={onClose} /></QueryClientProvider>);
  return { onOpen, onClose };
}

test("hands the verified selection to the chosen chat with its link outside source evidence", async () => {
  vi.mocked(handoff.updateBrowserCapture).mockResolvedValue({ id: "clip", status: "pending", conversation_id: "old" });
  const { onOpen } = openReview();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("combobox", { name: "Add to conversation" }));
  await user.click(await screen.findByRole("option", { name: "Book fair" }));
  fireEvent.click(screen.getByRole("button", { name: "Add to draft" }));
  await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
  const [draft]: [BrowserCaptureDraft] = onOpen.mock.calls[0] as [BrowserCaptureDraft];
  expect(atob(draft.input.data)).toEqual("First line.\nSecond line.");
  expect(draft.body).toContain("https://bookfair.example/notes");
  expect(draft.conversationId).toBe("old");
  expect(handoff.updateBrowserCapture).toHaveBeenCalledWith("clip", "bound", "old");
  expect(create).not.toHaveBeenCalled();
});

test("cancelling discards the capture without creating a conversation or preparing an attachment", async () => {
  vi.mocked(handoff.updateBrowserCapture).mockResolvedValue({ id: "clip", status: "dismissed" });
  const { onOpen, onClose } = openReview();
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(onOpen).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(service.previewAttachment).not.toHaveBeenCalled();
});

test("a failed bind can retry the same new conversation without creating a second one", async () => {
  create.mockResolvedValue({ id: "new-chat" });
  vi.mocked(handoff.updateBrowserCapture).mockRejectedValueOnce(new Error("Try again")).mockResolvedValue({
    id: "clip", status: "pending", conversation_id: "new-chat",
  });
  const { onOpen } = openReview();
  const add = await screen.findByRole("button", { name: "Add to draft" });
  fireEvent.click(add);
  await screen.findByRole("alert");
  fireEvent.click(add);
  await waitFor(() => expect(onOpen).toHaveBeenCalledOnce());
  expect(create).toHaveBeenCalledTimes(1);
});
