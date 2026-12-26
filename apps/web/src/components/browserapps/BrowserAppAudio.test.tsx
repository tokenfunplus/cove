// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { BrowserAppFrame } from "./BrowserAppFrame";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// One mono sample at 8 kHz in a canonical PCM16 WAV file.
const bytes = Uint8Array.from(atob("UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAADAA=="), c => c.charCodeAt(0)).buffer;
const audio = {name: "take.wav", bytes};
const file = {name: audio.name, size: bytes.byteLength, arrayBuffer: async () => bytes};

function setup(surface: "page" | "panel" | "inline" = "page", grants = ["audio.open", "files.save"], action?: string) {
  const app = {id: "audio", generation: 1, revision: 2, enabled: true, releaseId: "v1", name: "Recorder",
    grants, manifest: {entry: "index.html", capabilities: ["audio.open", "files.save"],
      actions: action ? [{name: action, description: "Edit a recording", inputSchema: {type: "object", properties: {}}}] : []}} as BrowserApp;
  const authorize = vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const view = render(<BrowserAppFrame app={app} attach={vi.fn()} surface={surface} actions={!!action} />);
  const frame = view.container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(frame, "postMessage");
  function emit(event: object) {
    act(() => window.dispatchEvent(new MessageEvent("message", {source: frame, origin: window.location.origin,
      data: {namespace: "cove-spike", documentId: "current", ...event}})));
  }
  emit({type: "sdk-ready"});
  function request(method: string, params = {}) {
    emit({type: "request", id: method, method, params});
  }
  function expectReply(id: string, result: object) {
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({type: "response", documentId: "current", id, ...result}), window.location.origin);
  }
  return {view, app, authorize, request, emit, reply, expectReply};
}

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

test.each(["cancelled", "saved before hide", "cancelled on hide", "unconfirmed", "invalid result", "failed cancellation"] as const)(
  "a Mac WAV export waits for the native result and respects its SDK deadline: %s", async outcome => {
  const original = location.href;
  history.replaceState(null, "", "/apps/audio/main?surface=app-window");
  try {
    vi.useFakeTimers();
    let finish!: (saved: unknown) => void;
    let fail!: () => void;
    const postMessage = vi.fn().mockResolvedValue(false)
      .mockReturnValueOnce(new Promise((resolve, reject) => {
        finish = resolve;
        fail = () => reject(new Error("Disconnected"));
      }));
    vi.stubGlobal("webkit", {messageHandlers:{coveMiniAppWindow:{postMessage}}});
    const create = vi.fn(() => "blob:wav");
    const revoke = vi.fn();
    vi.stubGlobal("URL", class extends URL { static createObjectURL = create; static revokeObjectURL = revoke; });
    const {view, emit, reply, expectReply} = setup();
    const saveExpiresAt = Date.now() + 420_000;
    await act(async () => { emit({type:"request", id:"wave", method:"audio.save", params:audio, saveExpiresAt}); });
    await advance(95_000);
    await act(async () => { fireEvent.click(view.getByRole("button", {name:"Download file"})); });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({type:"audio/wav", size:bytes.byteLength}));
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({action:"save-download", url:"blob:wav", name:audio.name, expiresAt:saveExpiresAt});
    await advance(60_000);
    expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({type:"response", id:"wave"}), location.origin);
    if (outcome !== "cancelled" && outcome !== "invalid result") {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      fireEvent(document, new Event("visibilitychange"));
      await advance(9_999);
      expect(postMessage).toHaveBeenNthCalledWith(2, {action:"cancel-download", url:"blob:wav"});
      expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({id:"wave"}), location.origin);
    }
    if (outcome === "unconfirmed" || outcome === "invalid result" || outcome === "failed cancellation") {
      if (outcome === "invalid result") await act(async () => finish(null));
      else if (outcome === "failed cancellation") await act(async () => fail());
      else await advance(1);
      expectReply("wave", {error:expect.stringContaining("Check the destination")});
      await act(async () => finish(true));
    } else {
      const downloaded = outcome === "saved before hide";
      await act(async () => finish(downloaded));
      expectReply("wave", {value:{downloaded}});
    }
    expect(reply.mock.calls.filter(([message]) => message.id === "wave")).toHaveLength(1);
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:wav");
  } finally {
    history.replaceState(null, "", original);
  }
});

test("an expired WAV authorization cannot open the native sheet or consume reply grace", async () => {
  const original = location.href;
  history.replaceState(null, "", "/apps/audio/main?surface=app-window");
  try {
    vi.useFakeTimers();
    const postMessage = vi.fn();
    vi.stubGlobal("webkit", {messageHandlers:{coveMiniAppWindow:{postMessage}}});
    const {view, authorize, emit, expectReply} = setup();
    let complete!: () => void;
    authorize.mockImplementationOnce(() => new Promise(resolve => { complete = () => resolve({ok:true}); }));
    emit({type:"request", id:"wave", method:"audio.save", params:audio, saveExpiresAt:Date.now() + 2_000});
    await advance(2_000);
    expectReply("wave", {error:expect.stringContaining("save request expired")});
    expect(authorize.mock.calls[0]?.[3]?.aborted).toBe(true);
    await act(async () => complete());
    expect(view.queryByRole("dialog")).toBeNull();
    expect(postMessage).not.toHaveBeenCalled();
  } finally {
    history.replaceState(null, "", original);
  }
});

