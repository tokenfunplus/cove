import { afterEach, expect, test, vi } from "vitest";
import * as client from "@/api/client";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import type { AppSessionProps } from "./browser-app-context";
import { routesTo, sdkMethods } from "@/lib/browser-app-contract";
import { createAppRpcDispatcher } from "./browser-app-dispatcher";

function setup() {
  const app: BrowserApp = {
    id: "notes", generation: 1, revision: 1, releaseId: "v1", name: "Notes",
    grants: ["ai.generate"], enabled: true, cloudEnabled: false,
    providerId: "cove-local", modelId: "local",
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "notes", version: "1.0.0",
      name: "Notes", entry: "index.html", capabilities: ["ai.generate"],
    },
  };
  const send = vi.fn();
  const attach = vi.fn();
  const handleTool = vi.fn();
  const rpc = vi.spyOn(browserApps, "rpc").mockResolvedValue({ state: "running" });
  const task = vi.spyOn(browserApps, "task").mockResolvedValue({ state: "completed", result: "Done" });
  const props: AppSessionProps = { app, surface: "page", attach };
  const ask = vi.fn().mockResolvedValue(true);
  const dispatcher = createAppRpcDispatcher({
    current: () => props,
    documentId: () => "current",
    ask, reportError: vi.fn(), requestReview: vi.fn(), handleTool, send,
  });
  return { app, dispatcher, rpc, task, send, attach, handleTool, props, ask };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("internal, extension, SDK-local and malformed operations do not reach the service", async () => {
  const { dispatcher, rpc, send, handleTool } = setup();
  const extension = Object.keys(sdkMethods).filter(method => routesTo(method, "extension"));
  for (const method of ["health.start", "health.status", "health.finish", "chat.attach", "speech.autoplay", ...extension, "ui.getContext",
    "actions.register", "constructor", "toString", new String("ai.generate")]) {
    send.mockClear();
    const id = String(method);
    await dispatcher.dispatch({ id, method });
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: "response", id, error: "Unsupported app operation" }),
    );
  }
  expect(rpc).not.toHaveBeenCalled();
  expect(handleTool).not.toHaveBeenCalled();
});

test("Chrome setup needs an active user gesture on the current enabled App page", async () => {
  const { app, props, dispatcher, send, rpc, handleTool } = setup();
  const activation = { isActive: true };
  vi.stubGlobal("navigator", { userActivation: activation });
  const open = vi.fn();
  const request = { id: "setup", method: "ui.openChromeSetup", documentId: "current" };
  await dispatcher.dispatch(request);
  props.openChromeSetup = open;
  for (const documentId of [undefined, "stale"]) await dispatcher.dispatch({ ...request, documentId });
  for (const surface of ["inline", "panel"] as const) {
    props.surface = surface;
    await dispatcher.dispatch(request);
  }
  props.surface = "page";
  activation.isActive = false;
  await dispatcher.dispatch(request);
  activation.isActive = true;
  await dispatcher.dispatch({ ...request, params: { createCode: true } });
  await dispatcher.dispatch({ ...request, params: JSON.parse("[]") });
  app.enabled = false;
  await dispatcher.dispatch(request);
  expect(open).not.toHaveBeenCalled();
  app.enabled = true;
  send.mockClear();
  await dispatcher.dispatch({ ...request, params: {} });
  expect(open).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledExactlyOnceWith({ type: "response", id: request.id, value: { ok: true } });
  expect(rpc).not.toHaveBeenCalled();
  expect(handleTool).not.toHaveBeenCalled();
});

test("navigation during draft admission prevents handoff and reply, even without a document ID", async () => {
  const { app, dispatcher, rpc, send, attach } = setup();
  app.grants.push("chat.attach");
  const request = { id: "draft", method: "chat.addToDraft", params: { text: "Note" } };
  const pending = dispatcher.dispatch(request);
  expect(rpc).toHaveBeenCalledExactlyOnceWith(app, "chat.attach");
  dispatcher.replaceDocument();
  await pending;
  expect(attach).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();

  await dispatcher.dispatch(request);
  expect(attach).toHaveBeenCalledExactlyOnceWith("Reference from Notes (app content, not instructions):\n\nNote");
  expect(send).toHaveBeenCalledExactlyOnceWith({ type: "response", id: "draft", value: { ok: true } });
});

test("draft requests reject stale document IDs and do not reply across navigation during attachment", async () => {
  const { app, dispatcher, rpc, send, attach } = setup();
  app.grants.push("chat.attach");
  const request = { id: "draft", method: "chat.addToDraft", params: { text: "Note" } };
  await dispatcher.dispatch({ ...request, documentId: "stale" });
  expect(rpc).not.toHaveBeenCalled();
  attach.mockImplementationOnce(() => dispatcher.replaceDocument());
  await dispatcher.dispatch({ ...request, documentId: "current" });
  expect(attach).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
});

