// @vitest-environment jsdom
import { useEffect } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AppReference, AttachmentSnapshot } from "@cove/api-contract";
import { useAttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { AttachmentDraft } from "./AttachmentDraft";

vi.mock("@/api/hooks/useGenerations", () => ({ usePreviewAttachment: () => ({ mutateAsync: vi.fn() }) }));
afterEach(cleanup);

const reference: AppReference = {
  format: "cove.app-context/1", instance: "12345678-1234-1234-1234-123456789abc",
  release: "a".repeat(48), name: "Japanese Review Book", publisher: "cove",
  app: "japanese-review-book", version: "2.1.0", capturedAt: "2026-11-30T00:00:00Z",
  result: { items: [{ label: "One", content: "Saved question one" }, { label: "Two", content: "Saved question two" }] },
};
const snapshot: AttachmentSnapshot = {
  id: "b".repeat(64), name: "App context.covecontext", media_type: "text/plain",
  characters: 80, size: 100, extraction_version: "cove-app-context-v1",
  sections: [{ id: "L1", text: "Saved question one" }], app_context: reference,
};

function Draft() {
  const state = useAttachmentDraft("chat");
  useEffect(() => state.restoreAttachments([{ key: "app", name: "Japanese Review Book context", snapshot, input: { name: snapshot.name, data: "e30=" } }]), []);
  return <><AttachmentDraft state={state} disabled={false}>{() => <textarea aria-label="Message" />}</AttachmentDraft><output aria-label="Source inputs">{JSON.stringify(state.attachments.map(item => item.input))}</output></>;
}

test("App context previews its saved data and removing it clears the actual outgoing source", async () => {
  render(<Draft />);
  expect(await screen.findByText("2 selected records")).toBeTruthy();
  expect(screen.queryByText(/Preview extracted text/)).toBeNull();
  expect(screen.queryByText(/120,000 characters/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Preview Japanese Review Book context" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Saved question one")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: /Remove.*Japanese Review Book/ }));
  expect(screen.queryByText("Japanese Review Book")).toBeNull();
  expect(screen.getByLabelText("Source inputs").textContent).toBe("[]");
  expect(screen.getByRole("textbox", { name: "Message" })).toBeTruthy();
});
