// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { AppDraftScope, AppWorkspaceProvider, useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { setAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import type { AppSuggestionInput } from "@/lib/chat/app-suggestions";
import { localSuggestions } from "@/api/local-suggestions";
import { AnswerActions } from "./AnswerActions";
import { setupControlTests } from "@/test/control-helpers";

vi.mock("@/api/hooks/useIntentModel", () => ({
  useIntentModel: () => ({ model: { installed: true, revision: 1 } }),
}));

setupControlTests();

const source = { origin: "passage" as const, text: "Buy rice for the recipe." };
const input = { instruction: "Make a grocery list.", source };
const examples = ["Plan a grocery list."];
const panel = {
  id: "first", releaseId: "v1", name: "Pantry", enabled: true,
  manifest: { name: "Pantry", views: { panel: "index.html", suggestFor: examples } },
} as BrowserApp;
const receiver = { ...panel, id: "second", name: "Recipe notes",
  manifest: { ...panel.manifest, views: { ...panel.manifest.views, accepts: ["text/plain"] } } };
afterEach(() => { cleanup(); vi.restoreAllMocks(); setAppSuggestionsPreference(true); });

function renderIdeas(
  apps: BrowserApp[],
  suggestion: AppSuggestionInput = input,
  result: Awaited<ReturnType<typeof localSuggestions.inline>> = { matches: [], memory_count: 0, proposals: [] },
  semantic = [0],
) {
  const cache = new QueryClient();
  cache.setQueryData(["browser-apps"], { enabled: true, apps });
  const list = vi.spyOn(browserApps, "list").mockResolvedValue({enabled: true, apps});
  const inline = vi.spyOn(localSuggestions, "inline").mockResolvedValue(result);
  const match = vi.spyOn(browserApps, "suggestPanels").mockResolvedValue(semantic);
  const onOpenLive = vi.fn();
  const bind = vi.fn(() => vi.fn());
  function CurrentPanel() {
    const workspace = useAppWorkspace()!;
    return <output aria-label="Current panel">{JSON.stringify(workspace.panel ?? null)}</output>;
  }
  render(<QueryClientProvider client={cache}><AppWorkspaceProvider><AppDraftScope value={bind}>
    <textarea aria-label="Draft" />
    <AnswerActions onOpenLive={onOpenLive} source={{ messageId: "answer", conversationId: "chat", body: "Answer." }} suggestion={suggestion}>
      <p>Answer.</p>
    </AnswerActions>
    <CurrentPanel />
  </AppDraftScope></AppWorkspaceProvider></QueryClientProvider>);
  return { cache, match, bind, list, inline, onOpenLive };
}

test("the conversation stays quiet without a compatible installed panel", () => {
  const { match, bind } = renderIdeas([{ ...panel, enabled: false }]);
  expect(match).not.toHaveBeenCalled();
  expect(bind).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
});

test("a single receiver offers to send the selected source and keeps draft focus until clicked", async () => {
  const { bind, match } = renderIdeas([receiver]);
  const draft = screen.getByRole("textbox");
  draft.focus();
  const send = await screen.findByRole("button", { name: "Send to Recipe notes" });
  expect(document.activeElement).toBe(draft);
  expect(match).toHaveBeenCalledWith(input.instruction, [examples], expect.any(AbortSignal));
  act(() => send.focus());
  expect((await screen.findByRole("tooltip")).textContent).toBe("Send this passage to Recipe notes.");
  expect(bind).not.toHaveBeenCalled();
  await userEvent.click(send);
  const opened = JSON.parse(screen.getByRole("status").textContent!);
  expect(opened.id).toBe(receiver.id);
  expect(opened.handoff).toEqual({ instanceId: receiver.id, releaseId: receiver.releaseId, source });
});

test("a single receiver opens without a handoff when there is no source", async () => {
  renderIdeas([receiver], { instruction: input.instruction });
  await userEvent.click(await screen.findByRole("button", { name: "Open Recipe notes" }));
  expect(JSON.parse(screen.getByRole("status").textContent!)).not.toHaveProperty("handoff");
});

