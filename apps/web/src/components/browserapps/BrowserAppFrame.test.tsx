// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { act, fireEvent, render, waitFor, cleanup } from "@testing-library/react";
import { createElement } from "react";
import * as client from "@/api/client";
import {
  BrowserAppFrame,
  actionInputDefaults,
  referenceText,
} from "./BrowserAppFrame";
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
  const fetchProfile = vi.spyOn(client, "request").mockResolvedValue({active_model_set: []});
  const app = {
    id: "test",
    generation: 1,
    releaseId: "release",
    name: "Notes",
    grants: ["ai.generate"],
    manifest: { entry: "index.html", capabilities: ["ai.generate"] },
  } as BrowserApp;
  const { container } = render(
    createElement(BrowserAppFrame, { app, attach: vi.fn() }),
  );
  const frame = container.querySelector("iframe")!;
  const response = vi.spyOn(frame.contentWindow!, "postMessage");
  window.dispatchEvent(
    new MessageEvent("message", {
      source: frame.contentWindow,
      origin: window.location.origin,
      data: {
        namespace: "cove-spike",
        type: "request",
        id: "model-check",
        method: "ai.generate",
        params: { prompt: "test" },
      },
    }),
  );
  await waitFor(() =>
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "model-check",
        error: "Choose a model in Chat or App settings before using AI",
      }),
      window.location.origin,
    ),
  );
  expect(fetchProfile.mock.calls.map(([path]) => path)).toEqual(["/api/settings"]);
  cleanup();
  vi.restoreAllMocks();
});

