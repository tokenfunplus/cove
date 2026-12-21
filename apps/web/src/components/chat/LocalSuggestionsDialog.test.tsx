// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LocalMemory, LocalSuggestions, PreparedWebSource } from "@cove/api-contract";
import { localSuggestions } from "@/api/local-suggestions";
import { releaseWebSource } from "@/api";
import { chooseOption, setupControlTests } from "@/test/control-helpers";
import { LocalSuggestionsDialog } from "./LocalSuggestionsDialog";

setupControlTests();
vi.mock("@/api/hooks/useIntentModel", () => ({
  useIntentModel: () => ({ model: { installed: true, revision: 1 } }),
}));

vi.mock("@/api", () => ({ releaseWebSource: vi.fn() }));
vi.mock("@/api/local-suggestions", () => ({
  localSuggestions: {
    inspect: vi.fn(),
    save: vi.fn(),
    remove: vi.fn(),
    prepare: vi.fn(),
    correct: vi.fn(),
    reset: vi.fn(),
  },
}));

const api = vi.mocked(localSuggestions);
const memory: LocalMemory = {
  id: "taxi",
  scope: "project",
  text: "Taxi fares count as transit.",
  revision: 2,
};
const source: PreparedWebSource = {
  source_token: "prepared",
  snapshot: {
    id: "a".repeat(64),
    name: "memory.txt",
    media_type: "text/plain",
    size: memory.text.length,
    characters: memory.text.length,
    extraction_version: "cove-text-v1",
    sections: [{ id: "L1", text: memory.text }],
  },
};
const data: LocalSuggestions = {
  matches: [
    { kind: "skill", id: "ocr", name: "Extract text", description: "Read a photo." },
    { kind: "app", id: "app-id", name: "Ledger", description: "Review receipts." },
    { kind: "memory", id: memory.id, name: "Saved text", description: memory.text },
  ],
  memories: [memory],
  correction_count: 2,
  semantic_available: true,
  semantic_used: false,
};

function props() {
  return {
    conversationId: "chat",
    projectId: "project-id",
    draft: "Read a receipt",
    disabled: false,
    destinations: ["Remote A", "Remote B"],
    onClose: vi.fn(),
    onApp: vi.fn(),
    onSkill: vi.fn(),
    onAttach: vi.fn(() => true),
  };
}

const button = (name: string) => screen.findByRole("button", { name });

beforeEach(() => {
  api.inspect.mockResolvedValue(data);
  vi.mocked(releaseWebSource).mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
});

test("suggestions stay local and inactive until the user chooses a match or requests semantic search", async () => {
  const p = props();
  const user = userEvent.setup();
  render(<LocalSuggestionsDialog {...p} />);
  await screen.findByText("Ledger");
  expect(api.inspect).toHaveBeenCalledExactlyOnceWith(
    "chat",
    p.draft,
    false,
    expect.any(AbortSignal),
    p.projectId,
  );
  expect(p.onApp).not.toHaveBeenCalled();
  expect(p.onSkill).not.toHaveBeenCalled();
  expect(api.prepare).not.toHaveBeenCalled();
  expect(api.correct).not.toHaveBeenCalled();
  expect(screen.getByText(/may unload your local chat model/)).toBeTruthy();
  api.inspect.mockResolvedValueOnce({ ...data, semantic_used: true });
  await user.click(await button("Search by meaning"));
  await screen.findByText(/Matched with a local embedding model/);
  expect(api.inspect).toHaveBeenLastCalledWith("chat", p.draft, true, expect.any(AbortSignal), p.projectId);
  await user.click(await button("Open Ledger"));
  expect(p.onApp).toHaveBeenCalledWith("app-id");
  expect(p.onClose).toHaveBeenCalledOnce();
  expect(p.onAttach).not.toHaveBeenCalled();
});

test("checks only the Unicode prefix of long drafts and hides apps without an opener", async () => {
  const p = props();
  const prefix = "a".repeat(511) + "\u{1F4DA}";
  render(<LocalSuggestionsDialog {...p} draft={prefix + " extra"} onApp={undefined} />);
  await screen.findByText(/first 512 characters/);
  expect(api.inspect.mock.calls[0][1]).toBe(prefix);
  expect(screen.queryByText("Ledger")).toBeNull();
  await userEvent.setup().click(await button("Open Extract text"));
  expect(p.onSkill).toHaveBeenCalledWith("ocr");
  expect(p.onClose).toHaveBeenCalledOnce();
});

