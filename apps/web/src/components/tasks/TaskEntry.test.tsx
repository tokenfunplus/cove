// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import type { PersonalSkill } from "@cove/api-contract";
import { localSuggestions } from "@/api/local-suggestions";
import { TaskEntry } from "./TaskEntry";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

function withApps(children: ReactNode, enabled = true) {
  const cache = new QueryClient();
  const properties = Object.fromEntries(
    ["merchant", "date", "amount", "currency", "category", "notes"].map((key) => [key, { type: "string" }]),
  );
  const inventory = {
    enabled,
    apps: [
      {
        id: "ledger",
        enabled,
        name: "Expenses",
        manifest: {
          actions: [{ name: "receipt.add", inputSchema: { type: "object", properties } }],
        },
      },
    ] as BrowserApp[],
  };
  vi.spyOn(browserApps, "list").mockResolvedValue(inventory);
  cache.setQueryData(["browser-apps"], inventory);
  return render(children, {
    wrapper: ({ children }) => <QueryClientProvider client={cache}>{children}</QueryClientProvider>,
  });
}

vi.mock("@/api/hooks/useIntentModel", () => ({
  useIntentModel: () => ({ model: { installed: true, revision: 1 } }),
}));

vi.mock("@/api/local-suggestions", () => ({ localSuggestions: { skills: vi.fn(), inline: vi.fn() } }));
vi.mock("@/api/client", () => ({ browserSessionHeaders: () => ({ "X-Cove-Session-Token": "fixture" }) }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

test.each([false, true])("a delayed skill lookup keeps Quick Panel actions clickable (compact %s)", async compact => {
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
    compact,
    host: document.body,
    attachments: { hasImage: true } as AttachmentDraft,
    append: vi.fn(),
    disabled: false,
    paused: false,
  };
  const view = withApps(<TaskEntry {...props} />);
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
  const view = withApps(<TaskEntry {...props} />);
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
  expect(screen.getByLabelText("Task suggestions")).toBeTruthy();
  expect(screen.queryByRole("group")).toBeNull();
});

test("a casual expense stays in Tasks even if an installed app also matches", async () => {
  vi.useFakeTimers();
  vi.mocked(localSuggestions.skills).mockResolvedValue([]);
  vi.mocked(localSuggestions.inline).mockResolvedValue({
    matches: [{ kind: "app", id: "ledger", name: "Receipt Ledger" }],
    memory_count: 0,
    proposals: [],
  });
  const refocus = vi.fn();
  const props = {
    draft: "\u6628\u5929\u5728\u661f\u5df4\u514b\u82b1\u4e8638\u5143",
    conversationId: "c1",
    quick: false,
    host: document.body,
    attachments: { hasImage: false } as AttachmentDraft,
    append: vi.fn(),
    disabled: false,
    paused: false,
    onApp: vi.fn(),
    refocus,
  };
  const view = withApps(<TaskEntry {...props} />);
  const settle = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(410);
    });
  await settle();
  expect(screen.queryByRole("group")).toBeNull();
  expect(screen.getByLabelText("Tasks").getAttribute("aria-description")).toBe("Record a receipt");
  view.rerender(
    <TaskEntry
      {...props}
      draft={"\u6628\u5929\u5728\u661f\u5df4\u514b\u5b9e\u4ed838\u5143\uff0c\u503c\u5417"}
    />,
  );
  await settle();
  expect(screen.queryByRole("group")).toBeNull();
  expect(screen.getByLabelText("Tasks").hasAttribute("aria-description")).toBe(false);
  view.rerender(<TaskEntry {...props} draft="Save this receipt" />);
  await settle();
  fireEvent.click(screen.getByLabelText("Task suggestions"));
  fireEvent.click(screen.getByLabelText("Dismiss suggestions"));
  expect(refocus).toHaveBeenCalledOnce();
  view.rerender(<TaskEntry {...props} draft="Save this receipt." />);
  await settle();
  expect(screen.queryByRole("group")).toBeNull();
  expect(props.onApp).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Task suggestions")).toBeNull();
});

test("an absent or disabled app leaves even an explicit expense request in chat", async () => {
  vi.useFakeTimers();
  vi.mocked(localSuggestions.skills).mockResolvedValue([]);
  vi.mocked(localSuggestions.inline).mockResolvedValue({
    matches: [{ kind: "app", id: "ledger", name: "Stale ledger" }],
    memory_count: 0,
    proposals: [],
  });
  withApps(
    <TaskEntry
      draft="Save this receipt"
      inConversation
      conversationId="chat"
      quick={false}
      host={document.body}
      attachments={{ hasImage: false } as AttachmentDraft}
      append={vi.fn()}
      disabled={false}
      paused={false}
      onApp={vi.fn()}
    />,
    false,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(450);
  });
  expect(screen.queryByLabelText("Task suggestions")).toBeNull();
  expect(screen.queryByRole("group")).toBeNull();
  expect(screen.getByLabelText("Tasks").hasAttribute("aria-description")).toBe(false);
});