test("an authorized reference cannot attach after its App frame closes", async () => {
  const { browserApps } = await import("@/api/browser-apps");
  let authorize!: (value: unknown) => void;
  vi.spyOn(browserApps, "rpc").mockImplementation(
    () =>
      new Promise((resolve) => {
        authorize = resolve;
      }) as never,
  );
  const attach = vi.fn();
  const app = {
    id: "test",
    generation: 1,
    releaseId: "release",
    name: "Notes",
    grants: ["chat.attach"],
    manifest: { entry: "ui%20.html", capabilities: ["chat.attach"] },
  } as BrowserApp;
  const view = render(createElement(BrowserAppFrame, { app, attach }));
  const frame = view.container.querySelector("iframe")!;
  expect(frame.getAttribute("src")).toContain("ui%2520.html");
  window.dispatchEvent(
    new MessageEvent("message", {
      source: frame.contentWindow,
      origin: window.location.origin,
      data: {
        namespace: "cove-spike",
        type: "request",
        id: "handoff",
        method: "chat.addToDraft",
        params: { text: "Reference" },
      },
    }),
  );
  await waitFor(() => expect(authorize).toBeTypeOf("function"));
  view.unmount();
  authorize({ ok: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(attach).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

test("host rate limits repeated App dispatch and accepts requests in the next window", async () => {
  const { browserApps } = await import("@/api/browser-apps");
  const rpc = vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const app: BrowserApp = {id:"test", generation:1, revision:1, enabled:true, cloudEnabled:false, releaseId:"release", name:"Notes",grants:[], manifest:{format:"cove.browser-app/1",publisher:"test",app:"notes",name:"Notes",version:"1.0.0",entry:"index.html",capabilities:[]}};
  const view = render(createElement(BrowserAppFrame,{app,attach:vi.fn()}));
  const frame=view.container.querySelector("iframe")!;
  const reply=vi.spyOn(frame.contentWindow!,"postMessage");
  for(let i=0;i<65;i++) {
    window.dispatchEvent(new MessageEvent("message",{source:frame.contentWindow,origin:window.location.origin,data:{namespace:"cove-spike",type:"request",id:String(i),method:"sql.query",params:{statement:{sql:"SELECT 1"}}}}));
    await Promise.resolve();
  }
  expect(rpc).toHaveBeenCalledTimes(64);
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({id:"64",error:expect.stringContaining("rate exceeded")}),window.location.origin);
  now=1001;
  window.dispatchEvent(new MessageEvent("message",{source:frame.contentWindow,origin:window.location.origin,data:{namespace:"cove-spike",type:"request",id:"next",method:"sql.query",params:{statement:{sql:"SELECT 1"}}}}));
  await Promise.resolve();
  expect(rpc).toHaveBeenCalledTimes(65);
  cleanup();vi.restoreAllMocks();
});

test("inline snapshot frames deny data and model RPCs before contacting the service", async () => {
  const { browserApps } = await import("@/api/browser-apps");
  const rpc=vi.spyOn(browserApps,"rpc");
  const attach=vi.fn();
  const app={id:"copy",generation:1,releaseId:"release",name:"Notes",grants:["ai.generate","chat.attach"],manifest:{entry:"index.html",views:{inline:"inline.html"},capabilities:["ai.generate","chat.attach"]}} as BrowserApp;
  const {container}=render(createElement(BrowserAppFrame,{app,attach,surface:"inline"}));
  const frame=container.querySelector("iframe")!;
  expect(frame.src).toContain("/inline.html");
  const response=vi.spyOn(frame.contentWindow!,"postMessage");
  for(const method of ["sql.query","sql.execute","sql.migrate","ai.generate","chat.addToDraft"]) {
    window.dispatchEvent(new MessageEvent("message",{source:frame.contentWindow,origin:window.location.origin,data:{namespace:"cove-spike",type:"request",id:method,method,params:{}}}));
    await waitFor(()=>expect(response).toHaveBeenCalledWith(expect.objectContaining({id:method,error:expect.stringContaining("read-only")}),window.location.origin));
  }
  expect(rpc).not.toHaveBeenCalled();expect(attach).not.toHaveBeenCalled();
  cleanup();vi.restoreAllMocks();
});

test("early SDK readiness supplies data-theme and surface-specific capabilities", async () => {
  document.documentElement.dataset.theme = "dark";
  const app = {id:"copy",generation:1,releaseId:"release",name:"Notes",grants:[],manifest:{entry:"index.html",capabilities:[]}} as unknown as BrowserApp;
  const view=render(createElement(BrowserAppFrame,{app,attach:vi.fn(),surface:"inline",openPanel:vi.fn()}));
  const frame=view.container.querySelector("iframe")!;
  const send=vi.spyOn(frame.contentWindow!,"postMessage");
  window.dispatchEvent(new MessageEvent("message",{source:frame.contentWindow,origin:window.location.origin,data:{namespace:"cove-spike",type:"sdk-ready"}}));
  await waitFor(()=>expect(send).toHaveBeenCalledWith(expect.objectContaining({type:"theme",value:"dark"}),window.location.origin));
  const context=send.mock.calls.find(([data])=>data.type==="host-context")![0];
  expect(context.value.methods).toContain("ui.openPanel");
  expect(context.value.methods).not.toContain("sql.query");
  expect(context.value.readOnly).toBe(true);
  document.documentElement.dataset.theme="light";
  await waitFor(()=>expect(send).toHaveBeenCalledWith(expect.objectContaining({type:"theme",value:"light"}),window.location.origin));
  cleanup();delete document.documentElement.dataset.theme;vi.restoreAllMocks();
});

test("App document navigation cancels old host tools and preserves requests from the new document", async () => {
  const { browserApps } = await import("@/api/browser-apps");
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ ok: true });
  const activity = vi.spyOn(browserApps, "activity").mockResolvedValue({});
  const app: BrowserApp = {
    id: "copy", generation: 1, revision: 1, enabled: true, cloudEnabled: false,
    releaseId: "release", name: "Notes", grants: [],
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "notes",
      name: "Notes", version: "1.0.0", entry: "index.html", capabilities: [],
    },
  };
  const view = render(createElement(BrowserAppFrame, { app, attach: vi.fn() }));
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(source, "postMessage");
  const send = (data: Record<string, unknown>) => act(() => {
    window.dispatchEvent(new MessageEvent("message", {
      source, origin: window.location.origin, data: { namespace: "cove-spike", ...data },
    }));
  });
  const confirm = (documentId: string, title: string) => send({
    type: "request", id: title, documentId, method: "ui.confirm",
    params: { title, message: "Review the App request." },
  });
  try {
    send({ type: "sdk-ready", documentId: "old" });
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ type: "host-context", documentId: "old" }),
      window.location.origin,
    );
    send({ type: "loaded" });
    confirm("old", "Old request");
    await view.findByText("Old request");

    send({ type: "sdk-pagehide", documentId: "old" });
    expect(view.queryByRole("dialog")).toBeNull();
    send({ type: "sdk-ready", documentId: "new" });
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ type: "host-context", documentId: "new" }),
      window.location.origin,
    );
    send({ type: "sdk-error", kind: "resource_error" });
    expect(activity.mock.lastCall?.[3]).toBe("failed");
    confirm("new", "New request");
    await view.findByText("New request");
    expect(activity.mock.lastCall?.[3]).toBe("approval");
    send({ type: "loaded" });
    fireEvent.click(view.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ id: "New request", value: { confirmed: true } }),
      window.location.origin,
    ));
    expect(activity.mock.lastCall?.[3]).toBe("failed");
    expect(reply).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "response", id: "Old request" }),
      window.location.origin,
    );

    confirm("new", "Request before a page without SDK");
    await view.findByText("Request before a page without SDK");
    send({ type: "loaded" });
    expect(view.queryByRole("dialog")).toBeNull();
  } finally {
    cleanup();
    vi.restoreAllMocks();
  }
});

