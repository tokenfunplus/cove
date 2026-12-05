// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AppReference } from "@cove/api-contract";
import { InkproofSavedCard, savedInkproofs } from "./InkproofSavedCard";

afterEach(cleanup);

const edition = {
  label: "Saturday roasters",
  content: [
    "Coffee Club",
    "Filter bar",
    "A  #422620  #F09A61  #FFE9BE  #E9C9A8",
    "B  #182E32  #FF895E  #F7CE82  #F0EAD8",
    "card · Proof B · English",
  ].join("\n"),
};
const reference: AppReference = {
  format: "cove.app-context/1",
  publisher: "cove",
  app: "inkproof",
  version: "1.4.0",
  name: "Inkproof",
  release: "a".repeat(48),
  instance: "12345678-1234-1234-1234-123456789abc",
  capturedAt: "2026-12-05T00:00:00Z",
  result: { items: [edition] },
};

it("only interprets complete snapshots from known Inkproof releases", () => {
  for (const override of [
    { publisher: "other" },
    { app: "notes" },
    { version: "2.0.0" },
    {
      result: {
        items: [
          edition,
          { ...edition, content: edition.content + "\nExtra context" },
        ],
      },
    },
    {
      result: {
        items: [
          {
            ...edition,
            content: edition.content.replace("#422620", "unknown"),
          },
        ],
      },
    },
  ]) {
    expect(savedInkproofs({ ...reference, ...override })).toBeNull();
  }
  expect(
    savedInkproofs({ ...reference, result: { items: [edition, edition] } }),
  ).toHaveLength(2);
});

it("compares palettes locally and preserves the saved edition and exact inks in Details", () => {
  const open = vi.fn(),
    panel = vi.fn();
  render(
    <InkproofSavedCard
      reference={reference}
      proofs={savedInkproofs(reference)!}
      onOpen={open}
      onPanel={panel}
    />,
  );
  expect(screen.getByRole("heading").textContent).toBe("Coffee Club");
  const a = screen.getByRole("button", { name: "Preview palette A" });
  const b = screen.getByRole("button", { name: "Preview palette B" });
  expect(b.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(a);
  expect(a.getAttribute("aria-pressed")).toBe("true");
  const details = screen.getByRole("button", { name: "Details" });
  const content = document.getElementById(
    details.getAttribute("aria-controls")!,
  )!;
  expect(content.hidden).toBe(true);
  fireEvent.click(details);
  expect(content.hidden).toBe(false);
  expect(content.textContent).toContain(edition.content);
  fireEvent.click(screen.getByRole("button", { name: "Open proof" }));
  fireEvent.click(screen.getByRole("button", { name: "Open beside Chat" }));
  expect(open).toHaveBeenCalledOnce();
  expect(panel).toHaveBeenCalledOnce();
});

it("keeps a standalone proof for missing photos and unavailable apps", () => {
  const snapshot = {
    ...reference,
    result: {
      items: [{ ...edition, thumbnail: "https://example.test/photo.png" }],
    },
  };
  render(
    <InkproofSavedCard
      reference={snapshot}
      proofs={savedInkproofs(snapshot)!}
      status="App unavailable · saved proof"
    />,
  );
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByRole("button", { name: "Open proof" })).toBeNull();
  expect(screen.getByText("App unavailable · saved proof")).toBeDefined();
});