async function startReviewFromAction(method: "audio.open" | "audio.save") {
  vi.useFakeTimers();
  const validate = vi.spyOn(browserApps, "action").mockResolvedValue({});
  const {view, request, emit, reply, expectReply} = setup("page", undefined, "edit");
  emit({type: "registered", names: ["edit"]});
  await act(async () => { fireEvent.click(view.getByRole("button", {name: "Run action"})); });
  const invoke = reply.mock.calls.find(([message]) => message.type === "invoke")?.[0];
  expect(invoke).toBeDefined();
  await advance(20_000);
  await act(async () => { request(method, method === "audio.open" ? {} : audio); });
  return {view, emit, expectReply, validate, invokeId: invoke.id};
}

test("an action can finish after the user spends more than 30 seconds choosing audio", async () => {
  const {view, emit, expectReply, validate, invokeId} = await startReviewFromAction("audio.open");
  await advance(31_000);
  await act(async () => { fireEvent.change(view.getByLabelText("Audio file for App"), {target: {files: [file]}}); });
  expectReply("audio.open", {value: {...audio, mime: "audio/wav"}});
  const value = {text: "Recording opened"};
  await act(async () => { emit({type: "action-result", id: invokeId, value}); });
  expect(validate).toHaveBeenCalledWith(expect.anything(), "edit", {result: value});
});

test.each(["audio.open", "audio.save"] as const)("%s pauses the action deadline but keeps its own 90-second limit", async method => {
  const {view, expectReply} = await startReviewFromAction(method);
  await advance(89_999);
  expect(view.getByRole("dialog")).toBeTruthy();
  expect(view.queryByText(/Action interrupted/)).toBeNull();
  await advance(1);
  expectReply(method, {error: expect.stringContaining("Host request expired")});
  expect(view.queryByRole("dialog")).toBeNull();
  // The action already used 20 seconds before the review opened.
  await advance(9_999);
  expect(view.queryByText(/Action interrupted/)).toBeNull();
  await advance(1);
  expect(view.getByText(/Action interrupted/)).toBeTruthy();
});

test("only the active document receives the selected recording after a fresh review check", async () => {
  const {view, app, authorize, emit, request, expectReply} = setup("panel");
  for (const documentId of ["stale", undefined])
    emit({type: "request", id: "stale", method: "audio.open", documentId});
  expect(authorize).not.toHaveBeenCalled();
  request("audio.open");
  const picker = await view.findByLabelText("Audio file for App");
  expect(picker.getAttribute("accept")).toBe(".wav,.mp3,.m4a,.flac");
  expect(view.getByText(/original recording, filename and any embedded metadata/)).toBeTruthy();
  fireEvent.change(picker, {target: {files: [file]}});
  await waitFor(() => expectReply("audio.open", {value: {...audio, mime: "audio/wav"}}));
  expect(authorize.mock.calls).toEqual([[app, "audio.open", {}, expect.any(AbortSignal)], [app, "audio.open"], [app, "audio.open"]]);
});

test("an audio selection stays locked through authorization and reading, with cancel still available", async () => {
  const {view, authorize, request, expectReply} = setup();
  request("audio.open");
  const picker = await view.findByLabelText("Audio file for App");
  const choose = view.getByRole("button", {name: "Choose audio file"});
  let approve!: () => void, finish!: (buffer: ArrayBuffer) => void;
  authorize.mockImplementationOnce(() => new Promise(resolve => { approve = () => resolve({ok: true}); }));
  const arrayBuffer = vi.fn(() => new Promise<ArrayBuffer>(resolve => { finish = resolve; }));
  fireEvent.change(picker, {target: {files: [{...file, arrayBuffer}]}});
  expect(choose.hasAttribute("disabled")).toBe(true);
  expect(picker.hasAttribute("disabled")).toBe(true);
  await act(async () => approve());
  expect(arrayBuffer).toHaveBeenCalledOnce();
  expect(choose.hasAttribute("disabled")).toBe(true);
  fireEvent.click(view.getByRole("button", {name: "Cancel"}));
  await waitFor(() => expectReply("audio.open", {value: null}));
  request("audio.open");
  const next = await view.findByLabelText("Audio file for App");
  expect(next.hasAttribute("disabled")).toBe(false);
  await act(async () => finish(bytes));
  fireEvent.change(next, {target: {files: [{...file, name: "next.wav"}]}});
  await waitFor(() => expectReply("audio.open", {value: {name: "next.wav", mime: "audio/wav", bytes}}));
});