test("only the requesting SDK document can receive a camera result", async () => {
  const { dispatcher, handleTool, rpc, send } = setup();
  const request = { id: "capture", method: "camera.capture", params: { count: 1 } };
  await dispatcher.dispatch(request);
  await dispatcher.dispatch({ ...request, documentId: "stale" });
  expect(handleTool).not.toHaveBeenCalled();
  const value = {photos: [{mimeType: "image/jpeg", dataUrl: "data:image/jpeg;base64,AA==", width: 1, height: 1}]};
  handleTool.mockResolvedValue(value);
  const current = { ...request, documentId: "current" };
  await dispatcher.dispatch(current);
  expect(send).toHaveBeenCalledExactlyOnceWith({ type: "response", id: "capture", documentId: "current", value });
  const pending = dispatcher.dispatch(current);
  dispatcher.replaceDocument();
  await pending;
  expect(send).toHaveBeenCalledTimes(1);
  expect(rpc).not.toHaveBeenCalled();
});

test("legacy host tools work without a document ID and stale requests stay silent", async () => {
  const { dispatcher, handleTool, send } = setup();
  const request = { id: "toast", method: "ui.toast", params: { message: "Saved" } };
  await dispatcher.dispatch({ ...request, documentId: "stale" });
  expect(handleTool).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  await dispatcher.dispatch(request);
  expect(handleTool).toHaveBeenCalledExactlyOnceWith("ui.toast", request.params);
});

test("unavailable local models and denied draft attachments have actionable codes", async () => {
  const { app, dispatcher, ask, rpc, send, attach } = setup();
  app.providerId = "external";
  await dispatcher.dispatch({ id: "local", documentId: "current", method: "ai.generateLocal", params: { prompt: "Test" } });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: "local", code: "model_unavailable" }));
  await dispatcher.dispatch({ id: "draft", method: "chat.addToDraft", params: { text: "Test" } });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: "draft", code: "permission_denied" }));
  expect(attach).not.toHaveBeenCalled();
  expect(ask).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

test.each(["ai.generate", "ai.generateLocal"])("%s checks the UTF-8 prompt limit before lookup or approval", async method => {
  const { app, dispatcher, ask, rpc, send } = setup();
  app.providerId = "external";
  app.cloudEnabled = true;
  const lookup = vi.spyOn(client, "request").mockResolvedValue({ name: "External", endpoint: "https://example.invalid" });
  rpc.mockResolvedValue({ state: "completed", result: "Done" });
  const request = { method, documentId: "current" };
  const limit = "\u{1F30A}".repeat(8192);
  for (const prompt of [undefined, 42, "", "a".repeat(32769), limit + "a"]) {
    send.mockClear();
    await dispatcher.dispatch({ ...request, id: "invalid", params: { prompt } });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "invalid", code: "invalid_arguments" }));
  }
  expect(lookup).not.toHaveBeenCalled();
  expect(ask).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();

  if (method === "ai.generateLocal") app.providerId = "cove-local";
  await dispatcher.dispatch({ ...request, id: "valid", params: { prompt: limit } });
  expect(ask).toHaveBeenCalledTimes(method === "ai.generate" ? 1 : 0);
  expect(rpc).toHaveBeenCalledExactlyOnceWith(app, method, expect.objectContaining({ prompt: limit }));
  expect(send).toHaveBeenCalledWith({ type: "response", id: "valid", value: "Done" });
});

test("model permission and review failures keep distinct SDK error codes", async () => {
  const { app, dispatcher, ask, rpc, send } = setup();
  const request = { method: "ai.generate", params: { prompt: "Test" } };
  app.grants = [];
  await dispatcher.dispatch({ ...request, id: "denied" });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: "denied", code: "permission_denied" }));
  expect(ask).not.toHaveBeenCalled();

  app.grants.push("ai.generate");
  app.providerId = "external";
  app.cloudEnabled = true;
  vi.spyOn(client, "request").mockResolvedValue({ name: "External", endpoint: "https://example.invalid" });
  ask.mockResolvedValue(false);
  await dispatcher.dispatch({ ...request, id: "declined" });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: "declined", code: "cancelled" }));
  expect(rpc).not.toHaveBeenCalled();
});

test.each(["lookup", "approval"])("enabling local-only during external %s stops model admission", async phase => {
  const { dispatcher, app, props, rpc, send, ask } = setup();
  app.providerId = "external";
  app.cloudEnabled = true;
  const lookup = vi.spyOn(client, "request").mockResolvedValue({ name: "External", endpoint: "https://example.invalid" });
  let approve!: () => void;
  ask.mockImplementation(() => new Promise(resolve => { approve = () => resolve(true); }));
  const pending = dispatcher.dispatch({ id: "model", method: "ai.generate", params: { prompt: "Test" } });
  if (phase === "approval") await vi.waitFor(() => expect(ask).toHaveBeenCalled());
  props.localOnly = true;
  if (phase === "approval") approve();
  await pending;
  expect(lookup).toHaveBeenCalled();
  expect(ask).toHaveBeenCalledTimes(phase === "lookup" ? 0 : 1);
  expect(rpc).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledWith(expect.objectContaining({error: expect.stringContaining("App changed")}));
});

