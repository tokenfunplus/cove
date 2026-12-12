import { afterEach, expect, test, vi } from "vitest";
import { browserApps } from "./browser-apps";
import * as client from "./client";

afterEach(() => vi.restoreAllMocks());
test("later inventory batches compete with the first by semantic distance", async () => {
  const panels = Array.from({length:50}, (_, i) => ["Example " + i]);
  const request = vi.spyOn(client, "request").mockImplementation(async (_, init) => {
    const {panels: batch} = JSON.parse(String(init?.body));
    expect(batch.length).toBeLessThanOrEqual(24);
    if (batch[0][0] === "Example 0") return [{panel:0, distance:0.9}];
    if (batch[0][0] === "Example 48") return [{panel:1, distance:0.5}];
    return [];
  });
  expect(await browserApps.suggestPanels("My request",panels)).toEqual([49]);
  expect(request).toHaveBeenCalledTimes(3);
});
