// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import type { PersonalSkill } from "@cove/api-contract";
import { localSuggestions } from "@/api/local-suggestions";
import { TaskEntry } from "./TaskEntry";

vi.mock("@/api/local-suggestions", () => ({ localSuggestions: { skills: vi.fn(), inline: vi.fn() } }));
vi.mock("@/api/client", () => ({ browserSessionHeaders: () => ({ "X-Cove-Session-Token": "fixture" }) }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

test("a delayed personal skill lookup keeps a visible Quick Panel action clickable", async () => {
  vi.useFakeTimers();
  let respond!: (items: PersonalSkill[]) => void;
  vi.mocked(localSuggestions.skills).mockReturnValueOnce(
    new Promise((resolve) => {
      respond = resolve;
    }),
  );
  const props = {
    draft: "Taxi receipt",
    conversationId: "c1",
    quick: true,
    host: document.body,
    attachments: { hasImage: true } as AttachmentDraft,
    append: vi.fn(),
    disabled: false,
    paused: false,
  };
  const view = render(<TaskEntry {...props} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
  const first = screen.getByRole("button", { name: "Record a receipt" });
  fireEvent.pointerDown(first);
  await act(async () => respond([]));
  expect(screen.getByRole("button", { name: "Record a receipt" })).toBe(first);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss task" }));
  expect(screen.queryByText("Record a receipt")).toBeNull();
  view.rerender(<TaskEntry {...props} draft="Another receipt" />);
  expect(screen.queryByText("Record a receipt")).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
  expect(screen.getByText("Record a receipt")).toBeTruthy();
});

test("ordinary chat feedback suppresses even a matching local plan without flickering", async () => {
  vi.useFakeTimers();
  let resolve!: (value: Awaited<ReturnType<typeof localSuggestions.inline>>) => void;
  vi.mocked(localSuggestions.inline).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  vi.mocked(localSuggestions.skills).mockResolvedValue([]);
  const props = {
    draft: "Save this receipt",
    conversationId: "corrected",
    quick: false,
    host: document.body,
    attachments: { hasImage: false } as AttachmentDraft,
    append: vi.fn(),
    disabled: false,
    paused: false,
  };
  const view = render(<TaskEntry {...props} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(410);
  });
  expect(localSuggestions.inline).toHaveBeenCalled();
  expect(screen.queryByText("Record a receipt")).toBeNull();
  await act(async () => resolve({ suppressed: true, matches: [], memory_count: 0, proposals: [] }));
  expect(screen.queryByText("Record a receipt")).toBeNull();
  vi.mocked(localSuggestions.inline).mockResolvedValueOnce({ matches: [], memory_count: 0, proposals: [] });
  view.rerender(<TaskEntry {...props} draft="Save that receipt" />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(410);
  });
  expect(screen.getByText("Record a receipt")).toBeTruthy();
});
