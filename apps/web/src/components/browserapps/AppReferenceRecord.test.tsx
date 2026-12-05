// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { AppReference } from "@cove/api-contract";
import { inlineSnapshot } from "@/lib/app-inline-snapshot";
import images from "../../../e2e/fixtures/record-previews.json";
import { AppReferenceRecord } from "./AppReferenceRecord";

it("shows local photo previews beside readable records and never loads a remote image", () => {
  const item = { label: "Night launch", content: "Amber ink", thumbnail: images.webp };
  const view = render(<AppReferenceRecord item={item} />);
  expect(screen.getByRole("img", { name: "Thumbnail for Night launch" }).getAttribute("src")).toBe(item.thumbnail);
  expect(view.container.textContent).toBe("Night launchAmber ink");
  view.rerender(<AppReferenceRecord item={{ ...item, thumbnail: "https://example.test/photo" }} />);
  expect(screen.queryByRole("img")).toBeNull();
});

it("projects a wrapped image only into matching historical Inkproof releases", () => {
  const data = images.png.split(",")[1]!;
  const item = { label: "A", content: "Palette", thumbnail: "data:image/png;base64," + data };
  const ref: AppReference = { format: "cove.app-context/1", publisher: "cove", app: "inkproof", version: "1.3.0",
    name: "Inkproof", release: "a".repeat(48), instance: "12345678-1234-1234-1234-123456789abc", capturedAt: "", result: { items: [item] } };
  expect(inlineSnapshot(ref)?.items?.[0]).toEqual({ label: "A", content: "Palette\nImage preview/1 (PNG)\n" + data.slice(0,72) + "\n" + data.slice(72) });
  expect(item.content).toBe("Palette");
  for (const other of [{ ...ref, version: "1.4.0" }, { ...ref, publisher: "other" }]) {
    expect(inlineSnapshot(other)).toBe(ref.result);
  }
});