test("App startup timeout offers a reload and untrusted errors expose only categories", async () => {
  vi.useFakeTimers();
  const app={id:"copy",generation:1,releaseId:"release",name:"Notes",grants:[],manifest:{entry:"index.html",capabilities:[]}} as unknown as BrowserApp;
  const view=render(createElement(BrowserAppFrame,{app,attach:vi.fn()}));
  const {act,fireEvent}=await import("@testing-library/react");
  await act(async()=>vi.advanceTimersByTime(10001));
  expect(view.getByRole("alert").textContent).toContain("did not connect");
  fireEvent.click(view.getByText("Reload App"));
  const frame=view.container.querySelector("iframe")!;
  await act(async()=>window.dispatchEvent(new MessageEvent("message",{source:frame.contentWindow,origin:window.location.origin,data:{namespace:"cove-spike",type:"sdk-ready"}})));
  expect(view.queryByText(/did not connect/)).toBeNull();
  await act(async()=>window.dispatchEvent(new MessageEvent("message",{source:frame.contentWindow,origin:window.location.origin,data:{namespace:"cove-spike",type:"sdk-error",kind:"script_error",message:"PRIVATE_USER_DATA"}})));
  expect(view.getByRole("alert").textContent).toContain("script failed");
  expect(view.container.textContent).not.toContain("PRIVATE_USER_DATA");
  cleanup();vi.useRealTimers();vi.restoreAllMocks();
});


test("resource failures appear after SDK readiness without exposing the App URL", async () => {
  const app={id:"copy",generation:1,releaseId:"release",name:"Notes",grants:[],manifest:{entry:"index.html",capabilities:[]}} as unknown as BrowserApp;
  const view=render(createElement(BrowserAppFrame,{app,attach:vi.fn()}));
  const frame=view.container.querySelector("iframe")!;
  const {act}=await import("@testing-library/react");
  await act(async()=>{
    for(const data of [{type:"sdk-ready"},{type:"sdk-error",kind:"resource_error",url:"PRIVATE_RESOURCE_URL"}])
      window.dispatchEvent(new MessageEvent("message",{source:frame.contentWindow,origin:window.location.origin,data:{namespace:"cove-spike",...data}}));
  });
  expect(view.getByRole("alert").textContent).toContain("resource could not load");
  expect(view.container.textContent).not.toContain("PRIVATE_RESOURCE_URL");
  cleanup();vi.restoreAllMocks();
});

