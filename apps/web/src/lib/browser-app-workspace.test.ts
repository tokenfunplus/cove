// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest";
import type { BrowserApp } from "@/api/browser-apps";
import {
  appPath,
  readAppRoute,
  mentionAt,
  findApps,
  readAppPreferences,
  saveAppPreferences,
} from "./browser-app-workspace";

afterEach(() => localStorage.clear());
const first = "11111111-1111-4111-8111-111111111111";
test("instance addresses accept only local copy IDs", () => {
  expect(readAppRoute(appPath(first))).toEqual({ id: first });
  expect(readAppRoute("/apps")).toEqual({});
  for (const path of [
    "/apps/../../",
    "/apps/https://example.test",
    "/apps/" + first + "/code",
  ])
    expect(readAppRoute(path)).toEqual({ invalid: true });
  expect(() => appPath("//example.test")).toThrow();
});
test("mentions respect cursor positions and do not capture email addresses", () => {
  expect(mentionAt("Ask @notes after", 10)).toEqual({
    start: 4,
    end: 10,
    query: "notes",
  });
  expect(mentionAt("@", 1)?.query).toBe("");
  expect(mentionAt("user@example.test", 17)).toBeUndefined();
  expect(mentionAt("@notes after", 12)).toBeUndefined();
});
test("installed-copy search preserves distinct copies and filters disabled apps", () => {
  const apps = ["Work notes", "Personal notes", "Hidden notes"].map(
    (name, i) => ({
      id: String(i),
      name,
      enabled: i !== 2,
      manifest: { name: "Notes", publisher: "author" },
    }),
  ) as BrowserApp[];
  expect(findApps(apps, "notes", ["1"]).map((app) => app.name)).toEqual([
    "Personal notes",
    "Work notes",
  ]);
  expect(findApps(apps, "work").map((app) => app.id)).toEqual(["0"]);
});
test("presentation storage keeps bounded copy IDs only and tolerates malformed data", () => {
  localStorage.setItem(
    "cove.app-workspace.v1",
    '{"pinned":["private text",null]}',
  );
  expect(readAppPreferences()).toEqual({ pinned: [], recent: [] });
  saveAppPreferences({ pinned: [first], recent: [first] });
  expect(readAppPreferences().pinned).toEqual([first]);
  localStorage.setItem("cove.app-workspace.v1", "broken");
  expect(readAppPreferences().recent).toEqual([]);
});
