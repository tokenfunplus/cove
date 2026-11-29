// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { render, waitFor, cleanup } from "@testing-library/react";
import { createElement } from "react";
import * as client from "@/api/client";
import { BrowserAppFrame, actionInputDefaults, referenceText } from "./BrowserAppFrame";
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

test("AI without a model reports an actionable error before fetching a provider", async () => {
  const fetchProfile = vi.spyOn(client, "request");
  const app = {
    id: "test", generation: 1, releaseId: "release", name: "Notes",
    grants: ["ai.generate"], manifest: { entry:"index.html", capabilities: ["ai.generate"] },
  } as BrowserApp;
  const { container } = render(createElement(BrowserAppFrame, { app, attach: vi.fn() }));
  const frame = container.querySelector("iframe")!;
  const response = vi.spyOn(frame.contentWindow!, "postMessage");
  window.dispatchEvent(new MessageEvent("message", {
    source: frame.contentWindow, origin: window.location.origin,
    data: { namespace: "cove-spike", type: "request", id: "model-check", method: "ai.generate", params: {prompt: "test"} },
  }));
  await waitFor(() => expect(response).toHaveBeenCalledWith(expect.objectContaining({
    id: "model-check", error: "Choose a model in App settings before using AI",
  }), window.location.origin));
  expect(fetchProfile).not.toHaveBeenCalled();
  cleanup(); vi.restoreAllMocks();
});

test("an authorized reference cannot attach after its App frame closes", async () => {
  const { browserApps } = await import("@/api/browser-apps");
  let authorize!: (value: unknown) => void;
  vi.spyOn(browserApps,"rpc").mockImplementation(()=>new Promise(resolve=>{authorize=resolve}) as never);
  const attach=vi.fn();
  const app={id:"test",generation:1,releaseId:"release",name:"Notes",grants:["chat.attach"],manifest:{entry:"ui%20.html",capabilities:["chat.attach"]}} as BrowserApp;
  const view=render(createElement(BrowserAppFrame,{app,attach}));
  const frame=view.container.querySelector("iframe")!;
  expect(frame.getAttribute("src")).toContain("ui%2520.html");
  window.dispatchEvent(new MessageEvent("message",{source:frame.contentWindow,origin:window.location.origin,data:{namespace:"cove-spike",type:"request",id:"handoff",method:"chat.addToDraft",params:{text:"Reference"}}}));
  await waitFor(()=>expect(authorize).toBeTypeOf("function"));
  view.unmount();
  authorize({ok:true});
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(attach).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});