test.each([true, false])("external model approval belongs to the requesting document (follow Chat: %s)", async followChat => {
  const { browserApps } = await import("@/api/browser-apps");
  const expectedTarget = {provider_id: "external", model_id: "m1"};
  vi.spyOn(client, "request").mockImplementation(async path => path === "/api/settings"
    ? {active_model_set: [expectedTarget, {provider_id: "second", model_id: "m2"}]}
    : {name: "Test provider", endpoint: "https://model.example"});
  const rpc = vi.spyOn(browserApps, "rpc").mockResolvedValue({ state: "completed", result: "Done" });
  const app = {
    id: "copy", generation: 1, revision: 1, releaseId: "release", name: "Notes",
    grants: ["ai.generate"], cloudEnabled: true,
    ...(!followChat && {providerId: "external", modelId: "m1"}),
    manifest: { entry: "index.html", capabilities: ["ai.generate"] },
  } as BrowserApp;
  const view = render(createElement(BrowserAppFrame, { app, attach: vi.fn() }));
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const send = (data: Record<string, unknown>) => act(() => {
    window.dispatchEvent(new MessageEvent("message", {
      source, origin: window.location.origin, data: { namespace: "cove-spike", ...data },
    }));
  });
  const ask = (id: string) => send({ type: "request", id, documentId: id, method: "ai.generate", params: { prompt: "Review this prompt." } });
  try {
    send({ type: "sdk-ready", documentId: "first" });
    ask("first");
    await view.findByRole("dialog", { name: "Send prompt to Test provider?" });
    expect(rpc).not.toHaveBeenCalled();
    send({ type: "sdk-pagehide", documentId: "first" });
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    expect(rpc).not.toHaveBeenCalled();
    send({ type: "sdk-ready", documentId: "second" });
    ask("second");
    await view.findByRole("dialog", { name: "Send prompt to Test provider?" });
    view.rerender(createElement(BrowserAppFrame, { app, attach: vi.fn(), localOnly: true }));
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    expect(rpc).not.toHaveBeenCalled();
    view.rerender(createElement(BrowserAppFrame, { app, attach: vi.fn(), localOnly: false }));
    ask("second");
    fireEvent.click(await view.findByRole("button", { name: "Send prompt" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledExactlyOnceWith(app, "ai.generate",
      expect.objectContaining({ approved: true, expectedTarget, destination: "https://model.example", prompt: "Review this prompt." })));
  } finally {
    cleanup();
    vi.restoreAllMocks();
  }
});

test.each(["external", "cove-local"])("local-only model requests never open cloud review (%s)", async providerId => {
  const { browserApps } = await import("@/api/browser-apps");
  const target = { provider_id: providerId, model_id: "chat-model" };
  const request = vi.spyOn(client, "request").mockResolvedValue({ active_model_set: [target] });
  const rpc = vi.spyOn(browserApps, "rpc").mockResolvedValue({ state: "completed", result: "A line in the tavern" });
  const app = {
    id: "copy", generation: 1, revision: 1, releaseId: "release", name: "Notes",
    grants: ["ai.generate"], cloudEnabled: true,
    manifest: { entry: "index.html", capabilities: ["ai.generate"] },
  } as BrowserApp;
  const view = render(createElement(BrowserAppFrame, { app, attach: vi.fn() }));
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(source, "postMessage");
  const send = (data: Record<string, unknown>) => act(() => {
    window.dispatchEvent(new MessageEvent("message", {
      source, origin: window.location.origin, data: { namespace: "cove-spike", ...data },
    }));
  });
  const generate = (id: string, documentId?: string) => send({
    type: "request", id, documentId, method: "ai.generateLocal", params: { prompt: "Dialogue" },
  });
  try {
    send({ type: "sdk-ready", documentId: "previous" });
    send({ type: "sdk-ready", documentId: "current" });
    expect(request.mock.calls.map(([path]) => path)).toEqual(["/api/browser-apps/instances/copy/activity"]);
    request.mockClear();
    generate("missing-document");
    generate("previous-document", "previous");
    expect(request).not.toHaveBeenCalled();
    generate("local", "current");
    if (providerId === "external") {
      await waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({
        id: "local", error: "Choose a managed on-device model in Chat or App settings",
      }), window.location.origin));
      expect(rpc).not.toHaveBeenCalled();
    } else {
      await waitFor(() => expect(rpc).toHaveBeenCalledExactlyOnceWith(app, "ai.generateLocal", {
        id: expect.any(String), expectedTarget: target, prompt: "Dialogue",
      }));
    }
    expect(request.mock.calls.map(([path]) => path)).toEqual(["/api/settings"]);
    expect(view.queryByRole("dialog")).toBeNull();
  } finally {
    cleanup();
    vi.restoreAllMocks();
  }
});

test("a ready panel receives and clears a recovered text handoff in the same document", async () => {
  const app: BrowserApp = {
    id: "notes", releaseId: "release", generation: 1, revision: 1, name: "Notes",
    enabled: true, cloudEnabled: false, grants: [],
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "notes", name: "Notes",
      version: "1.0.0", capabilities: [], entry: "panel.html",
      views: { panel: "panel.html", accepts: ["text/plain"] },
    },
  };
  const initial = { app, surface: "panel" as const, attach: vi.fn() };
  const { container, rerender } = render(createElement(BrowserAppFrame, initial));
  const frame = container.querySelector("iframe")!;
  const send = vi.spyOn(frame.contentWindow!, "postMessage");
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", {
      source: frame.contentWindow, origin: window.location.origin,
      data: { namespace: "cove-spike", type: "sdk-ready", documentId: "notes-document" },
    }));
  });
  const handoff = { origin: "passage" as const, text: "The selected meeting notes." };
  send.mockClear();
  rerender(createElement(BrowserAppFrame, { ...initial, suggestedText: handoff }));
  expect(container.querySelector("iframe")).toBe(frame);
  expect(send).toHaveBeenCalledWith({
    namespace: "cove-spike", type: "host-context", documentId: "notes-document", value: { suggestedText: handoff },
  }, window.location.origin);
  send.mockClear();
  rerender(createElement(BrowserAppFrame, { ...initial, suggestedText: { ...handoff } }));
  expect(send).not.toHaveBeenCalled();
  rerender(createElement(BrowserAppFrame, initial));
  expect(send).toHaveBeenCalledWith({
    namespace: "cove-spike", type: "host-context", documentId: "notes-document", value: { suggestedText: undefined },
  }, window.location.origin);
  cleanup();
});