test("a failed audio read unlocks the picker for a retry", async () => {
  const {view, request, expectReply} = setup();
  request("audio.open");
  const picker = await view.findByLabelText("Audio file for App");
  const arrayBuffer = vi.fn().mockRejectedValue(new Error("Read interrupted"));
  fireEvent.change(picker, {target: {files: [{...file, arrayBuffer}]}});
  await view.findByText("Read interrupted");
  expect(view.getByRole("button", {name: "Choose audio file"}).hasAttribute("disabled")).toBe(false);
  expect(picker.hasAttribute("disabled")).toBe(false);
  fireEvent.change(picker, {target: {files: [file]}});
  await waitFor(() => expectReply("audio.open", {value: {...audio, mime: "audio/wav"}}));
});

test("revocation after reading withholds the recording and the user can cancel", async () => {
  const {view, authorize, request, reply, expectReply} = setup();
  request("audio.open");
  const picker = await view.findByLabelText("Audio file for App");
  const arrayBuffer = async () => {
    authorize.mockRejectedValueOnce(new Error("Permission revoked"));
    return bytes;
  };
  fireEvent.change(picker, {target: {files: [{...file, arrayBuffer}]}});
  await view.findByText("Permission revoked");
  expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({id: "audio.open"}), expect.anything());
  fireEvent(picker, new Event("cancel"));
  await waitFor(() => expectReply("audio.open", {value: null}));
});

test("document replacement during the file read discards the recording", async () => {
  const {view, request, emit, reply} = setup();
  request("audio.open");
  const picker = await view.findByLabelText("Audio file for App");
  let finish!: (buffer: ArrayBuffer) => void;
  const arrayBuffer = vi.fn(() => new Promise<ArrayBuffer>(resolve => { finish = resolve; }));
  fireEvent.change(picker, {target: {files: [{...file, arrayBuffer}]}});
  await waitFor(() => expect(arrayBuffer).toHaveBeenCalledOnce());
  emit({type: "sdk-ready", documentId: "replacement"});
  await act(async () => finish(bytes));
  expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({id: "audio.open"}), expect.anything());
  expect(view.queryByRole("dialog")).toBeNull();
});

test("leaving and returning during authorization cannot reopen an audio review", async () => {
  const {view, authorize, request, expectReply} = setup();
  let complete!: () => void;
  authorize.mockImplementationOnce(() => new Promise(resolve => { complete = () => resolve({ok: true}); }));
  request("audio.open");
  await waitFor(() => expect(authorize).toHaveBeenCalledOnce());
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  fireEvent(document, new Event("visibilitychange"));
  expect(authorize.mock.calls[0]?.[3]?.aborted).toBe(true);
  visibility.mockReturnValue("visible");
  fireEvent(document, new Event("visibilitychange"));
  await act(async () => complete());
  expect(view.queryByRole("dialog")).toBeNull();
  expectReply("audio.open", {value: null});
});

test("WAV downloads require confirmation and a fresh authorization without sending the name or bytes", async () => {
  const {view, app, authorize, request, expectReply} = setup();
  const create = vi.fn().mockReturnValue("blob:download");
  vi.stubGlobal("URL", class extends URL {static createObjectURL = create; static revokeObjectURL = vi.fn();});
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  request("audio.save", audio);
  await view.findByText("take.wav");
  expect(create).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", {name: "Download file"}));
  await waitFor(() => expectReply("audio.save", {value: {downloaded: true}}));
  expect(authorize.mock.calls).toEqual([[app, "audio.save", {}, expect.any(AbortSignal)], [app, "audio.save"]]);
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({type: "audio/wav", size: bytes.byteLength}));
  expect(click).toHaveBeenCalledOnce();
  expect(click.mock.contexts[0]).toHaveProperty("download", "take.wav");
});

test("revocation blocks WAV download and hiding a pending review cancels it", async () => {
  const {view, authorize, request, expectReply} = setup();
  const create = vi.fn();
  vi.stubGlobal("URL", class extends URL {static createObjectURL = create;});
  request("audio.save", audio);
  const download = await view.findByRole("button", {name: "Download file"});
  authorize.mockRejectedValueOnce(new Error("Permission revoked"));
  fireEvent.click(download);
  await view.findByText("Permission revoked");
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expectReply("audio.save", {value: {downloaded: false}}));
  expect(create).not.toHaveBeenCalled();
});

test.each(["inline", "page"] as const)("audio requests from %s without grants fail before any service call", async surface => {
  const {view, authorize, request, expectReply} = setup(surface, ["files.open"]);
  request("audio.open");
  request("audio.save", audio);
  for (const method of ["audio.open", "audio.save"])
    await waitFor(() => expectReply(method, {error: expect.stringContaining(surface === "inline" ? "read-only" : "Allow")}));
  expect(authorize).not.toHaveBeenCalled();
  expect(view.queryByRole("dialog")).toBeNull();
});

test("audio methods reject unexpected fields and invalid WAV bytes before admission", async () => {
  const {authorize, request, expectReply} = setup();
  request("audio.open", {path: "private"});
  request("audio.save", {name: "take.wav", bytes: new ArrayBuffer(48)});
  await waitFor(() => expectReply("audio.open", {error: expect.stringContaining("Unexpected")}));
  await waitFor(() => expectReply("audio.save", {error: expect.stringContaining("PCM WAV")}));
  expect(authorize).not.toHaveBeenCalled();
});