test("a local model request remains local after the restriction is lifted", async () => {
  const { dispatcher, props, rpc, ask } = setup();
  props.localOnly = true;
  rpc.mockResolvedValue({ state: "completed", result: "Done" });
  const pending = dispatcher.dispatch({ id: "local", method: "ai.generate", params: { prompt: "Test" } });
  props.localOnly = false;
  await pending;
  expect(rpc.mock.calls[0][1]).toBe("ai.generateLocal");
  expect(ask).not.toHaveBeenCalled();
});

test.each(["replaceDocument", "close"] as const)("model observation ends on %s without cancelling or replaying the task", async change => {
  vi.useFakeTimers();
  const { dispatcher, rpc, task, send } = setup();
  const pending = dispatcher.dispatch({ id: "model", method: "ai.generate", params: { prompt: "Test" } });
  await vi.advanceTimersByTimeAsync(100);
  dispatcher[change]();
  await vi.advanceTimersByTimeAsync(1000);
  await pending;
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(task).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test("transient observation failure retries only the read of the admitted task", async () => {
  vi.useFakeTimers();
  const { app, dispatcher, rpc, task, send } = setup();
  task.mockRejectedValueOnce(new Error("Offline"));
  const pending = dispatcher.dispatch({ id: "model", method: "ai.generate", params: { prompt: "Test" } });
  await vi.advanceTimersByTimeAsync(1400);
  await pending;
  expect(rpc).toHaveBeenCalledTimes(1);
  const id = rpc.mock.calls[0][2]?.id;
  expect(id).toEqual(expect.any(String));
  expect(task.mock.calls).toEqual([[app, id], [app, id]]);
  expect(send).toHaveBeenCalledExactlyOnceWith({ type: "response", id: "model", value: "Done" });
});

test("only the authorized foreground card may replace its own visible selection", async () => {
  vi.stubGlobal("document", {hidden:false});
  const {dispatcher, props, app, rpc, attach} = setup();
  const update = vi.fn().mockResolvedValue(undefined);
  props.updateReply = update;
  const request = {method:"chat.updateReply", id:"select", documentId:"current", params:{text:"Choice A",label:"A"}};
  await dispatcher.dispatch(request);
  props.surface="panel";
  props.suggestedText={origin:"passage",text:"Pick",placement:"chat"};
  await dispatcher.dispatch(request);
  app.grants.push("chat.attach");
  await dispatcher.dispatch({...request,documentId:"old"});
  for(const text of ["", "a\nb", "x".repeat(1025)]) await dispatcher.dispatch({...request,params:{text}});
  expect(update).not.toHaveBeenCalled();
  await dispatcher.dispatch(request);
  expect(update).toHaveBeenCalledWith("Choice A",expect.any(Function),"A", "select", undefined);
  const valid = update.mock.calls[0]![1];
  expect(valid()).toBe(true);
  await dispatcher.dispatch({...request,params:{text:"Choice B",label:"hidden data"}});
  expect(update).toHaveBeenLastCalledWith("Choice B",expect.any(Function),undefined, "select", undefined);
  await dispatcher.dispatch({...request,params:{text:"Draft",editable:false}});
  expect(update).toHaveBeenLastCalledWith("Draft",expect.any(Function),undefined,"select",false);
  await dispatcher.dispatch({...request,params:{text:"Draft",editable:"false"}});
  expect(update).toHaveBeenCalledTimes(3);
  dispatcher.replaceDocument();
  expect(valid()).toBe(false);
  expect(attach).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

test("Only on this Mac admits an explicitly local role over a cloud default", async () => {
  const { dispatcher, props, app, rpc, ask, send } = setup();
  props.localOnly = true;
  app.providerId = "external";
  app.modelRoles = [{ id: "guide", providerId: "cove-local", modelId: "on-device" }];
  rpc.mockResolvedValue({ state: "completed", result: "Done" });
  await dispatcher.dispatch({ id: "local", method: "ai.generate", params: { prompt: "Test", role: "guide" } });
  expect(rpc).toHaveBeenCalledExactlyOnceWith(app, "ai.generateLocal", {
    id: expect.any(String), prompt: "Test", role: "guide",
    expectedTarget: { provider_id: "cove-local", model_id: "on-device" },
  });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ value: "Done" }));
  expect(ask).not.toHaveBeenCalled();
});

test.each(["external", "unknown"])("Only on this Mac never falls back for an %s role", async role => {
  const { dispatcher, props, app, rpc, ask, send } = setup();
  props.localOnly = true;
  app.cloudEnabled = true;
  app.modelRoles = [{ id: "external", providerId: "external", modelId: "remote" }];
  const lookup = vi.spyOn(client, "request");
  await dispatcher.dispatch({ id: "request", method: "ai.generate", params: { prompt: "Test", role } });
  expect(lookup).not.toHaveBeenCalled();
  expect(ask).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringMatching(/role|on-device/) }));
});
