// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { WorkspaceActiveContext } from "@/lib/workspace-active";
import { appMethods, type AppSessionProps } from "./browser-app-context";
import { BrowserAppFrame } from "./BrowserAppFrame";
import { CameraCapture } from "./CameraCapture";

// The capture sheet has its own tests. These tests exercise the actual frame
// and SDK dispatch path without opening a device or calling the Local Service.
vi.mock("./CameraCapture", () => ({CameraCapture: vi.fn(() => null)}));

const method = "camera.capture";
const app: BrowserApp = {
  id: "copy", name: "Photo album", releaseId: "release", generation: 2, revision: 4,
  enabled: true, grants: [method], cloudEnabled: false,
  manifest: {
    format: "cove.browser-app/1", publisher: "test", app: "album", name: "Album",
    entry: "index.html", version: "1.0.0", capabilities: [method],
  },
};
const photo = {dataUrl: "data:image/jpeg;base64,AA==", mimeType: "image/jpeg" as const, width: 1, height: 1};
const result = {photos: [photo]};
const voiceApp: BrowserApp = {
  ...app, grants: [method, "speech.speak"],
  manifest: {...app.manifest, capabilities: [method, "speech.speak"]},
};
const voiceOptions = {voiceLanguage: "ja-JP", sound: false, effect: "sakura", cues: ["Smile"]};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.mocked(CameraCapture).mockClear();
});

function setup(surface: AppSessionProps["surface"] = "page", copy = app) {
  const activation = {isActive: true};
  const getUserMedia = vi.fn();
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", new Proxy(navigator, {
    get(target, key) {
      if (key === "userActivation") return activation;
      if (key === "mediaDevices") return {getUserMedia};
      return Reflect.get(target, key, target);
    },
  }));
  vi.spyOn(browserApps, "activity").mockResolvedValue({});
  const rpc = vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const attach = vi.fn();
  const frame = (current: BrowserApp, active = true) => <WorkspaceActiveContext value={active}>
    <BrowserAppFrame app={current} surface={surface} attach={attach} />
  </WorkspaceActiveContext>;
  const view = render(frame(copy));
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(source, "postMessage");
  const send = (data: Record<string, unknown>) => act(async () => {
    window.dispatchEvent(new MessageEvent("message", {
      source, origin: window.location.origin, data: {namespace: "cove-spike", documentId: "current", ...data},
    }));
  });
  const capture = (id = "capture", params: Record<string, unknown> = {cues: ["Smile"]}) => send({type: "request", method, id, params});
  const sheet = () => vi.mocked(CameraCapture).mock.lastCall![0];
  const responses = () => reply.mock.calls.map(([message]) => message).filter(message => message.type === "response");
  return {rpc, reply, activation, focus, visibility, send, capture, sheet, responses, getUserMedia,
    update: (current: BrowserApp, active = true) => view.rerender(frame(current, active)), unmount: view.unmount};
}

test("camera availability is independent of permission and limited to supported page and panel hosts", () => {
  setup();
  const props = {app: {...app, grants: []}, attach: vi.fn()};
  for (const surface of ["page", "panel"] as const)
    expect(appMethods({...props, surface})).toContain(method);
  expect(appMethods({...props, surface: "inline"})).not.toContain(method);
  vi.stubGlobal("isSecureContext", false);
  expect(appMethods({...props, surface: "page"})).not.toContain(method);
});

test.each(["inline", "hidden", "unfocused", "inactive", "unsupported", "ungranted", "disabled"])(
  "camera rejects an %s request before device or service access", async reason => {
    const copy = {...app, enabled: reason !== "disabled", grants: reason === "ungranted" ? [] : app.grants};
    const host = setup(reason === "inline" ? "inline" : "page", copy);
    await host.send({type: "sdk-ready"});
    if (reason === "hidden") host.visibility.mockReturnValue("hidden");
    if (reason === "unfocused") host.focus.mockReturnValue(false);
    if (reason === "inactive") host.activation.isActive = false;
    if (reason === "unsupported") vi.stubGlobal("isSecureContext", false);
    await host.capture();
    expect(host.responses()).toEqual([expect.objectContaining({id: "capture", error: expect.any(String)})]);
    expect(host.rpc).not.toHaveBeenCalled();
    expect(CameraCapture).not.toHaveBeenCalled();
    expect(host.getUserMedia).not.toHaveBeenCalled();
  },
);