test.each(["ready first", "load first", "load without pagehide"])("navigation cannot replay a text handoff when the replacement is %s", (order) => {
  const app: BrowserApp = {
    id: "notes", releaseId: "release", generation: 1, revision: 1, name: "Notes",
    enabled: true, cloudEnabled: false, grants: ["chat.attach"],
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "notes", name: "Notes",
      version: "1.0.0", capabilities: ["chat.attach"], entry: "panel.html",
      views: { panel: "panel.html", accepts: ["text/plain"] },
    },
  };
  const initial = {
    app, surface: "panel" as const, attach: vi.fn(),
    updateReply: vi.fn(), onPanelReplaced: vi.fn(),
    suggestedText: { placement: "chat" as const, origin: "passage" as const, text: "The selected meeting notes." },
  };
  const view = render(createElement(BrowserAppFrame, initial));
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(source, "postMessage");
  const send = (data: Record<string, unknown>) => act(() => {
    window.dispatchEvent(new MessageEvent("message", {
      source, origin: window.location.origin, data: { namespace: "cove-spike", ...data },
    }));
  });
  try {
    send({ type: "loaded" });
    expect(reply).not.toHaveBeenCalled();
    send({ type: "sdk-ready", documentId: "recipient" });
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      type: "host-context", documentId: "recipient",
      value: expect.objectContaining({ suggestedText: initial.suggestedText, methods: expect.arrayContaining(["chat.updateReply"]) }),
    }), window.location.origin);
    reply.mockClear();

    const replacement = { type: "sdk-ready", documentId: "replacement" };
    if (order === "ready first") {
      send(replacement);
      send({ type: "loaded" });
    } else {
      if (order === "load first") send({ type: "sdk-pagehide", documentId: "recipient" });
      send({ type: "loaded" });
      send(replacement);
    }
    view.rerender(createElement(BrowserAppFrame, {
      ...initial, suggestedText: { ...initial.suggestedText, text: "A recovered passage." },
    }));
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      type: "host-context", documentId: "replacement",
    }), window.location.origin);
    expect(initial.onPanelReplaced).toHaveBeenCalledOnce();
    for (const [message] of reply.mock.calls) {
      if (message.value?.methods) expect(message.value.methods).not.toContain("chat.updateReply");
      if (message.type === "host-context") expect(message.value).not.toHaveProperty("suggestedText");
    }
  } finally {
    cleanup();
    vi.restoreAllMocks();
  }
});

test("the bridge accepts only its own container and releases duplicate and capacity guards after failure", async () => {
  const { browserApps } = await import("@/api/browser-apps");
  let reject!: (error: Error) => void;
  const pending = new Promise<unknown>((_, fail) => { reject = fail; });
  const rpc = vi.spyOn(browserApps, "rpc").mockReturnValue(pending);
  const app: BrowserApp = {
    id: "copy", generation: 1, revision: 1, releaseId: "release", name: "Notes", grants: [],
    enabled: true, cloudEnabled: false,
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "notes", version: "1.0.0",
      name: "Notes", entry: "index.html", capabilities: [],
    },
  };
  const view = render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(source, "postMessage");
  const send = (id: string, sender: Window = source, origin = window.location.origin, namespace = "cove-spike") =>
    window.dispatchEvent(new MessageEvent("message", {
      source: sender, origin, data: { namespace, type: "request", id, method: "sql.query", params: { statement: { sql: "SELECT 1" } } },
    }));
  try {
    send("foreign", window);
    send("wrong-origin", source, "null");
    send("wrong-namespace", source, window.location.origin, "other");
    send("x".repeat(81));
    expect(rpc).not.toHaveBeenCalled();
    for (let i = 0; i < 32; i++) send(String(i));
    send("0");
    send("overflow");
    expect(rpc).toHaveBeenCalledTimes(32);
    expect(reply).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "overflow", error: "Too many pending app requests" }), window.location.origin,
    );
    reject(Object.assign(new Error("Refresh"), { envelope: { error: { code: "refresh_required" } } }));
    await waitFor(() => expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ id: "0", error: "Refresh", code: "refresh_required" }), window.location.origin,
    ));
    rpc.mockResolvedValue({ rows: [] });
    send("0");
    await waitFor(() => expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ id: "0", value: { rows: [] } }), window.location.origin,
    ));
  } finally {
    cleanup();
    vi.restoreAllMocks();
  }
});

