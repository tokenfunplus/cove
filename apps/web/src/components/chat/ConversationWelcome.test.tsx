// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { setupControlTests } from "@/test/control-helpers";
import { ConversationPanel } from "./ConversationPanel";
import type { ConversationView } from "@cove/api-contract";
import { ChatSetup } from "./ChatSetup";

setupControlTests();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

vi.mock("./OfflineSetup", () => ({ OfflineSetup: () => <p>Offline choices</p> }));

test("the on-device walkthrough works without a key, saved chat, or model request", async () => {
  const actions = {connect:vi.fn(), useLocal:vi.fn(), manage:vi.fn()};
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(<ChatSetup actions={actions} localOnly />);
  expect(screen.queryByText("Cloud provider")).toBeNull();
  fireEvent.click(screen.getByText("Try Cove without a model"));
  expect(await screen.findByText("A weekend on the coast")).toBeTruthy();
  expect(screen.getByText(/\$350/)).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("slider",{name:"Nights"}), {key:"ArrowRight"});
  expect(await screen.findByText(/\$495/)).toBeTruthy();
  fireEvent.click(screen.getByText("Reset example"));
  expect(screen.getByText(/\$350/)).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
  expect(actions.useLocal).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
});

test("new conversation opens with a private assistant welcome and suggested prompts", async () => {
  const view: ConversationView = {
    id: "conversation-1",
    title: "New conversation",
    created_at: "2026-09-10T00:00:00Z",
    updated_at: "2026-09-10T00:00:00Z",
    messages: [],
  };

  const panel = render(
    <ConversationPanel
      view={view}
      onSend={() => {}}
      onDraftChange={() => {}}
    />,
  );
  await screen.findByText("What’s on your mind?");
  await screen.findByText("Polish my writing");
  const markup = panel.container.innerHTML;

  expect(markup).toContain("What’s on your mind?");
  expect(markup).toContain("lighthouse-day.webp");
  expect(markup).toContain("lighthouse-night.webp");
  expect(markup).toContain("Suggested");
  expect(markup).toContain("Summarize a document");
  expect(markup).toContain("Polish my writing");
  expect(markup).not.toContain("Compare answers");
  panel.rerender(
    <ConversationPanel view={view} onSend={() => {}} onDraftChange={() => {}} onCompare={() => {}} />,
  );
  expect(await screen.findByText("Compare answers")).toBeTruthy();
});

test("new conversation keeps the NearAI empty state free of conversation title controls", async () => {
  const view: ConversationView = {
    id: "conversation-1",
    title: "New conversation",
    created_at: "2026-09-10T00:00:00Z",
    updated_at: "2026-09-10T00:00:00Z",
    messages: [],
  };

  const panel = render(
    <ConversationPanel
      view={view}
      onSend={() => {}}
      onDraftChange={() => {}}
    />,
  );
  await screen.findByText("What’s on your mind?");
  await screen.findByText("Polish my writing");
  const markup = panel.container.innerHTML;

  expect(markup).toContain('data-workspace-empty="true"');
  expect(markup).toContain("What’s on your mind?");
  expect(markup).not.toContain("Rename conversation");
  expect(markup).not.toContain("Save title");
});