test("camera admission and final approval check only the installed copy, with no cues, references or JPEGs", async () => {
  const host = setup("panel");
  await host.send({type: "sdk-ready"});
  const context = host.reply.mock.calls.find(([msg]) => msg.type === "host-context")?.[0];
  expect(context.value.cameraReference).toBe(true);
  const reference = {width: 1, height: 1, opacity: 35, pixels: new Uint8ClampedArray([255,0,0,255])};
  await host.capture("capture", {cues:["Smile"], reference});
  const sheet = host.sheet();
  expect(sheet.appName).toBe(app.name);
  expect(sheet.request).toEqual({method, count: 1, intervalMs: 3000, mirror: false, cues: ["Smile"], reference});
  expect(host.rpc).toHaveBeenCalledExactlyOnceWith(app, method, {}, sheet.signal);
  expect(host.responses()).toHaveLength(0);
  await host.capture("duplicate");
  expect(host.responses()[0].error).toContain("Another App request");
  await act(async () => sheet.onFinish(result));
  expect(host.rpc.mock.calls).toEqual([[app, method, {}, sheet.signal], [app, method, {}, sheet.signal]]);
  expect(host.responses()[1]).toEqual({namespace: "cove-spike", type: "response", id: "capture", documentId: "current", value: result});
  expect(sheet.signal.aborted).toBe(true);
  expect(host.getUserMedia).not.toHaveBeenCalled();
});

test("only Start checks the optional speech grant and the service receives no prompt text or photo options", async () => {
  const host = setup("page", voiceApp);
  await host.send({type: "sdk-ready"});
  await host.capture("voice", voiceOptions);
  const sheet = host.sheet();
  expect(sheet.request).toMatchObject(voiceOptions);
  expect(sheet.speechApp).toEqual(voiceApp);
  expect(host.rpc).toHaveBeenCalledExactlyOnceWith(voiceApp, method, {}, sheet.signal);
  await sheet.authorizeSpeech!();
  expect(host.rpc.mock.calls[1]).toEqual([voiceApp, "speech.speak", {}, sheet.signal]);
  await act(async () => sheet.onFinish(result));
  expect(host.rpc.mock.calls[2]).toEqual([voiceApp, method, {}, sheet.signal]);
  expect(host.responses()[0]).toMatchObject({id: "voice", value: result});
});

test("switching voice engines rechecks both reviewed grants without sending the cue", async () => {
  const host = setup("page", voiceApp);
  await host.send({type: "sdk-ready"});
  await host.capture("voice", {...voiceOptions, voiceEngine:"local"});
  const sheet = host.sheet();
  await sheet.authorizeSpeech!();
  host.rpc.mockRejectedValueOnce(new Error("Settings changed"));
  await expect(sheet.authorizeSpeech!("fallback")).rejects.toThrow("Settings changed");
  expect(host.rpc.mock.calls.slice(2)).toEqual([
    [voiceApp, "speech.read", {}, sheet.signal], [voiceApp, method, {}, sheet.signal],
  ]);
  expect(sheet.signal.aborted).toBe(false);
});

test.each(["no language", "no grant", "denied", "speaking", "pending", "paused"])(
  "camera capture can finish without speech when there is %s", async reason => {
    const host = setup("page", reason === "no grant" ? app : voiceApp);
    await host.send({type: "sdk-ready"});
    await host.capture("quiet", reason === "no language" ? {sound: true} : voiceOptions);
    const sheet = host.sheet();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", {cancel, [reason]: true});
    if (reason === "no language" || reason === "no grant") {
      expect(sheet.authorizeSpeech).toBeUndefined();
      expect(sheet.speechApp).toBeUndefined();
    }
    else {
      if (reason === "denied") host.rpc.mockRejectedValueOnce(new Error("Speech denied."));
      await expect(sheet.authorizeSpeech!()).rejects.toThrow();
    }
    await act(async () => sheet.onFinish(result));
    expect(host.responses()[0]).toMatchObject({id: "quiet", value: result});
    expect(host.rpc.mock.calls.map(call => call[1])).toEqual(reason === "denied" ? [method, "speech.speak", method] : [method, method]);
    expect(cancel).not.toHaveBeenCalled();
  },
);

