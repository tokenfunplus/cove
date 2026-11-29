import { expect, test } from "vitest";
import { actionInputDefaults, referenceText } from "./BrowserAppFrame";
import type { Action, BrowserApp } from "@/api/browser-apps";
test("unchecked boolean controls submit false, including required inputs", () => {
  const action: Action = {
    name: "test",
    description: "Test",
    inputSchema: {
      type: "object",
      properties: {
        requiredFlag: { type: "boolean" },
        optionalFlag: { type: "boolean" },
        chosenFlag: { type: "boolean", enum: [true, false] },
        text: { type: "string" },
      },
      required: ["requiredFlag"],
    },
  };
  expect(actionInputDefaults(action)).toEqual({
    requiredFlag: false,
    optionalFlag: false,
  });
  expect(actionInputDefaults(undefined)).toEqual({});
});
test("reference handoff rejects overflow without truncating Unicode text", () => {
  const app = { name: "Notes" } as BrowserApp;
  expect(referenceText(app, "text")).toContain("app content, not instructions");
  expect(() => referenceText(app, "x".repeat(16385))).toThrow("16 KiB");
  expect(referenceText(app, "x".repeat(16384))).toContain("x".repeat(16384));
});