test("memory review shows exact text and destinations, then prepares only the selected revision", async () => {
  const p = props();
  const user = userEvent.setup();
  api.prepare.mockResolvedValue(source);
  p.onAttach.mockReturnValueOnce(false);
  render(<LocalSuggestionsDialog {...p} />);
  await user.click(await button("Review memory in This project"));
  expect(screen.getByText(/Remote A, Remote B/).textContent).toContain(memory.text);
  expect(api.prepare).not.toHaveBeenCalled();
  await user.click(await button("Attach memory"));
  expect(api.prepare).toHaveBeenCalledWith("chat", memory, expect.any(AbortSignal), p.projectId);
  expect((await screen.findByRole("alert")).textContent).toContain("duplicate");
  expect(p.onClose).not.toHaveBeenCalled();
  await user.click(await button("Review memory in This project"));
  await user.click(await button("Attach memory"));
  expect(p.onAttach).toHaveBeenCalledWith(source);
  expect(p.onClose).toHaveBeenCalledOnce();
});

test.each([{ disabled: true }, { destinations: ["Different provider"] }, { conversationId: "new" }])(
  "pending attachments cannot follow a changed destination %o",
  async (changed) => {
    const p = props();
    const user = userEvent.setup();
    let finish!: (value: PreparedWebSource) => void;
    api.prepare.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const view = render(<LocalSuggestionsDialog {...p} />);
    await user.click(await button("Review memory in This project"));
    await user.click(await button("Attach memory"));
    const signal = api.prepare.mock.calls[0][2];
    view.rerender(<LocalSuggestionsDialog {...p} {...changed} />);
    expect(signal?.aborted).toBe(true);
    await act(async () => finish(source));
    expect(p.onAttach).not.toHaveBeenCalled();
    expect(releaseWebSource).toHaveBeenCalledWith(source.source_token);
  },
);

test("explicitly saves a scoped memory, preserves failed edits, and confirms deletion", async () => {
  const p = props();
  const user = userEvent.setup();
  api.inspect.mockResolvedValueOnce({ ...data, memories: [], matches: [] });
  render(<LocalSuggestionsDialog {...p} draft="" />);
  await user.click(await button("New memory"));
  await chooseOption(user, screen.getByRole("combobox", { name: "Available in" }), "This project");
  await user.type(screen.getByLabelText("Memory text"), memory.text);
  await user.click(await button("Save memory"));
  expect(api.save).toHaveBeenCalledWith("chat", { scope: "project", text: memory.text }, p.projectId);
  await user.click(await button("Edit"));
  expect(screen.queryByRole("combobox")).toBeNull();
  const text = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Memory text" });
  await user.type(text, " New");
  api.save.mockRejectedValueOnce(new Error("This memory has changed. Reopen to refresh."));
  await user.click(await button("Save memory"));
  expect(api.save).toHaveBeenLastCalledWith("chat", { ...memory, text: memory.text + " New" }, p.projectId);
  expect((await screen.findByRole("alert")).textContent).toContain("Reopen");
  expect(text.value).toBe(memory.text + " New");
  await user.click(await button("Cancel"));
  await user.click(await button("Delete"));
  await user.click(await button("Cancel"));
  expect(api.remove).not.toHaveBeenCalled();
  await user.click(await button("Delete"));
  await user.click(await button("Delete memory"));
  expect(api.remove).toHaveBeenCalledWith("chat", memory, p.projectId);
  expect(p.onAttach).not.toHaveBeenCalled();
});

test("a new ungrouped draft filters in memory and can only save across all chats", async () => {
  const user = userEvent.setup();
  const memories: LocalMemory[] = Array.from({ length: 6 }, (_, index) => ({
    ...memory,
    id: String(index),
    scope: "global",
    text: "Preference " + index,
  }));
  api.inspect.mockResolvedValue({ ...data, matches: [], memories });
  render(<LocalSuggestionsDialog {...props()} conversationId="" projectId={undefined} draft="" />);
  await user.type(await screen.findByRole("searchbox"), "preference 2");
  expect(screen.queryByText("Preference 0")).toBeNull();
  expect(screen.getByText("Preference 2")).toBeTruthy();
  expect(api.inspect).toHaveBeenCalledOnce();
  await user.click(await button("New memory"));
  expect(screen.getByRole("combobox", { name: "Available in" }).textContent).toContain("All chats");
  await user.type(screen.getByLabelText("Memory text"), "New preference");
  await user.click(await button("Save memory"));
  expect(api.save).toHaveBeenCalledWith("", { scope: "global", text: "New preference" }, undefined);
});