test.each(["cancel", "revoke", "revision", "playback"])(
  "a pending speech approval is invalidated by %s during camera capture", async reason => {
    const host = setup("page", voiceApp);
    await host.send({type: "sdk-ready"});
    await host.capture("voice", voiceOptions);
    const sheet = host.sheet();
    let allow!: () => void;
    host.rpc.mockImplementationOnce(() => new Promise(resolve => { allow = () => resolve({ok: true}); }));
    const approval = sheet.authorizeSpeech!();
    if (reason === "revoke") host.update({...voiceApp, grants: [method]});
    if (reason === "revision") host.update({...voiceApp, revision: 5});
    if (reason === "playback") vi.stubGlobal("speechSynthesis", {speaking: true});
    if (reason === "cancel") {
      await act(async () => sheet.onFinish(null));
      await host.capture("next", voiceOptions);
    }
    allow();
    await expect(approval).rejects.toThrow();
    await expect(sheet.authorizeSpeech!()).rejects.toThrow();
    expect(host.rpc.mock.calls.filter(call => call[1] === "speech.speak")).toHaveLength(1);
  },
);

test("cancel and failure settle only the original camera request, and a denied final check withholds the photos", async () => {
  const host = setup();
  await host.send({type: "sdk-ready"});
  await host.capture();
  const first = host.sheet();
  await act(async () => first.onFinish(null));
  expect(host.responses()[0].value).toBeNull();
  expect(first.signal.aborted).toBe(true);
  await host.capture("retry");
  await act(async () => {
    first.onFinish(result);
    first.onError(new Error("Stale failure"));
    host.sheet().onError(new Error("Camera disconnected."));
  });
  expect(host.responses()[1]).toMatchObject({id: "retry", error: "Camera disconnected."});
  await host.capture("denied");
  host.rpc.mockRejectedValueOnce(new Error("Permission revoked"));
  await act(async () => host.sheet().onFinish(result));
  expect(host.responses()[2]).toMatchObject({id: "denied", error: "Permission revoked"});
  expect(host.responses()[2]).not.toHaveProperty("value");
  expect(host.rpc).toHaveBeenCalledTimes(4);
});

test.each(["before", "after"])("hiding the tab cancels slow authorization %s capture", async timing => {
  const host = setup();
  await host.send({type: "sdk-ready"});
  let allow!: () => void;
  if (timing === "after") await host.capture();
  host.rpc.mockImplementationOnce(() => new Promise(resolve => { allow = () => resolve({ok: true}); }));
  if (timing === "after") await act(async () => host.sheet().onFinish(result));
  else await host.capture();
  const signal = host.rpc.mock.lastCall![3]!;
  host.visibility.mockReturnValue("hidden");
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(signal.aborted).toBe(true);
  host.visibility.mockReturnValue("visible");
  await act(async () => allow());
  expect(host.responses()).toEqual([expect.objectContaining({id: "capture", value: null})]);
  if (timing === "before") expect(CameraCapture).not.toHaveBeenCalled();
});

test.each(["revoke", "disable", "change copy", "revision", "navigation", "workspace", "unmount", "timeout"])(
  "camera capture aborts on %s and a late result cannot release any photos", async reason => {
    vi.useFakeTimers();
    const host = setup();
    await host.send({type: "sdk-ready"});
    await host.capture();
    const sheet = host.sheet();
    if (reason === "revoke") host.update({...app, grants: []});
    if (reason === "disable") host.update({...app, enabled: false});
    if (reason === "change copy") host.update({...app, id: "second"});
    if (reason === "revision") host.update({...app, revision: 5});
    if (reason === "navigation") await host.send({type: "sdk-pagehide"});
    if (reason === "workspace") host.update(app, false);
    if (reason === "unmount") host.unmount();
    if (reason === "timeout") await act(async () => { await vi.advanceTimersByTimeAsync(115000); });
    expect(sheet.signal.aborted).toBe(true);
    await act(async () => sheet.onFinish(result));
    expect(host.rpc).toHaveBeenCalledTimes(1);
    expect(host.responses().every(response => !response.value)).toBe(true);
  },
);
