// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { AppDraftScope, AppWorkspaceProvider, useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { setAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import type { AppSuggestionInput } from "@/lib/chat/app-suggestions";
import { SuggestedAppAction } from "./SuggestedAppAction";
import { setupControlTests } from "@/test/control-helpers";

setupControlTests();

const source = { origin: "passage" as const, text: "Buy rice for the recipe." };
const input = { instruction: "Make a grocery list.", source };
const examples = ["Plan a grocery list."];
const panel = {
  id: "first", releaseId: "v1", name: "Pantry", enabled: true,
  manifest: { name: "Pantry", views: { panel: "index.html", suggestFor: examples } },
} as BrowserApp;
afterEach(() => { cleanup(); vi.restoreAllMocks(); setAppSuggestionsPreference(true); });

function renderIdeas(apps: BrowserApp[], suggestion: AppSuggestionInput = input) {
  const cache = new QueryClient();
  cache.setQueryData(["browser-apps"], { enabled: true, apps });
  const match = vi.spyOn(browserApps, "suggestPanels").mockResolvedValue([0]);
  const bind = vi.fn(() => vi.fn());
  function CurrentPanel() {
    const workspace = useAppWorkspace()!;
    return <output>{JSON.stringify(workspace.panel ?? null)}</output>;
  }
  render(<QueryClientProvider client={cache}><AppWorkspaceProvider><AppDraftScope value={bind}>
    <textarea aria-label="Draft" />
    <SuggestedAppAction messageId="answer" input={suggestion} />
    <CurrentPanel />
  </AppDraftScope></AppWorkspaceProvider></QueryClientProvider>);
  return { cache, match, bind };
}

test("the conversation stays quiet without a compatible installed panel", () => {
  const { match, bind } = renderIdeas([{ ...panel, enabled: false }]);
  expect(match).not.toHaveBeenCalled();
  expect(bind).not.toHaveBeenCalled();
  expect(screen.queryByRole("group", { name: "App ideas" })).toBeNull();
});

test("show named apps, keep focus and open only the clicked text receiver", async () => {
  const receiver = { ...panel, id: "second", name: "Recipe notes",
    manifest: { ...panel.manifest, views: { ...panel.manifest.views, accepts: ["text/plain"] } } };
  const { bind, match } = renderIdeas([panel, receiver]);
  const draft = screen.getByRole("textbox");
  draft.focus();
  const ideas = within(await screen.findByRole("group", { name: "App ideas" }));
  expect(document.activeElement).toBe(draft);
  expect(match).toHaveBeenCalledWith(input.instruction, [examples], expect.any(AbortSignal));
  expect(bind).not.toHaveBeenCalled();
  const pantry = ideas.getByRole("button", { name: "Pantry" });
  const notes = ideas.getByRole("button", { name: "Recipe notes" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  expect(ideas.queryByText(/with this passage/i)).toBeNull();
  act(() => pantry.focus());
  expect((await screen.findByRole("tooltip")).textContent).toBe("Open Pantry beside chat.");
  act(() => notes.focus());
  expect((await screen.findByRole("tooltip")).textContent).toBe("Open Recipe notes with this passage.");
  expect(bind).not.toHaveBeenCalled();
  fireEvent.click(notes);
  const opened = JSON.parse(screen.getByRole("status").textContent!);
  expect(opened.id).toBe(receiver.id);
  expect(opened.handoff).toEqual({instanceId: receiver.id, releaseId: receiver.releaseId, source});
});

test("a text receiver has only its name when there is no source to share", async () => {
  const receiver = { ...panel, manifest: { ...panel.manifest, views: { ...panel.manifest.views, accepts: ["text/plain"] } } };
  renderIdeas([receiver], { instruction: input.instruction });
  const ideas = await screen.findByRole("group", { name: "App ideas" });
  expect(ideas.textContent).toBe("Pantry");
  fireEvent.click(within(ideas).getByRole("button", { name: "Pantry", description: "" }));
  expect(JSON.parse(screen.getByRole("status").textContent!)).not.toHaveProperty("handoff");
});

test("plain panels receive no text and the inventory drops removed copies", async () => {
  const { cache } = renderIdeas([panel, {...panel, id: "removed", name: "Old copy"}]);
  await screen.findByRole("button", {name: "Old copy"});
  await act(async () => { cache.setQueryData(["browser-apps"], { enabled: true, apps: [panel] }); });
  await vi.waitFor(() => expect(screen.queryByRole("button", {name: "Old copy"})).toBeNull());
  fireEvent.click(screen.getByRole("button", {name: "Pantry"}));
  expect(JSON.parse(screen.getByRole("status").textContent!)).not.toHaveProperty("handoff");
});

test("the compact count reveals all remaining names and can collapse again", async () => {
  renderIdeas(["Pantry", "Recipe notes", "Shopping list", "Weekly menu"].map(name => ({ ...panel, id: name, name })));
  const ideas = within(await screen.findByRole("group", { name: "App ideas" }));
  const more = ideas.getByRole("button", { name: "Show 2 more apps" });
  expect(more.textContent).toBe("+2");
  expect(ideas.queryByRole("button", { name: "Shopping list" })).toBeNull();
  fireEvent.click(more);
  expect(ideas.getByRole("button", { name: "Weekly menu" })).toBeTruthy();
  fireEvent.click(ideas.getByRole("button", { name: "Show fewer apps" }));
  expect(ideas.queryByRole("button", { name: "Weekly menu" })).toBeNull();
});

test("turning suggestions off skips matching", () => {
  setAppSuggestionsPreference(false);
  const { match } = renderIdeas([panel]);
  expect(match).not.toHaveBeenCalled();
  expect(screen.queryByRole("group", { name: "App ideas" })).toBeNull();
});