test("the lightbulb reveals all matches, dismisses with Escape, and only sends to the chosen copy", async () => {
  const user = userEvent.setup();
  const { bind } = renderIdeas([panel, receiver, ...["Shopping list", "Weekly menu"].map(name => ({ ...panel, id: name, name }))]);
  const bulb = await screen.findByRole("button", { name: "Choose an app" });
  expect(screen.getAllByRole("button")).toEqual([bulb]);
  bulb.focus();
  await user.keyboard("{Enter}");
  const chooser = within(await screen.findByRole("dialog", { name: "Choose an app" }));
  expect(chooser.getAllByRole("button").map(button => button.textContent)).toEqual([
    "Open Pantry", "Send to Recipe notes", "Open Shopping list", "Open Weekly menu",
  ]);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(bulb);
  expect(bind).not.toHaveBeenCalled();
  await user.click(bulb);
  await user.click(screen.getByRole("button", { name: "Send to Recipe notes" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(JSON.parse(screen.getByRole("status").textContent!).handoff).toEqual({
    instanceId: receiver.id, releaseId: receiver.releaseId, source,
  });
});

test("removing a copy from an open chooser leaves a single direct action", async () => {
  const { cache, list } = renderIdeas([panel, { ...panel, id: "removed", name: "Old copy" }]);
  list.mockResolvedValue({ enabled: true, apps: [panel] });
  fireEvent.click(await screen.findByRole("button", { name: "Choose an app" }));
  await screen.findByRole("button", { name: "Open Old copy" });
  await act(async () => { cache.setQueryData(["browser-apps"], { enabled: true, apps: [panel] }); });
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("button", { name: "Open Old copy" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Open Pantry" }));
  expect(JSON.parse(screen.getByRole("status").textContent!)).not.toHaveProperty("handoff");
});

test("turning suggestions off skips matching", () => {
  setAppSuggestionsPreference(false);
  const { match } = renderIdeas([panel]);
  expect(match).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
});

test("naming an installed copy offers only to open it, even when it accepts text", async () => {
  const { match, bind } = renderIdeas([panel, receiver], { ...input, instruction: "Open Recipe notes." });
  const button = await screen.findByRole("button", { name: "Open Recipe notes" });
  expect(match).not.toHaveBeenCalled();
  expect(bind).not.toHaveBeenCalled();
  await userEvent.click(button);
  expect(JSON.parse(screen.getByRole("status").textContent!)).not.toHaveProperty("handoff");
});

test("a named but uninstalled copy never offers an unrelated replacement", () => {
  const { match } = renderIdeas([panel], { ...input, instruction: "Please launch Missing app." });
  expect(match).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
});


test.each<[string, BrowserApp[]]>([
  ["uninstalled", []],
  ["disabled", [{ ...receiver, enabled: false }]],
  ["updated", [{ ...receiver, releaseId: "v2" }]],
  ["no longer accepting text", [{ ...receiver, manifest: panel.manifest }]],
])("clicking a stale suggestion for an app that is %s never opens a panel", async (_, apps) => {
  const { list, bind } = renderIdeas([receiver]);
  list.mockResolvedValue({enabled: true, apps});
  await userEvent.click(await screen.findByRole("button", {name: "Send to Recipe notes"}));
  await screen.findByText("Recipe notes is no longer available for this action.");
  expect(bind).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Current panel").textContent).toBe("null");
});

test("a failed inventory check keeps the draft and allows retrying", async () => {
  const { list, bind } = renderIdeas([receiver]);
  list.mockRejectedValueOnce(new Error("Unavailable"));
  const send = await screen.findByRole("button", {name: "Send to Recipe notes"});
  await userEvent.click(send);
  await screen.findByText("Could not check installed apps. Try again.");
  expect(bind).not.toHaveBeenCalled();
  await userEvent.click(send);
  expect(JSON.parse(screen.getByLabelText("Current panel").textContent!).handoff.source).toEqual(source);
});

test("a receipt suggestion shows only the submitted expense until an app is chosen", async () => {
  const ledger = {
    ...panel, name: "Travel log", manifest: { ...panel.manifest, publisher: "fixture", app: "travel",
      actions: [{name: "receipt.add", description: "Add expense", inputSchema: { type:"object",
        properties: Object.fromEntries(["merchant", "amount", "date", "currency", "category", "notes"].map(k=>[k, {type:"string"}])),
      }}],
    },
  } as BrowserApp;
  const { bind } = renderIdeas([ledger, {...ledger, name:"Home",id:"home"}], {
    instruction: "Log this expense at Blue Cafe yesterday for USD 12",
    source:{origin:"answer", text:"The generated answer suggests USD 500."},
    submitted: {conversationId:"c1",submittedAt:"2026-04-08T12:00:00"},
  });
  const bulb = await screen.findByRole("button", {name:"Review expense"});
  expect(screen.queryByText("Save expense")).toBeNull();
  await userEvent.click(bulb);
  await userEvent.click(await screen.findByText("Home"));
  expect(screen.getByText("USD 12")).toBeTruthy();
  expect(screen.getByText(/2026-04-07/)).toBeTruthy();
  expect(screen.queryByText(/500/)).toBeNull();
  expect(screen.getByLabelText("Change app: Home")).toBeTruthy();
  expect(bind).not.toHaveBeenCalled();
  expect(document.querySelector("iframe")).toBeNull();
});

const submitted = { conversationId: "chat", submittedAt: "2026-04-08T12:00:00" };
test("ordinary chat feedback suppresses panel matching on a saved answer too", async () => {
  const { cache, inline, match } = renderIdeas([panel], { ...input, submitted }, {
    suppressed: true, matches: [], proposals: [], memory_count: 0,
  });
  await vi.waitFor(() => expect(cache.isFetching()).toBe(0));
  expect(inline).toHaveBeenCalledOnce();
  expect(match).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
});

test("an unfamiliar panel can match a local example without the sentence model", async () => {
  const { bind } = renderIdeas([panel], { ...input, submitted }, {
    matches: [{ kind: "app", id: panel.id, name: panel.name }], proposals: [], memory_count: 0,
  }, []);
  const button = await screen.findByRole("button", { name: "Open Pantry" });
  expect(bind).not.toHaveBeenCalled();
  await userEvent.click(button);
  expect(JSON.parse(screen.getByLabelText("Current panel").textContent!)).not.toHaveProperty("handoff");
});

test("an incompatible task cannot reappear as Send to app for the same request", async () => {
  const incompatible = {
    ...receiver,
    manifest: {
      ...receiver.manifest,
      actions: [{ name: "receipt.add", description: "Save", inputSchema: { type: "object", properties: {} } }],
    },
  } as BrowserApp;
  const { cache } = renderIdeas([incompatible], {
    submitted, instruction: "Log this expense at Blue Cafe yesterday for USD 12", source,
  });
  await vi.waitFor(() => expect(cache.isFetching()).toBe(0));
  expect(screen.queryByRole("button")).toBeNull();
});

test("a casual purchase remains quiet after Send even when a panel would match", async () => {
  const { cache } = renderIdeas([receiver], {
    submitted, instruction: "\u6628\u5929\u5728\u661f\u5df4\u514b\u82b1\u4e8638\u5143", source,
  });
  await vi.waitFor(() => expect(cache.isFetching()).toBe(0));
  expect(screen.queryByRole("button")).toBeNull();
});

const reader: BrowserApp = { ...receiver, name: "Reader", manifest: {
  ...receiver.manifest, views: { ...receiver.manifest.views, chat: "view" },
} };

test("no apps or an unrelated live panel leave an ordinary answer alone", async () => {
  const { match, onOpenLive } = renderIdeas([reader], { instruction: "How far is the moon?" }, undefined, []);
  await act(async () => { await Promise.resolve(); });
  expect(match).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button")).toBeNull();
  expect(onOpenLive).not.toHaveBeenCalled();
});

test("disabled suggestions skip matching and live controls", () => {
  setAppSuggestionsPreference(false);
  const { match, list } = renderIdeas([reader]);
  expect(match).not.toHaveBeenCalled();
  expect(list).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
});

test("named launch offers a manual reviewed route without changing side panel delivery", async () => {
  const { match, bind, onOpenLive } = renderIdeas([reader], { instruction: "Open Reader" });
  fireEvent.click(await screen.findByRole("button", { name: "Choose an app" }));
  expect(screen.getByRole("button", { name: "Open Reader" })).toBeTruthy();
  expect(onOpenLive).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Open Reader in chat" }));
  expect(onOpenLive).toHaveBeenCalledWith(reader);
  expect(match).not.toHaveBeenCalled();
  expect(bind).not.toHaveBeenCalled();
});

test("a locally matched panel stays separate from unrelated semantic matches", async () => {
  const other = { ...receiver, manifest: { ...receiver.manifest,
    views: { ...receiver.manifest.views, panel: "other.html", suggestFor: ["Track an unrelated project"] },
  } };
  const { match } = renderIdeas([panel, other], { ...input, submitted }, {
    matches: [{ kind: "app", id: panel.id, name: panel.name }], proposals: [], memory_count: 0,
  }, [1]);
  expect(await screen.findByRole("button", { name: "Open Pantry" })).toBeTruthy();
  expect(match).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Send to Recipe notes" })).toBeNull();
});
