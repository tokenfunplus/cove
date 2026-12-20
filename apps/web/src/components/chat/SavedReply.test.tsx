// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { SavedReply } from "./SavedReply";

const source = {
  conversationId: "chat",
  messageId: "one",
  body: "1. **Between Tides** \u2014 Our morning ritual.\n2. **Early Edition** \u2014 A Sunday read.",
};
const prompt = "Suggest names for our reading club.";
afterEach(cleanup);

test("the reading view and draft suggestions work independently on an ordinary response", async () => {
  const onDraft = vi.fn();
  const base = { source, prompt, copyMode: "interactive" as const, children: "Plain reply" };
  const { rerender } = render(<SavedReply {...base} visualReplies />);
  expect(screen.getByText("Plain reply")).toBeTruthy();
  expect(await screen.findByRole("radiogroup", { name: "Visual ideas" })).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Suggested follow-ups" })).toBeNull();
  rerender(<SavedReply {...base} visualReplies={false} onDraft={onDraft} />);
  expect(screen.getByText("Plain reply")).toBeTruthy();
  expect(screen.getByRole("group", { name: "Suggested follow-ups" })).toBeTruthy();
  rerender(<SavedReply {...base} visualReplies={false} />);
  expect(screen.queryByRole("group", { name: "Suggested follow-ups" })).toBeNull();
  expect(onDraft).not.toHaveBeenCalled();
});

test("interactive card responses and app replies retain their own controls", () => {
  const onDraft = vi.fn();
  const card = { ...source, body: source.body + '\n' + "\x60\x60\x60cove-ui\n" +
    '{"cove_ui":1,"children":[]}\n' + "\x60\x60\x60" };
  const { rerender } = render(
    <SavedReply source={card} visualReplies prompt={prompt} onDraft={onDraft} copyMode="interactive">
      Interactive reply
    </SavedReply>,
  );
  expect(screen.getByText("Interactive reply")).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Suggested follow-ups" })).toBeNull();
  rerender(
    <SavedReply source={source} visualReplies prompt={prompt} onDraft={onDraft} copyMode="app">
      App reply
    </SavedReply>,
  );
  expect(screen.getByText("App reply")).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Suggested follow-ups" })).toBeNull();
});