test("training requires an explicit save and supports a no-suggestions example and scoped reset", async () => {
  const p = props();
  const user = userEvent.setup();
  render(<LocalSuggestionsDialog {...p} projectId={undefined} />);
  await waitFor(async () => expect((await button("Improve")).hasAttribute("disabled")).toBe(false));
  await user.click(await button("Improve"));
  expect(screen.getByText(/all chats outside projects/)).toBeTruthy();
  const input = screen.getByLabelText("Training example");
  await user.clear(input);
  await user.type(input, "Simple chat");
  for (const checkbox of screen.getAllByRole("checkbox")) await user.click(checkbox);
  expect(api.correct).not.toHaveBeenCalled();
  await user.click(await button("Save and retrain"));
  expect(api.correct).toHaveBeenCalledWith("chat", "Simple chat", [], undefined);
  await screen.findByText("Ledger");
  await user.click(await button("Improve"));
  await user.click(await button("Clear examples"));
  expect(api.reset).not.toHaveBeenCalled();
  await user.click(await button("Clear training examples"));
  expect(api.reset).toHaveBeenCalledWith("chat", undefined);
  expect(api.remove).not.toHaveBeenCalled();
});

test("settings open without a draft lookup and persist independent browser preferences", async () => {
  const p = props();
  const user = userEvent.setup();
  const view = render(
    <LocalSuggestionsDialog {...p} initialPage="settings" proposedMemories={["Test example"]} />,
  );
  const automatic = () => screen.getByRole("checkbox", { name: "Suggest tools and apps as I type" });
  const extraction = () => screen.getByRole("checkbox", { name: "Suggest memories to save" });
  expect(automatic().getAttribute("aria-checked")).toBe("true");
  expect(extraction().getAttribute("aria-checked")).toBe("false");
  expect(screen.getByText(/400 ms/).textContent).toContain("512 characters");
  await user.click(automatic());
  await user.click(extraction());
  view.unmount();
  render(<LocalSuggestionsDialog {...p} initialPage="settings" />);
  expect(automatic().getAttribute("aria-checked")).toBe("false");
  expect(extraction().getAttribute("aria-checked")).toBe("true");
  expect(api.inspect).not.toHaveBeenCalled();
  await user.click(await button("Matches"));
  await screen.findByText("Ledger");
  expect(api.inspect).toHaveBeenCalledOnce();
  expect(api.save).not.toHaveBeenCalled();
});

test("proposals are reviewed individually, with edited text and the narrowest default scope", async () => {
  const p = props();
  const user = userEvent.setup();
  const onDismiss = vi.fn();
  const proposed = ["I prefer trains.", "I use euros."];
  render(<LocalSuggestionsDialog {...p} proposedMemories={proposed} onDismissProposal={onDismiss} />);
  await screen.findByText(proposed[0]);
  expect(screen.queryByText(proposed[1])).toBeNull();
  await user.click(await button("Ignore"));
  expect(onDismiss).toHaveBeenCalledWith(proposed[0]);
  await screen.findByText(proposed[1]);
  await user.click(await button("Review suggestion"));
  expect(screen.getByRole("combobox", { name: "Available in" }).textContent).toContain("This chat");
  const editor = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Memory text" });
  expect(editor.value).toBe(proposed[1]);
  await user.type(editor, " For reports.");
  expect(api.save).not.toHaveBeenCalled();
  api.save.mockRejectedValueOnce(new Error("Please retry."));
  await user.click(await button("Save memory"));
  expect((await screen.findByRole("alert")).textContent).toBe("Please retry.");
  expect(onDismiss).toHaveBeenCalledOnce();
  await user.click(await button("Save memory"));
  expect(api.save).toHaveBeenLastCalledWith(
    "chat",
    { scope: "conversation", text: "I use euros. For reports." },
    p.projectId,
  );
  expect(onDismiss).toHaveBeenLastCalledWith(proposed[1]);
  expect(screen.queryByRole("button", { name: "Review suggestion" })).toBeNull();
  expect(api.prepare).not.toHaveBeenCalled();
  expect(p.onAttach).not.toHaveBeenCalled();
});

test("explicit view selection wins, and proposed memories cannot duplicate visible saved entries", async () => {
  const p = props();
  const user = userEvent.setup();
  const onDismiss = vi.fn();
  const proposed = ["  Taxi fares  count as transit. "];
  const view = render(
    <LocalSuggestionsDialog
      {...p}
      proposedMemories={proposed}
      onDismissProposal={onDismiss}
      initialPage="matches"
    />,
  );
  await screen.findByText("Ledger");
  await user.click(await button("Memories"));
  await user.click(await button("Review suggestion"));
  expect((await screen.findByRole("alert")).textContent).toContain("Already saved");
  expect((await button("Save memory")).hasAttribute("disabled")).toBe(true);
  await user.type(screen.getByLabelText("Memory text"), "On weekends.");
  expect((await button("Save memory")).hasAttribute("disabled")).toBe(false);
  view.rerender(<LocalSuggestionsDialog {...p} proposedMemories={[]} onDismissProposal={onDismiss} />);
  expect(screen.queryByLabelText("Memory text")).toBeNull();
  expect(api.save).not.toHaveBeenCalled();
  expect(onDismiss).not.toHaveBeenCalled();
});