test("an app window without declared actions gives the whole width to the photo booth", () => {
  const app: BrowserApp = {
    id: "copy", generation: 1, revision: 1, enabled: true, cloudEnabled: false,
    releaseId: "release", name: "Booth", grants: ["camera.capture"],
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "booth", name: "Booth",
      version: "1.0.0", entry: "index.html", capabilities: ["camera.capture"],
    },
  };
  const view = render(<BrowserAppFrame app={app} actions attach={vi.fn()} />);
  expect(view.container.querySelector("iframe")).toBeTruthy();
  expect(view.container.querySelector(".browser-app-actions")).toBeNull();
  view.unmount();
});

test("collapsing actions and updating the copy preserve the frame and action input", () => {
  const app: BrowserApp = {
    id: "copy", generation: 1, revision: 1, releaseId: "release", name: "Notes", grants: [],
    enabled: true, cloudEnabled: false,
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "notes", version: "1.0.0",
      name: "Notes", entry: "index.html", capabilities: [],
      actions: [{ name: "find", description: "Find a note", inputSchema: { type: "object", properties: { query: { type: "string" } } } }],
    },
  };
  const frame = (open: boolean, revision: number) =>
    <BrowserAppFrame app={{ ...app, revision }} surface="panel" actions actionsOpen={open} attach={vi.fn()} />;
  const view = render(frame(true, 1));
  try {
    const original = view.container.querySelector("iframe");
    fireEvent.change(view.getByLabelText("query"), { target: { value: "saved search" } });
    view.rerender(frame(false, 1));
    expect(view.queryByLabelText("query")).toBeNull();
    view.rerender(frame(true, 2));
    expect(view.getByLabelText("query")).toHaveProperty("value", "saved search");
    expect(view.container.querySelector("iframe")).toBe(original);
  } finally {
    cleanup();
  }
});

test("a saved selection reaches the opening panel document once per activation", () => {
  const app = {id:"copy",generation:1,releaseId:"release",name:"Notes",grants:[],manifest:{entry:"index.html",capabilities:[]}} as unknown as BrowserApp;
  const props = { app, attach: vi.fn(), surface: "panel" as const };
  const selection = { text: "trial", snapshot: { text: "Saved" } };
  const handoff = (id: number) => ({ id, take: () => selection });
  const view = render(<BrowserAppFrame {...props} handoff={handoff(1)} />);
  const originalFrame = view.container.querySelector("iframe")!;
  const source = originalFrame.contentWindow!;
  const reply = vi.spyOn(source, "postMessage");
  const ready = (documentId: string, sender = source) => act(() => {
    window.dispatchEvent(new MessageEvent("message", {
      source: sender, origin: window.location.origin,
      data: { namespace: "cove-spike", type: "sdk-ready", documentId },
    }));
  });
  try {
    ready("first");
    ready("first");
    view.rerender(<BrowserAppFrame {...props} handoff={handoff(2)} />);
    const sent = reply.mock.calls.map(([message]) => message).filter(m => m.value?.handoff);
    expect(sent.map(m => m.value.handoff)).toEqual([{ id: 1, ...selection }, { id: 2, ...selection }]);
    expect(sent.every(m => m.documentId === "first")).toBe(true);
    reply.mockClear();
    ready("replacement");
    view.rerender(<BrowserAppFrame {...props} handoff={handoff(2)} />);
    expect(view.container.querySelector("iframe")).toBe(originalFrame);
    expect(reply.mock.calls.some(([message]) => message.value?.handoff)).toBe(false);

    const next = { id: 3, snapshot: { text: "Another saved selection" } };
    view.rerender(<BrowserAppFrame {...props} handoff={{ id: 3, take: () => ({ snapshot: next.snapshot }) }} />);
    const newFrame = view.container.querySelector("iframe")!;
    expect(newFrame).not.toBe(originalFrame);
    const fresh = newFrame.contentWindow!;
    const freshReply = vi.spyOn(fresh, "postMessage");
    ready("replacement");
    expect(freshReply).not.toHaveBeenCalled();
    ready("reopened", fresh);
    ready("reopened", fresh);
    const delivered = freshReply.mock.calls.map(([message]) => message)
      .filter(message => message.value?.handoff);
    expect(delivered).toEqual([
      expect.objectContaining({
        documentId: "reopened",
        value: expect.objectContaining({ handoff: next }),
      }),
    ]);
    expect(reply.mock.calls.some(([message]) => message.value?.handoff)).toBe(false);
  } finally {
    cleanup();
    vi.restoreAllMocks();
  }
});

