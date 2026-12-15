// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { parseRichReply } from "@/lib/chat/rich-reply";
import { RichReply } from "./RichReply";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("selects ideas by keyboard, saves only the selected source title and drafts on request", async () => {
  const user = userEvent.setup();
  const prompt = "What should we call our seaside reading club?";
  const body = "Here are three ideas.\n\n1. **Between Tides** \u2014 Calm.\n2. _The Early Edition_ \u2014 *Sunday papers.*\n3. **Still Water** \u2014 Quiet.";
  const onDraft = vi.fn();
  const onSave = vi.fn();
  render(
    <RichReply parsed={parseRichReply(body, prompt)!} prompt={prompt} messageId="one" conversationId="chat"
      onDraft={onDraft} onSave={onSave} isSaved={name => name === "Between Tides"}>
      <pre>{body}</pre>
    </RichReply>,
  );
  expect(screen.getByRole("button", { name: "Saved" }).getAttribute("aria-pressed")).toBe("true");
  const second = screen.getByRole("radio", { name: "The Early Edition" });
  await user.tab();
  await user.keyboard("{ArrowRight>}");
  await waitFor(() => expect(second.getAttribute("aria-checked")).toBe("true"));
  await user.keyboard("{/ArrowRight}");
  expect(screen.getByText("Sunday papers.")).toBeTruthy();
  expect(onSave).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Save idea" }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith("The Early Edition");
  expect(onDraft).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Draft an invitation" }));
  expect(onDraft).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("\u201cThe Early Edition\u201d"));
  await user.click(screen.getByRole("button", { name: "Original text" }));
  expect(screen.getByText("Here are three ideas.", { selector: "pre", exact: false }).textContent).toBe(body);
  expect(screen.queryByRole("radio")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Show ideas" }));
  expect(second.getAttribute("aria-checked")).toBe("true");
});

test("agenda edits preserve progress, affect follow-up drafts and reset on a different message", async () => {
  const user = userEvent.setup();
  const body = "## At the boathouse\n\n- **9:00\u20139:10** Coffee\n- **9:10\u20139:50** Read\n- **9:50\u201310:00** Share";
  const parsed = parseRichReply(body, "Plan our meeting")!;
  const onDraft = vi.fn();
  const { rerender } = render(
    <RichReply parsed={parsed} messageId="one" conversationId="chat" onDraft={onDraft}>{body}</RichReply>,
  );
  await user.click(screen.getByText("Coffee"));
  await user.click(screen.getByRole("radio", { name: "2 hrs" }));
  expect(screen.getByRole("checkbox", { name: /Coffee/ }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText("9:00 \u2013 11:00")).toBeTruthy();
  expect(screen.getByText("9:20")).toBeTruthy();
  expect(screen.getByText("10:40")).toBeTruthy();
  expect(onDraft).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Make a checklist" }));
  expect(onDraft).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/11:00[\s\S]*9:20[\s\S]*10:40/));
  rerender(<RichReply parsed={parsed} messageId="two" conversationId="chat">{body}</RichReply>);
  expect(screen.getByText("9:00 \u2013 10:00")).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: /Coffee/ }).getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByRole("group", { name: "Suggested follow-ups" })).toBeNull();
});
