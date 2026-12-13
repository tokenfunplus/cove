// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import type { GenerationBatch } from "@cove/api-contract";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { setupControlTests } from "@/test/control-helpers";
import type { AppSuggestionInput } from "@/lib/chat/app-suggestions";
import { ConversationPanel } from "./ConversationPanel";

setupControlTests();
afterEach(cleanup);
vi.mock("./SuggestedAppAction", () => ({
  SuggestedAppAction: ({ input }: { input: AppSuggestionInput }) =>
    <button>{input.instruction}</button>,
}));

test("a suggestion uses the submitted batch prompt and the search policy for that turn", () => {
  const { completedView, completedBatch } = createWorkspaceFixture();
  const cache = new QueryClient();
  const submitted = "Make a shopping list.";
  const batch = { ...completedBatch, submitted_prompt: submitted };
  const panel = (current: GenerationBatch) => (
    <QueryClientProvider client={cache}>
      <ConversationPanel view={completedView} generationBatches={[current]}
        webSearch={{enabled: true, busy: false, toggle: vi.fn()}} />
    </QueryClientProvider>
  );
  const { rerender } = render(panel(batch));
  expect(screen.getByRole("button", {name: submitted})).toBeTruthy();
  rerender(panel({...batch, submitted_prompt: undefined}));
  expect(screen.queryByRole("button", {name: submitted})).toBeNull();
  rerender(panel({...batch, web_search: {
    provider: "tavily", max_searches: 3, max_pages: 5, max_rounds: 8,
    max_results: 5, timeout_seconds: 90, depth: "standard",
  }}));
  expect(screen.queryByRole("button", {name: submitted})).toBeNull();
});