test("only the active saved document can size its card and hand off a bounded draft", async () => {
  const openPanel = vi.fn(), setInlineHeight = vi.fn();
  const app = {id:"copy",generation:1,releaseId:"release",name:"Notes",grants:[],manifest:{entry:"index.html",capabilities:[]}} as unknown as BrowserApp;
  const snapshot = {format:"cove.app-context/1", instance:"copy",release:"release",name:"Notes", publisher:"example",app:"notes", version:"1.0.0",result:{text:"Saved"},capturedAt:"2026-12-14"} as const;
  const view = render(<BrowserAppFrame app={app} attach={vi.fn()} surface="inline" snapshot={snapshot} openPanel={openPanel} setInlineHeight={setInlineHeight} />);
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const activation = {isActive:false};
  const old = Object.getOwnPropertyDescriptor(navigator,"userActivation");
  Object.defineProperty(navigator,"userActivation",{configurable:true,value:activation});
  let id=0;
  const send = (data:Record<string,unknown>) => act(()=>{
    window.dispatchEvent(new MessageEvent("message",{source, origin:window.location.origin,
      data:{namespace:"cove-spike", documentId:"current",type:"request", id:String(++id), ...data}}));
  });
  try {
    send({type:"sdk-ready"});
    const draft = {method:"ui.openPanelWithDraft",params:{text:"draft"}};
    send(draft);
    const reply = vi.spyOn(source,"postMessage");
    activation.isActive=true;
    send({method:"ui.reviewContext"});
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({error:expect.stringContaining("context review")}),window.location.origin);
    reply.mockRestore();
    send({...draft,documentId:"expired"});
    send({...draft,params:{text:"\u00a3".repeat(2049)}});
    expect(openPanel).not.toHaveBeenCalled();
    send(draft);
    expect(openPanel).toHaveBeenCalledWith("draft");
    for(const height of [NaN,-10,271.5,999]) send({method:"ui.setInlineHeight",params:{height}});
    expect(setInlineHeight.mock.calls).toEqual([[120],[272],[600]]);
    send({type:"sdk-pagehide"});
    send(draft);
    expect(openPanel).toHaveBeenCalledTimes(1);
  } finally {
    if (old) Object.defineProperty(navigator,"userActivation",old);
    else Reflect.deleteProperty(navigator,"userActivation");
    cleanup();
  }
});

