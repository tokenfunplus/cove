// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { AppReference } from "@cove/api-contract";
import images from "../../../e2e/fixtures/record-previews.json";
import { SavedVisualRecord } from "./SavedVisualRecord";

afterEach(cleanup);
it("switches frozen visuals with the app offline and keeps the saved selection intact", () => {
  const { webp: a, png: b } = images;
  const previews = [
    { label: "Proof A", image: a },
    { label: "Proof B", image: b, selected: true },
  ];
  const ref: AppReference = {
    format: "cove.app-context/1",
    instance: "id",
    release: "hash",
    publisher: "local",
    app: "poster",
    name: "Prints",
    version: "1",
    capturedAt: "",
    result: {
      items: [{ label: "Coffee Club", content: "Four inks", previews }],
    },
  };
  render(<SavedVisualRecord reference={ref} />);
  expect(screen.getByRole("img").getAttribute("src")).toBe(b);
  fireEvent.click(screen.getByRole("button", { name: "Proof A" }));
  expect(screen.getByRole("img").getAttribute("src")).toBe(a);
  expect(
    screen
      .getByRole("button", { name: "Proof B" })
      .getAttribute("aria-pressed"),
  ).toBe("false");
  expect(previews[1]!.selected).toBe(true);
  expect(
    screen.queryByRole("button", { name: "Open interactive view" }),
  ).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  expect(screen.getByText(/Four inks/)).toBeDefined();
});