test.each(["page", "panel"] as const)("SDK context review on a %s follows the active document and current grant", async surface => {
  const { browserApps } = await import("@/api/browser-apps");
  vi.spyOn(browserApps, "activity").mockResolvedValue(undefined);
  const action = vi.spyOn(browserApps, "action");
  const app: BrowserApp = {
    id: "copy", generation: 1, revision: 1, releaseId: "release", name: "Notes",
    enabled: true, cloudEnabled: false, grants: ["chat.attach"],
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "notes", version: "1.0.0",
      name: "Notes", entry: "index.html", capabilities: ["chat.attach"],
      assistant: { guide: "guide.md", contextAction: "notes.list" },
    },
  };
  const attach = vi.fn();
  const frame = (copy: BrowserApp) =>
    <BrowserAppFrame app={copy} surface={surface} attach={attach} allowContextReview />;
  const view = render(frame(app));
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(source, "postMessage");
  const methods = () => reply.mock.calls.map(([message]) => message.value?.methods).filter(Boolean).at(-1);
  const activation = { isActive: false };
  const old = Object.getOwnPropertyDescriptor(navigator, "userActivation");
  Object.defineProperty(navigator, "userActivation", { configurable: true, value: activation });
  let id = 0;
  const send = (type: string, documentId?: string) => act(() => {
    window.dispatchEvent(new MessageEvent("message", {
      source, origin: window.location.origin,
      data: { namespace: "cove-spike", type, id: String(++id), documentId, method: "ui.reviewContext" },
    }));
  });
  try {
    send("sdk-ready", "first");
    expect(methods()).toContain("ui.reviewContext");
    send("request", "first");
    activation.isActive = true;
    send("request");
    send("request", "stale");
    expect(view.queryByRole("dialog")).toBeNull();
    send("request", "first");
    expect(await view.findByRole("dialog")).toBeTruthy();
    expect(action).not.toHaveBeenCalled();
    expect(attach).not.toHaveBeenCalled();

    view.rerender(frame({ ...app, revision: 2, grants: [] }));
    expect(view.queryByRole("dialog")).toBeNull();
    expect(methods()).not.toContain("ui.reviewContext");
    send("request", "first");
    view.rerender(frame({ ...app, revision: 3 }));
    expect(methods()).toContain("ui.reviewContext");
    expect(view.queryByRole("dialog")).toBeNull();
    send("request", "first");
    expect(await view.findByRole("dialog")).toBeTruthy();
    send("sdk-pagehide", "first");
    expect(view.queryByRole("dialog")).toBeNull();
  } finally {
    if (old) Object.defineProperty(navigator, "userActivation", old);
    else Reflect.deleteProperty(navigator, "userActivation");
    cleanup();
    vi.restoreAllMocks();
  }
});

test.each([
  { name: "receipt.add", chatRevision: undefined },
  { name: "chat.edit", chatRevision: 3 },
  { name: "chat.edit", chatRevision: 3, rollback: true },
])("reviewing $name checks permissions and expiry (rollback: $rollback)", async ({ name, chatRevision, rollback }) => {
  const { browserApps } = await import("@/api/browser-apps");
  vi.spyOn(browserApps, "activity").mockResolvedValue(undefined);
  const action = vi.spyOn(browserApps, "action").mockRejectedValue(new Error("Stop after validation"));
  const release = vi.spyOn(browserApps, "finishChatDispatch").mockResolvedValue(undefined);
  const deliver = vi.fn(() => true);
  if (rollback) {
    const now = performance.now();
    const clock = vi.spyOn(performance, "now").mockReturnValue(now);
    const wall = vi.spyOn(Date, "now").mockReturnValue(60000);
    action.mockImplementation(async () => {
      clock.mockReturnValue(now + 2050);
      wall.mockReturnValue(1000);
      return { dispatchId: "expired", windowMs: 2000 };
    });
  }
  const app: BrowserApp = {
    id: "copy", generation: 1, revision: 3, releaseId: "release", name: "Notes",
    enabled: true, cloudEnabled: false, grants: chatRevision ? ["chat.attach"] : [],
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "notes", version: "1.0.0",
      name: "Notes", entry: "index.html", capabilities: chatRevision ? ["chat.attach"] : [],
      actions: [{ name, description: "Test action", inputSchema: { type: "object", properties: {} } }],
    },
  };
  const view = render(<BrowserAppFrame app={app} surface="panel" attach={vi.fn()} reviewedAction={{
    name, chatRevision, selectionId: "publication", cancel: vi.fn(),
    start: invoke => { void invoke({}, deliver).catch(() => undefined); },
  }} />);
  try {
    const frame = view.container.querySelector("iframe")!;
    vi.spyOn(frame, "getClientRects").mockReturnValue({ length: 1 } as DOMRectList);
    act(() => {
      for (const type of ["sdk-ready", "registered"]) {
        window.dispatchEvent(new MessageEvent("message", {
          source: frame.contentWindow, origin: window.location.origin,
          data: { namespace: "cove-spike", type, documentId: "first", names: [name] },
        }));
      }
    });
    await waitFor(() => expect(action).toHaveBeenCalled());
    expect(action.mock.calls[0][2]).toStrictEqual(chatRevision ? { input: {}, chatRevision } : { input: {} });
    if (rollback) {
      await waitFor(() => expect(release).toHaveBeenCalledWith(app, "expired"));
      expect(deliver).not.toHaveBeenCalled();
    }
  } finally {
    cleanup();
    vi.restoreAllMocks();
  }
});
