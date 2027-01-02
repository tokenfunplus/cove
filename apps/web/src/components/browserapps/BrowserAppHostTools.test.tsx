// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as models from "@/api/local-models";
import * as microphone from "@/lib/microphone-recording";
import type { LocalModelStatus } from "@cove/api-contract";
import { BrowserAppFrame } from "./BrowserAppFrame";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { useBrowserAppHostTools } from "./BrowserAppHostTools";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const app = {id:"tools", generation:1, releaseId:"release", name:"Study Notes", grants:["files.open","files.save","speech.speak"],manifest:{entry:"index.html",capabilities:["files.open","files.save","speech.speak"]}} as BrowserApp;
function request(view: ReturnType<typeof render>, method: string, params: unknown = {}) {
  const frame = view.container.querySelector("iframe")!;
  const reply = vi.spyOn(frame.contentWindow!, "postMessage");
  act(() => window.dispatchEvent(new MessageEvent("message", {source:frame.contentWindow, origin:window.location.origin, data:{namespace:"cove-spike",type:"request",id:method,method,params}})));
  return reply;
}
test("confirmation is host-labelled and resolves only after an explicit choice", async () => {
  const authorize=vi.spyOn(browserApps,"rpc").mockResolvedValue({ok:true});
  const view=render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  const reply=request(view,"ui.confirm",{title:"Delete note?",message:"Remove this note from the notebook."});
  await view.findByText("Cove · Request from Study Notes");
  expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({type:"response"}),expect.anything());
  fireEvent.click(view.getByRole("button",{name:/^Confirm$/}));
  await waitFor(()=>expect(reply).toHaveBeenCalledWith(expect.objectContaining({id:"ui.confirm",value:{confirmed:true}}),window.location.origin));
  expect(authorize).toHaveBeenCalledTimes(2);
});
test("file export waits for host approval and cannot proceed after grant rejection", async () => {
  const authorize=vi.spyOn(browserApps,"rpc").mockResolvedValue({ok:true});
  const create=vi.fn(); vi.stubGlobal("URL",class extends URL {static createObjectURL=create;});
  const view=render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  request(view,"files.save",{name:"notes.txt",text:"private notes"});
  await view.findByText("Export a text file");
  expect(create).not.toHaveBeenCalled();
  authorize.mockRejectedValueOnce(new Error("Permission revoked"));
  fireEvent.click(view.getByRole("button",{name:"Download file"}));
  await view.findByText("Permission revoked");
  expect(create).not.toHaveBeenCalled();
});
test("media export formats follow the current surface on initial and updated method announcements", () => {
  vi.spyOn(browserApps, "activity").mockResolvedValue({});
  const formats = ["image/jpeg", "image/png", "application/pdf", "application/zip", "video/mp4", "video/webm"];
  const attach = vi.fn();
  const view = render(<BrowserAppFrame app={app} attach={attach} />);
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(source, "postMessage");
  const ready = () => act(() => {
    window.dispatchEvent(new MessageEvent("message", {source, origin: location.origin,
      data: {namespace: "cove-spike", type: "sdk-ready", documentId: "current"}}));
  });
  const context = () => reply.mock.calls.find(([data]) => data.type === "host-context" && data.value.methods)![0].value;
  ready();
  expect(context().methods).toContain("media.export");
  expect(context().mediaExportFormats).toEqual(formats);
  reply.mockClear();
  view.rerender(<BrowserAppFrame app={app} attach={attach} surface="inline" />);
  expect(context().methods).not.toContain("media.export");
  expect(context()).toHaveProperty("mediaExportFormats", undefined);
  reply.mockClear();
  ready();
  expect(context().mediaExportFormats).toBeUndefined();
  reply.mockClear();
  view.rerender(<BrowserAppFrame app={app} attach={attach} surface="panel" />);
  expect(context().methods).toContain("media.export");
  expect(context().mediaExportFormats).toEqual(formats);
});
test("media export keeps file contents in the workspace until reviewed", async () => {
  vi.useFakeTimers();
  const revoke = vi.fn();
  const authorize = vi.spyOn(browserApps,"rpc").mockResolvedValue({ok:true});
  const create = vi.fn().mockReturnValue("blob:download");
  vi.stubGlobal("URL", class extends URL { static createObjectURL = create; static revokeObjectURL = revoke; });
  const download = vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(() => {});
  const view = render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  const dataUrl = "data:application/pdf;base64," + btoa("%PDF-1.7\n");
  const frame = view.container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(frame, "postMessage");
  const emit = (event: object) => act(() => {
    window.dispatchEvent(new MessageEvent("message", {source:frame, origin:window.location.origin,
      data:{namespace:"cove-spike",documentId:"current",...event}}));
  });
  emit({type:"sdk-ready"});
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({
    type:"host-context", value:expect.not.objectContaining({nativeFileDialogs:true}),
  }), location.origin);
  const req = {type:"request",id:"media.export",method:"media.export",params:{name:"proof.pdf",dataUrl}};
  emit({...req, documentId:"stale"});
  expect(authorize).not.toHaveBeenCalled();
  emit(req);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(view.getByText("proof.pdf")).toBeTruthy();
  expect(create).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(view.getByRole("button",{name:"Download file"})); });
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({id:"media.export",value:{downloaded:true}}),window.location.origin);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({type:"application/pdf"}));
  expect(download).toHaveBeenCalledOnce();
  await act(async () => { await vi.advanceTimersByTimeAsync(999); });
  expect(revoke).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:download");
  expect(authorize).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(authorize.mock.calls)).not.toContain(dataUrl);
});
test.each([
  {method:"files.save", params:{name:"notes.txt", text:"notes"}, saved:true},
  {method:"media.export", params:{name:"proof.pdf", dataUrl:"data:application/pdf;base64," + btoa("%PDF-1.7\n")}, saved:false},
])("Mac $method waits for the save panel before reporting a download", async ({method, params, saved}) => {
  const original = location.href;
  history.replaceState(null, "", "/apps/tools/main?surface=app-window");
  try {
    vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
    const revoke = vi.fn();
    vi.stubGlobal("URL", class extends URL { static createObjectURL = () => "blob:reviewed"; static revokeObjectURL = revoke; });
    const anchor = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    let finish!: (saved: boolean) => void;
    const postMessage = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    vi.stubGlobal("webkit", {messageHandlers:{coveMiniAppWindow:{postMessage}}});
    const view = render(<BrowserAppFrame app={app} attach={vi.fn()} />);
    const frame = view.container.querySelector("iframe")!.contentWindow!;
    const reply = vi.spyOn(frame, "postMessage");
    const emit = (event: object) => act(() => {
      window.dispatchEvent(new MessageEvent("message", {source:frame, origin:location.origin,
        data:{namespace:"cove-spike", documentId:"current", ...event}}));
    });
    emit({type:"sdk-ready"});
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      type:"host-context", value:expect.objectContaining({nativeFileDialogs:true}),
    }), location.origin);
    emit({type:"request", id:method, method, params});
    const button = await view.findByRole("button", {name:"Download file"});
    expect(postMessage).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith({
      action:"save-download", url:"blob:reviewed", name:params.name, expiresAt:expect.any(Number),
    }));
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(view.getByRole("button", {name:"Cancel"}).hasAttribute("disabled")).toBe(true);
    expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({type:"response"}), expect.anything());
    expect(revoke).not.toHaveBeenCalled();
    await act(async () => finish(saved));
    await waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({id:method, value:{downloaded:saved}}), location.origin));
    expect(revoke).toHaveBeenCalledWith("blob:reviewed");
    expect(postMessage).toHaveBeenCalledOnce();
    expect(anchor).not.toHaveBeenCalled();
  } finally {
    history.replaceState(null, "", original);
  }
});
test.each(["delayed", "expired", "legacy", "oversized", "clock rollback"])("Mac save includes transport and authorization time: %s", async scenario => {
  vi.useFakeTimers();
  const original = location.href;
  history.replaceState(null, "", "/apps/tools/main?surface=app-window");
  try {
    const admitted = deferred<{ok:boolean}>();
    vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true}).mockReturnValueOnce(admitted.promise);
    const postMessage = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("webkit", {messageHandlers:{coveMiniAppWindow:{postMessage}}});
    vi.stubGlobal("URL", class extends URL { static createObjectURL = () => "blob:save"; static revokeObjectURL = vi.fn(); });
    const view = render(<BrowserAppFrame app={app} attach={vi.fn()} />);
    const frame = view.container.querySelector("iframe")!.contentWindow!;
    const reply = vi.spyOn(frame, "postMessage");
    const emit = (data: object) => act(() => {
      window.dispatchEvent(new MessageEvent("message", {source:frame, origin:location.origin,
        data:{namespace:"cove-spike", documentId:"current", ...data}}));
    });
    emit({type:"sdk-ready"});
    const start = Date.now();
    const saveExpiresAt = scenario === "legacy" ? undefined : start +
      (scenario === "oversized" ? 900_000 : scenario === "expired" ? 30_000 : 596_000);
    emit({type:"request", id:"save", method:"files.save", params:{name:"notes.txt", text:"notes"}, saveExpiresAt});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(35_000);
      if (scenario === "clock rollback") vi.setSystemTime(start - 60_000);
      admitted.resolve({ok:true});
    });
    if (scenario === "expired") {
      expect(view.queryByRole("dialog")).toBeNull();
      expect(postMessage).not.toHaveBeenCalled();
      expect(reply).toHaveBeenCalledWith(expect.objectContaining({id:"save", error:expect.stringContaining("save request expired")}), location.origin);
      return;
    }
    await act(async () => { fireEvent.click(view.getByRole("button", {name:"Download file"})); });
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      action:"save-download", expiresAt:scenario === "clock rollback"
        ? Date.now() + 561_000 : start + (scenario === "delayed" ? 596_000 : 600_000),
    }));
  } finally {
    history.replaceState(null, "", original);
  }
});
test("a Mac review cannot silently fall back to unconfirmed browser download success", async () => {
  const original = location.href;
  history.replaceState(null, "", "/apps/tools/main?surface=app-window");
  try {
    vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
    const create = vi.fn();
    vi.stubGlobal("URL", class extends URL { static createObjectURL = create; static revokeObjectURL = vi.fn(); });
    vi.stubGlobal("webkit", {messageHandlers:{coveMiniAppWindow:{postMessage:vi.fn()}}});
    const view = render(<BrowserAppFrame app={app} attach={vi.fn()} />);
    const reply = request(view, "files.save", {name:"notes.txt", text:"notes"});
    const button = await view.findByRole("button", {name:"Download file"});
    vi.stubGlobal("webkit", undefined);
    fireEvent.click(button);
    await view.findByText("The Mac save dialog is unavailable. Try again.");
    expect(create).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({type:"response"}), expect.anything());
  } finally {
    history.replaceState(null, "", original);
  }
});
test("a failed Mac save releases its blob and can be retried in the same review", async () => {
  const original = location.href;
  history.replaceState(null, "", "/apps/tools/main?surface=app-window");
  try {
    const authorize = vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
    const create = vi.fn().mockReturnValueOnce("blob:first").mockReturnValueOnce("blob:retry");
    const revoke = vi.fn();
    vi.stubGlobal("URL", class extends URL { static createObjectURL = create; static revokeObjectURL = revoke; });
    const postMessage = vi.fn().mockRejectedValueOnce(new Error("Write failed")).mockResolvedValueOnce(true);
    vi.stubGlobal("webkit", {messageHandlers:{coveMiniAppWindow:{postMessage}}});
    const view = render(<BrowserAppFrame app={app} attach={vi.fn()} />);
    const reply = request(view, "files.save", {name:"notes.txt", text:"notes"});
    const button = await view.findByRole("button", {name:"Download file"});
    fireEvent.click(button);
    await view.findByText("Could not save this file on your Mac. Try again.");
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:first");
    expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({type:"response"}), expect.anything());
    fireEvent.click(button);
    await waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      id:"files.save", value:{downloaded:true},
    }), location.origin));
    expect(postMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({action:"save-download", url:"blob:retry"}));
    expect(revoke).toHaveBeenNthCalledWith(2, "blob:retry");
    expect(authorize).toHaveBeenCalledTimes(3);
  } finally {
    history.replaceState(null, "", original);
  }
});
test.each(["unapproved", "late approval", "late success", "late cancellation", "late failure", "missing reply", "pagehide"])("Mac export deadline and cleanup on %s", async reason => {
  vi.useFakeTimers();
  const original = location.href;
  history.replaceState(null, "", "/apps/tools/main?surface=app-window");
  try {
    vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
    const revoke = vi.fn();
    const url = "blob:long-save";
    vi.stubGlobal("URL", class extends URL { static createObjectURL = () => url; static revokeObjectURL = revoke; });
    const sheet = deferred<boolean>();
    const postMessage = vi.fn().mockResolvedValue(true).mockReturnValueOnce(sheet.promise);
    vi.stubGlobal("webkit", {messageHandlers:{coveMiniAppWindow:{postMessage}}});
    const view = render(<HostTools app={app} />);
    const done = vi.fn();
    const expiresAt = Date.now() + 600_000;
    await act(async () => {
      void handle("media.export", {name:"proof.pdf", dataUrl:"data:application/pdf;base64," + btoa("%PDF-1.7\n")})
        .then(done, error => done(error.message));
    });
    const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    if (reason === "unapproved" || reason === "late approval") {
      if (reason === "late approval") {
        // A suspended page may process the click before its overdue timer.
        vi.setSystemTime(expiresAt);
        await act(async () => { fireEvent.click(view.getByRole("button", {name:"Download file"})); });
      } else await advance(600_000);
      expect(done).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("save request expired"));
      expect(view.queryByRole("dialog")).toBeNull();
      expect(postMessage).not.toHaveBeenCalled();
      expect(revoke).not.toHaveBeenCalled();
      return;
    }
    await advance(3_000);
    await act(async () => { fireEvent.click(view.getByRole("button", {name:"Download file"})); });
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({action:"save-download", url, name:"proof.pdf", expiresAt});
    await advance(95_000);
    expect(done).not.toHaveBeenCalled();
    expect(revoke).not.toHaveBeenCalled();
    expect(view.getByRole("dialog")).toBeTruthy();
    if (reason === "pagehide") {
      await act(async () => { window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted:true})); });
    } else {
      await advance(expiresAt - Date.now() + 500);
      expect(done).not.toHaveBeenCalled();
      expect(revoke).not.toHaveBeenCalled();
      if (reason.startsWith("late ")) {
        await act(async () => {
          if (reason === "late failure") sheet.reject(new Error("Write failed"));
          else sheet.resolve(reason === "late success");
        });
        await advance(600_000);
        expect(done).toHaveBeenCalledExactlyOnceWith(reason === "late failure"
          ? expect.stringContaining("save request expired") : {downloaded:reason === "late success"});
        expect(postMessage).toHaveBeenCalledOnce();
        expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
        expect(view.queryByRole("dialog")).toBeNull();
        return;
      }
      await advance(9_499);
      expect(done).not.toHaveBeenCalled();
      await advance(1);
    }
    expect(done).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(reason === "pagehide" ? "cancelled" : "Check the destination"));
    expect(view.queryByRole("dialog")).toBeNull();
    expect(postMessage).toHaveBeenNthCalledWith(2, {action:"cancel-download", url});
    expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
    await act(async () => sheet.resolve(true));
    await advance(600_000);
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  } finally {
    history.replaceState(null, "", original);
  }
});
test("closed frames cancel dialogs and inline snapshots cannot invoke host tools", async () => {
  const authorize=vi.spyOn(browserApps,"rpc").mockResolvedValue({ok:true});
  const view=render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  request(view,"files.open"); await view.findByText("Import a text file");
  view.unmount();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  const inline=render(<BrowserAppFrame app={app} attach={vi.fn()} surface="inline" />);
  const before=authorize.mock.calls.length;
  for(const method of ["web.readPage","ui.confirm","ui.toast","files.open","files.save","speech.speak","speech.stop","images.generate","images.recognize"]) {
    const reply=request(inline,method);
    await waitFor(()=>expect(reply).toHaveBeenCalledWith(expect.objectContaining({id:method,error:expect.stringContaining("read-only")}),window.location.origin));
  }
  expect(authorize).toHaveBeenCalledTimes(before);
});

test("file selection does not disclose bytes if access is revoked during the read", async () => {
  const authorize=vi.spyOn(browserApps,"rpc").mockResolvedValue({ok:true});
  const view=render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  const reply=request(view,"files.open");
  const input=await view.findByLabelText("Text file for App");
  let complete!: (value: ArrayBuffer) => void;
  const file={name:"notes.txt",size:5,arrayBuffer:()=>new Promise<ArrayBuffer>(resolve=>{complete=resolve;})};
  fireEvent.change(input,{target:{files:[file]}});
  await waitFor(()=>expect(complete).toBeTypeOf("function"));
  authorize.mockRejectedValueOnce(new Error("Permission revoked during read"));
  await act(async()=>complete(new TextEncoder().encode("notes").buffer));
  await view.findByText("Permission revoked during read");
  expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({value:expect.objectContaining({text:"notes"})}),expect.anything());
});

function mockDeviceSpeech() {
  const synth={getVoices:()=>[{lang:"ja-JP",localService:true}],speak:vi.fn<(utterance: SpeechSynthesisUtterance) => void>(),cancel:vi.fn()};
  vi.stubGlobal("speechSynthesis",synth);
  vi.stubGlobal("SpeechSynthesisUtterance",class {constructor(public text:string){}});
  return synth;
}

test.each([
  ["page", true], ["panel", true], ["inline", true], ["page", false],
] as const)("the %s surface advertises the bitcrusher only with managed speech (AudioContext %s)", (surface, audio) => {
  vi.stubGlobal("AudioContext", audio ? class {} : undefined);
  const view = render(<BrowserAppFrame app={app} surface={surface} attach={vi.fn()} />);
  const source = view.container.querySelector("iframe")!.contentWindow!;
  const send = vi.spyOn(source, "postMessage");
  act(() => window.dispatchEvent(new MessageEvent("message", {
    source, origin: window.location.origin, data: {namespace: "cove-spike", type: "sdk-ready"},
  })));
  const context = send.mock.calls.find(([event]) => event.type === "host-context")![0].value;
  expect(context.methods.includes("speech.read")).toBe(audio && surface !== "inline");
  expect(context.speechBitcrusherAvailable).toBe(context.methods.includes("speech.read") ? true : undefined);
});

test("managed reading requires approval and stops pending synthesis from the App button", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
  const resume = vi.fn().mockResolvedValue(undefined);
  const close = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("AudioContext", class { resume = resume; close = close; });
  let synthesis: AbortSignal | undefined;
  const load = vi.spyOn(browserApps, "readSpeech").mockImplementation((_app, _text, _rate, signal) => {
    synthesis = signal;
    return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  });
  const view = render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  const response = request(view, "speech.read", {text:"\u6771\u4eac", rate:0.8, controls:"app", bitcrusher: .6});
  const start = await view.findByRole("button", {name:"Start reading"});
  expect(load).not.toHaveBeenCalled();
  fireEvent.click(start);
  expect(resume).toHaveBeenCalledOnce();
  await waitFor(() => expect(response).toHaveBeenCalledWith(expect.objectContaining({value:{accepted:true}}), window.location.origin));
  expect(load).toHaveBeenCalledWith(app, "\u6771\u4eac", 0.8, expect.any(AbortSignal), undefined);
  expect(response).toHaveBeenCalledWith(expect.objectContaining({type:"host-context", value:{speechPlayback:"preparing"}}), window.location.origin);
  expect(view.queryByRole("button", {name:"Stop reading"})).toBeNull();
  request(view, "speech.stop");
  await waitFor(() => expect(synthesis?.aborted).toBe(true));
  expect(close).toHaveBeenCalledOnce();
  expect(response).toHaveBeenCalledWith(expect.objectContaining({type:"host-context", value:{speechPlayback:"idle"}}), window.location.origin);
});

test.each([undefined, "app"] as const)("speech requires host approval and supports %s playback controls", async controls => {
  vi.spyOn(browserApps,"rpc").mockResolvedValue({ok:true});
  const synth = mockDeviceSpeech();
  const view=render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  const reply=request(view,"speech.speak",{text:"\u3053\u3093\u306b\u3061\u306f",language:"ja-JP",controls});
  await view.findByText("Read aloud on this device");
  expect(synth.speak).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button",{name:"Start reading"}));
  await waitFor(() => expect(synth.speak).toHaveBeenCalledTimes(1));
  expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({type:"response"}), expect.anything());
  expect(view.queryByRole("button", {name: "Stop reading"})).toBeNull();
  const [[utterance]] = synth.speak.mock.calls;
  await act(async () => utterance.onstart?.(new Event("start") as SpeechSynthesisEvent));
  await waitFor(()=>expect(reply).toHaveBeenCalledWith(expect.objectContaining({value:{started:true}}),window.location.origin));
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({type:"host-context",value:{speechPlayback:"playing"}}),window.location.origin);
  if (controls === "app") {
    expect(view.queryByRole("button", {name: "Stop reading"})).toBeNull();
    request(view,"speech.stop");
    await waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({id:"speech.stop",value:{stopped:true}}),window.location.origin));
  } else {
    fireEvent.click(view.getByRole("button", {name: "Stop reading"}));
  }
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({type:"host-context",value:{speechPlayback:"idle"}}),window.location.origin);
  expect(synth.cancel).toHaveBeenCalledTimes(1);
  view.unmount(); expect(synth.cancel).toHaveBeenCalledTimes(1);
});

test.each(["no voice", "native error"] as const)("App-controlled speech reports startup failure with %s", async failure => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
  const synth = mockDeviceSpeech();
  if (failure === "no voice") synth.getVoices = vi.fn()
    .mockReturnValueOnce([{lang:"ja-JP",localService:true}])
    .mockReturnValue([]);
  const view = render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  const reply = request(view,"speech.speak",{text:"Test speech",language:"ja-JP",controls:"app"});
  fireEvent.click(await view.findByRole("button",{name:"Start reading"}));
  if (failure === "native error") {
    await waitFor(() => expect(synth.speak).toHaveBeenCalledTimes(1));
    const [[utterance]] = synth.speak.mock.calls;
    await act(async () => utterance.onerror?.(new Event("error") as SpeechSynthesisErrorEvent));
  }
  await waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({id:"speech.speak",error:expect.any(String)}),window.location.origin));
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({type:"host-context",value:{speechPlayback:"failed"}}),window.location.origin);
  expect(view.queryByRole("dialog")).toBeNull();
});

test("a new settings revision publishes idle after stopping the App's speech", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
  const synth = mockDeviceSpeech();
  const view = render(<BrowserAppFrame app={{...app,revision:1}} attach={vi.fn()} />);
  const reply = request(view,"speech.speak",{text:"Test speech",language:"ja-JP",controls:"app"});
  fireEvent.click(await view.findByRole("button",{name:"Start reading"}));
  await waitFor(() => expect(synth.speak).toHaveBeenCalledTimes(1));
  const [[utterance]] = synth.speak.mock.calls;
  await act(async () => utterance.onstart?.(new Event("start") as SpeechSynthesisEvent));
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({type:"host-context",value:{speechPlayback:"playing"}}),window.location.origin);
  view.rerender(<BrowserAppFrame app={{...app,revision:2}} attach={vi.fn()} />);
  expect(synth.cancel).toHaveBeenCalledTimes(1);
  expect(reply).toHaveBeenLastCalledWith(expect.objectContaining({type:"host-context",value:{speechPlayback:"idle"}}),window.location.origin);
});

let handle: ReturnType<typeof useBrowserAppHostTools>["handle"];
function HostTools({app: current, onPlayback}: {
  app: BrowserApp;
  onPlayback?: Parameters<typeof useBrowserAppHostTools>[3];
}) {
  const tools = useBrowserAppHostTools(current, 0, "page", onPlayback);
  handle = tools.handle;
  return tools.view;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return {promise, resolve, reject};
}

function stubRecordingActivation(isActive = true) {
  const activation = {isActive, hasBeenActive: true};
  vi.stubGlobal("navigator", new Proxy(navigator, {
    get: (target, key) => key === "userActivation" ? activation : Reflect.get(target, key, target),
  }));
  return activation;
}

test("automatic device reading uses saved app-copy approval after reopening", async () => {
  const authorize = vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const save = vi.spyOn(browserApps, "setSpeechAutoplay").mockImplementation(async (_app, enabled) => ({enabled}));
  const synth = mockDeviceSpeech();
  const view = render(<HostTools app={app} />);
  const options = {text: "Test reading", language: "ja-JP", controls: "app", autoplay: true};
  await expect(handle("speech.speak", options)).rejects.toThrow("Enable automatic reading");
  expect(synth.speak).not.toHaveBeenCalled();
  expect(view.queryByRole("dialog")).toBeNull();

  let enable!: Promise<unknown>;
  await act(async () => { enable = handle("speech.setAutoplay", {enabled: true}); });
  expect(view.getByRole("dialog").textContent).toContain("Allow automatic reading?");
  fireEvent.click(view.getByRole("button", {name: "Cancel"}));
  await expect(enable).resolves.toEqual({enabled: false});
  expect(save).not.toHaveBeenCalled();
  await expect(handle("speech.speak", options)).rejects.toThrow("Enable automatic reading");

  await act(async () => { enable = handle("speech.setAutoplay", {enabled: true}); });
  fireEvent.click(view.getByRole("button", {name: "Allow automatic reading"}));
  await expect(enable).resolves.toEqual({enabled: true});
  for (const text of ["First reply", "Second reply"]) {
    let reading!: Promise<unknown>;
    await act(async () => { reading = handle("speech.speak", {...options, text}); });
    expect(view.queryByRole("dialog")).toBeNull();
    const [utterance] = synth.speak.mock.lastCall!;
    expect(utterance.text).toBe(text);
    await act(async () => utterance.onstart?.(new Event("start") as SpeechSynthesisEvent));
    await expect(reading).resolves.toEqual({started: true});
    if (text === "First reply") await act(async () => utterance.onend?.(new Event("end") as SpeechSynthesisEvent));
  }
  expect(authorize).toHaveBeenLastCalledWith(app, "speech.autoplay");
  expect(save).toHaveBeenCalledExactlyOnceWith(app, true);
  view.unmount();
  expect(synth.cancel).toHaveBeenCalledOnce();
  const reopened = render(<HostTools app={{...app, speechAutoplay: true}} />);
  authorize.mockRejectedValueOnce(new Error("Temporary connection failure."));
  await expect(handle("speech.speak", options)).rejects.toThrow("Temporary connection failure.");
  let afterReopen!: Promise<unknown>;
  await act(async () => { afterReopen = handle("speech.speak", options); });
  expect(reopened.queryByRole("dialog")).toBeNull();
  const [utterance] = synth.speak.mock.lastCall!;
  await act(async () => utterance.onstart?.(new Event("start") as SpeechSynthesisEvent));
  await expect(afterReopen).resolves.toEqual({started: true});
  expect(save).toHaveBeenCalledTimes(1);
});

test("revoking during an in-flight approval leaves automatic reading disabled", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const approval = deferred<{enabled: boolean}>();
  const save = vi.spyOn(browserApps, "setSpeechAutoplay")
    .mockReturnValueOnce(approval.promise).mockResolvedValueOnce({enabled: false});
  const view = render(<HostTools app={app} />);
  let enabled!: Promise<unknown>;
  await act(async () => { enabled = handle("speech.setAutoplay", {enabled: true}); });
  fireEvent.click(view.getByRole("button", {name: "Allow automatic reading"}));
  expect((view.getByRole("button", {name: "Cancel"}) as HTMLButtonElement).disabled).toBe(true);
  let disabled!: Promise<unknown>;
  await act(async () => { disabled = handle("speech.setAutoplay", {enabled: false}); });
  expect(save).toHaveBeenCalledExactlyOnceWith(app, true);
  await expect(enabled).resolves.toEqual({enabled: false});
  view.rerender(<HostTools app={{...app, speechAutoplay: true}} />);
  await expect(handle("speech.speak", {text: "Reply", language: "ja-JP", autoplay: true})).rejects.toThrow("Enable automatic reading");
  await act(async () => { approval.resolve({enabled: true}); });
  await expect(disabled).resolves.toEqual({enabled: false});
  expect(save.mock.calls.map(([, enable]) => enable)).toEqual([true, false]);
});

test.each([undefined, 0, .64])("managed playback processes every passage locally at bitcrusher strength %s", async bitcrusher => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const load = vi.spyOn(browserApps, "readSpeech").mockResolvedValue({
    bytes: new ArrayBuffer(8), volume: .8, playbackRate: 1, speechVoice: undefined,
  });
  const source = new Float32Array([.02, 0, 0, 0, 0, 0]);
  const played: Float32Array[] = [];
  vi.stubGlobal("AudioContext", class {
    resume = async () => {};
    close = async () => {};
    decodeAudioData = async () => {
      const samples = source.slice();
      return {sampleRate: 48000, numberOfChannels: 1, getChannelData: () => samples};
    };
    createGain = () => ({gain: {value: 0}, connect: vi.fn(), disconnect: vi.fn()});
    createBufferSource = () => ({
      buffer: null as AudioBuffer | null, onended: null as (() => void) | null,
      connect: (node: AudioNode) => node, disconnect: vi.fn(),
      start() {
        played.push(this.buffer!.getChannelData(0));
        queueMicrotask(() => this.onended?.());
      },
    });
  });
  const playback = vi.fn();
  render(<HostTools app={{...app, speechAutoplay: true}} onPlayback={playback} />);
  await act(async () => {
    await expect(handle("speech.read", {text: "First", continuation: ["Second"], language: "en", autoplay: true, bitcrusher}))
      .resolves.toEqual({accepted: true});
  });
  await waitFor(() => expect(playback).toHaveBeenLastCalledWith("idle", undefined));
  expect(load.mock.calls.map(args => args.slice(1))).toEqual(["First", "Second"].map(text =>
    [text, 1, expect.any(AbortSignal), undefined, true, "en", false]));
  expect(played).toHaveLength(2);
  for (const samples of played) {
    expect(samples).toHaveLength(source.length);
    if (bitcrusher) expect(samples[1]).toBeGreaterThan(0);
    else expect(samples).toEqual(source);
  }
});

test("automatic managed audio that cannot resume reports failure and releases playback", async () => {
  vi.useFakeTimers();
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const resume = vi.fn(() => new Promise<void>(() => {}));
  vi.stubGlobal("AudioContext", class { resume = resume; close = vi.fn().mockResolvedValue(undefined); });
  const playback = vi.fn();
  const load = vi.spyOn(browserApps, "readSpeech");
  render(<HostTools app={{...app, speechAutoplay: true}} onPlayback={playback} />);
  const options = {text: "Reply", autoplay: true, controls: "app"};
  await act(async () => { await expect(handle("speech.read", options)).resolves.toEqual({accepted: true}); });
  expect(playback).toHaveBeenLastCalledWith("preparing", undefined);
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(playback).toHaveBeenLastCalledWith("failed", expect.stringContaining("did not start audio"));
  expect(load).not.toHaveBeenCalled();
  await act(async () => { await expect(handle("speech.read", options)).resolves.toEqual({accepted: true}); });
  expect(resume).toHaveBeenCalledTimes(2);
});

test("automatic managed audio stops when the page is hidden", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.stubGlobal("AudioContext", class {
    resume = vi.fn().mockResolvedValue(undefined);
    close = vi.fn().mockResolvedValue(undefined);
  });
  const load = vi.spyOn(browserApps, "readSpeech").mockImplementation((_app, _text, _rate, signal) =>
    new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)))
  );
  const playback = vi.fn();
  render(<HostTools app={{...app, speechAutoplay: true}} onPlayback={playback} />);
  await act(async () => {
    await handle("speech.read", {text: "Reply", autoplay: true, controls: "app"});
  });
  const signal = load.mock.lastCall?.[3];
  expect(signal?.aborted).toBe(false);
  visibility.mockReturnValue("hidden");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(signal?.aborted).toBe(true);
  expect(playback).toHaveBeenLastCalledWith("idle", undefined);
});

test("disabling automatic managed reading stops synthesis and closes the shared audio context", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const save = vi.spyOn(browserApps, "setSpeechAutoplay").mockImplementation(async (_app, enabled) => ({enabled}));
  const resume = vi.fn().mockResolvedValue(undefined);
  const close = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("AudioContext", class { resume = resume; close = close; });
  const load = vi.spyOn(browserApps, "readSpeech").mockImplementation((_app, _text, _rate, signal) =>
    new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)))
  );
  const view = render(<HostTools app={app} />);
  let enable!: Promise<unknown>;
  await act(async () => { enable = handle("speech.setAutoplay", {enabled: true}); });
  fireEvent.click(view.getByRole("button", {name: "Allow automatic reading"}));
  await expect(enable).resolves.toEqual({enabled: true});
  expect(resume).toHaveBeenCalledOnce();

  const options = {text: "\u6771\u4eac", autoplay: true, controls: "app"};
  await act(async () => { await expect(handle("speech.read", options)).resolves.toEqual({accepted: true}); });
  expect(view.queryByRole("dialog")).toBeNull();
  const signal = load.mock.lastCall?.[3];
  expect(signal?.aborted).toBe(false);
  await act(async () => { await expect(handle("speech.setAutoplay", {enabled: false})).resolves.toEqual({enabled: false}); });
  expect(signal?.aborted).toBe(true);
  expect(close).toHaveBeenCalledOnce();
  expect(save).toHaveBeenLastCalledWith(app, false);
  await expect(handle("speech.read", options)).rejects.toThrow("Enable automatic reading");
});

test("the inline microphone returns a local transcript after the App stops recording", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
  const permission = {...app, grants: [...app.grants, "speech.record"]};
  const voiceModel = {id: "sensevoice", role: "transcription", state: "installed", runtime_ready: true} as LocalModelStatus;
  vi.spyOn(models, "getLocalModels").mockResolvedValue([voiceModel]);
  const file = deferred<File | null>();
  const stop = vi.fn(() => file.resolve(new File(["voice"], "recording.wav", {type: "audio/wav"})));
  const record = vi.spyOn(microphone, "recordMicrophone").mockResolvedValue({file: file.promise, stop});
  const transcribe = vi.spyOn(browserApps, "processLocalFile").mockResolvedValue({text: "My question"});
  const view = render(<HostTools app={permission} />);
  await expect(handle("speech.record", {language:"en"})).rejects.toThrow("Click the App microphone button");
  expect(record).not.toHaveBeenCalled();
  stubRecordingActivation();
  let result!: Promise<unknown>;
  await act(async () => { result = handle("speech.record", {language:"en"}); });
  expect(record).toHaveBeenCalledOnce();
  expect(transcribe).not.toHaveBeenCalled();
  expect(view.queryByRole("dialog")).toBeNull();
  await act(async () => { await handle("speech.stopRecording", {}); });
  await expect(result).resolves.toEqual({text:"My question"});
  expect(transcribe).toHaveBeenCalledWith(permission, "speech.record", {name:"recording.wav", data:"dm9pY2U="}, "en", expect.any(AbortSignal), "sensevoice");
});

test("stopping an opening microphone cancels its request and releases the recording owner", async () => {
  stubRecordingActivation();
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const permission = {...app, grants: [...app.grants, "speech.record"]};
  vi.spyOn(models, "getLocalModels").mockResolvedValue([
    {id: "sensevoice", role: "transcription", state: "installed", runtime_ready: true} as LocalModelStatus
  ]);
  const record = vi.spyOn(microphone, "recordMicrophone").mockImplementation(signal =>
    new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)))
  );
  render(<HostTools app={permission} />);
  for (let turn = 0; turn < 2; turn++) {
    let pending!: Promise<unknown>;
    await act(async () => { pending = handle("speech.record", {}).catch(error => error.name); });
    expect(record).toHaveBeenCalledTimes(turn + 1);
    await act(async () => { await expect(handle("speech.stopRecording", {})).resolves.toEqual({stopped: true}); });
    await expect(pending).resolves.toBe("AbortError");
  }
  await expect(handle("speech.stopRecording", {})).resolves.toEqual({stopped: false});
});

test("a remembered pixel request stays bound to its model and aborts when that approval changes", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const permission = {...app, grants: [...app.grants, "images.generate"], pixelModelId: "ubanova-32", pixelModelRevision: 4};
  vi.spyOn(models, "getLocalModels").mockResolvedValue([
    {id: "ubanova-32", role: "text_to_image", state: "installed", runtime_ready: true, sprite_size: 32} as LocalModelStatus
  ]);
  const generate = vi.spyOn(browserApps, "generatePixel").mockImplementation((_app, _text, signal) =>
    new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)))
  );
  const view = render(<HostTools app={permission} />);
  let result!: Promise<unknown>;
  await act(async () => { result = handle("images.generatePixel", {prompt:"A portrait"}).catch(error => error.name); });
  expect(generate).toHaveBeenCalledExactlyOnceWith(permission, "A portrait", expect.any(AbortSignal), "ubanova-32", 4);
  view.rerender(<HostTools app={{...permission, pixelModelId: "ubanova-32", pixelModelRevision: 6}} />);
  await expect(result).resolves.toBe("AbortError");
});

test("a foreground recording call can continue once opened and cancels on hangup", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
  const permission = {...app, grants: [...app.grants, "speech.record"]};
  vi.spyOn(models, "getLocalModels").mockResolvedValue([
    {id: "sensevoice", role: "transcription", state: "installed", runtime_ready: true} as LocalModelStatus
  ]);
  vi.spyOn(browserApps, "processLocalFile").mockResolvedValue({text: "First turn"});
  const first = deferred<File | null>();
  const second = deferred<File | null>();
  const capture = vi.spyOn(microphone, "recordMicrophone")
    .mockResolvedValueOnce({file:first.promise, stop:vi.fn()})
    .mockResolvedValueOnce({file:second.promise, stop:vi.fn()});
  const activation = stubRecordingActivation(false);
  render(<HostTools app={permission} />);
  await expect(handle("speech.record", {mode:"continue"})).rejects.toThrow("Start a new call");
  await expect(handle("speech.record", {mode:"call"})).rejects.toThrow("Click the App microphone button");
  activation.isActive = true;
  let result!: Promise<unknown>;
  await act(async () => { result = handle("speech.record", {mode:"call"}); });
  await act(async () => { first.resolve(new File(["voice"], "recording.wav")); });
  await expect(result).resolves.toEqual({text:"First turn"});
  activation.isActive = false;
  let cancelled!: Promise<unknown>;
  await act(async () => { cancelled = handle("speech.record", {mode:"continue"}).catch(error => error.name); });
  await act(async () => { await handle("speech.endCall", {}); });
  expect(capture.mock.lastCall?.[0].aborted).toBe(true);
  second.resolve(null);
  await expect(cancelled).resolves.toBe("AbortError");
  await expect(handle("speech.record", {mode:"continue"})).rejects.toThrow("Start a new call");
});

test.each([true, false])("a delayed stop cancels only its original utterance (authorized: %s)", async allowed => {
  const authorize = vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
  const synth = mockDeviceSpeech();
  const view = render(<HostTools app={app} />);
  async function startSpeech(text: string) {
    let started!: Promise<unknown>;
    await act(async () => { started = handle("speech.speak", {text,language:"ja-JP",controls:"app"}); });
    await act(async () => { fireEvent.click(view.getByRole("button",{name:"Start reading"})); });
    const [utterance] = synth.speak.mock.lastCall!;
    await act(async () => utterance.onstart?.(new Event("start") as SpeechSynthesisEvent));
    expect(await started).toEqual({started:true});
  }
  await startSpeech("First");
  const response = deferred<void>();
  authorize.mockImplementationOnce(async () => {
    await response.promise;
    if (!allowed) throw new Error("Permission revoked");
    return {ok:true};
  });
  let stopped!: Promise<unknown>;
  await act(async () => { stopped = handle("speech.stop", {}).catch((error: Error) => error.message); });
  expect(synth.cancel).toHaveBeenCalledTimes(1);
  await startSpeech("Second");
  await act(async () => response.resolve());
  expect(await stopped).toEqual(allowed ? {stopped:true} : "Permission revoked");
  expect(synth.cancel).toHaveBeenCalledTimes(1);
});

test("revision changes release old request locks without letting late work unlock new requests", async () => {
  const authorize = vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const view = render(<HostTools app={app} />);
  let first!: Promise<unknown>;
  await act(async () => {
    first = handle("ui.confirm", {title: "First", message: "Old revision"}).catch(error => error.message);
  });
  const oldAuthorization = deferred<unknown>();
  authorize.mockImplementationOnce(() => oldAuthorization.promise);
  fireEvent.click(view.getByRole("button", {name: /^Confirm$/}));
  expect(authorize).toHaveBeenCalledTimes(2);
  view.rerender(<HostTools app={{...app, revision: 2}} />);
  expect(await first).toContain("cancelled");

  let second!: Promise<unknown>;
  await act(async () => {
    second = handle("ui.confirm", {title: "Second", message: "Current revision"});
  });
  const newAuthorization = deferred<unknown>();
  authorize.mockImplementationOnce(() => newAuthorization.promise);
  fireEvent.click(view.getByRole("button", {name: /^Confirm$/}));
  expect(authorize).toHaveBeenCalledTimes(4);
  await act(async () => oldAuthorization.resolve({ok: true}));
  fireEvent.click(view.getByRole("button", {name: /^Confirm$/}));
  expect(authorize).toHaveBeenCalledTimes(4);
  await act(async () => newAuthorization.resolve({ok: true}));
  expect(await second).toEqual({confirmed: true});
});

test("cached page restoration admits new requests without replaying cancelled dialogs", async () => {
  const authorize = vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const view = render(<HostTools app={app} />);
  let pending!: Promise<unknown>;
  await act(async () => {
    pending = handle("files.save", {name: "notes.txt", text: "Private notes"}).catch(error => error.message);
  });
  act(() => window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: true})));
  expect(await pending).toContain("cancelled");
  expect(view.queryByRole("dialog")).toBeNull();
  await expect(handle("ui.toast", {message: "Hidden"})).rejects.toThrow("App closed");
  act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true})));
  expect(authorize).toHaveBeenCalledTimes(1);
  expect(view.queryByRole("dialog")).toBeNull();
  let resumed!: Promise<unknown>;
  await act(async () => {
    resumed = handle("ui.confirm", {title: "Restored", message: "New request"});
  });
  fireEvent.click(view.getByRole("button", {name: /^Confirm$/}));
  await act(async () => { expect(await resumed).toEqual({confirmed: true}); });
});

test("a voice list arriving after the App changes cannot reopen a stale speech review", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const voices = new EventTarget();
  const getVoices = vi.fn(() => [] as SpeechSynthesisVoice[]);
  vi.stubGlobal("speechSynthesis", {getVoices, addEventListener: voices.addEventListener.bind(voices), removeEventListener: voices.removeEventListener.bind(voices)});
  const view = render(<HostTools app={app} />);
  let result!: Promise<unknown>;
  await act(async () => {
    result = handle("speech.speak", {text: "Test speech", language: "ja-JP"}).catch(error => error.message);
  });
  fireEvent.click(view.getByRole("button", {name: "Start reading"}));
  view.rerender(<HostTools app={{...app, revision: 2}} />);
  getVoices.mockReturnValue([{lang: "ja-JP", localService: true}] as SpeechSynthesisVoice[]);
  await act(async () => voices.dispatchEvent(new Event("voiceschanged")));
  expect(await result).toContain("cancelled");
  expect(view.queryByRole("dialog")).toBeNull();
});

test.each(["cancel", "stop", "error"] as const)("speech cleanup handles %s before native start", async action => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  const synth = {
    getVoices: () => [{lang: "ja-JP", localService: true}],
    speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>(),
    cancel: vi.fn(),
  };
  vi.stubGlobal("speechSynthesis", synth);
  vi.stubGlobal("SpeechSynthesisUtterance", class {});
  const view = render(<HostTools app={app} />);
  let result!: Promise<unknown>;
  await act(async () => {
    result = handle("speech.speak", {text: "Test speech", language: "ja-JP"}).catch(error => error.message);
  });
  fireEvent.click(view.getByRole("button", {name: "Start reading"}));
  await waitFor(() => expect(synth.speak).toHaveBeenCalledTimes(1));
  const [[utterance]] = synth.speak.mock.calls;
  if (action === "cancel") {
    fireEvent.click(view.getByRole("button", {name: "Cancel"}));
    expect(await result).toEqual({started: false});
  } else if (action === "stop") {
    await act(async () => { await handle("speech.stop", {}); });
    expect(await result).toContain("stopped before it started");
  } else {
    await act(async () => utterance.onerror?.(new Event("error") as SpeechSynthesisErrorEvent));
    expect(await result).toContain("could not start");
    expect(view.getByRole("status").textContent).toContain("could not start");
  }
  expect(synth.cancel).toHaveBeenCalledTimes(action === "error" ? 0 : 1);
  expect(utterance.onstart).toBeNull();
  expect(view.queryByRole("dialog")).toBeNull();
  expect(view.queryByRole("button", {name: "Stop reading"})).toBeNull();
});

const imageApp = {...app, revision: 4, grants: ["images.recognize", "images.generate"]};
const readyModels = [
  {id: "sd", name: "Diffusion", role: "text_to_image"},
  {id: "vision", name: "Vision", role: "chat", projector: {}},
  {id: "text", name: "Text only", role: "chat"},
].map(model => ({...model, state: "installed", runtime_ready: true})) as LocalModelStatus[];

async function openReviewFromAction(method: "images.generate" | "images.recognize" | "files.save", installed = readyModels) {
  vi.useFakeTimers();
  const action = {name: "illustrate", description: "Illustrate a note", inputSchema: {type: "object", properties: {}}} as const;
  const source = method === "files.save" ? {...app, revision:4} : imageApp;
  const copy = {...source, manifest: {...source.manifest, actions: [action]}};
  const validate = vi.spyOn(browserApps, "action").mockResolvedValue({});
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  vi.spyOn(models, "getLocalModels").mockResolvedValue(installed);
  const view = render(<BrowserAppFrame app={copy} actions attach={vi.fn()} />);
  const frame = view.container.querySelector("iframe")!.contentWindow!;
  const sent = vi.spyOn(frame, "postMessage");
  const emit = (data: Record<string, unknown>) => act(async () => {
    window.dispatchEvent(new MessageEvent("message", {source: frame, origin: window.location.origin,
      data: {namespace: "cove-spike", documentId: "document", ...data}}));
  });
  await emit({type: "sdk-ready"});
  await emit({type: "registered", names: [action.name]});
  await act(async () => { fireEvent.click(view.getByRole("button", {name: "Run action"})); });
  const invoke = sent.mock.calls.find(([message]) => message.type === "invoke")?.[0];
  expect(invoke).toBeDefined();
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
  if (method === "files.save") {
    await emit({type: "request", id: "save", method, params: {name: "boat.txt", text: "A boat"}});
  } else {
    await emit({type: "request", id: "image", method, params: {prompt: "A boat"}});
  }
  expect(view.getByRole("dialog")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(45_000); });
  expect(view.queryByText(/Action interrupted/)).toBeNull();
  return {view, emit, sent, validate, invokeId: invoke.id};
}

test("a Mac save pauses the action through host review and the sheet, then resumes its remaining time", async () => {
  const original = location.href;
  history.replaceState(null, "", "/apps/tools/main?surface=app-window");
  try {
    const sheet = deferred<boolean>();
    const postMessage = vi.fn().mockReturnValue(sheet.promise);
    vi.stubGlobal("webkit", {messageHandlers:{coveMiniAppWindow:{postMessage}}});
    vi.stubGlobal("URL", class extends URL { static createObjectURL = () => "blob:action"; static revokeObjectURL = vi.fn(); });
    const {view, sent} = await openReviewFromAction("files.save");
    await act(async () => { fireEvent.click(view.getByRole("button", {name:"Download file"})); });
    expect(postMessage).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(view.queryByText(/Action interrupted/)).toBeNull();
    await act(async () => sheet.resolve(false));
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({id:"save", value:{downloaded:false}}), location.origin);
    await act(async () => { await vi.advanceTimersByTimeAsync(9_999); });
    expect(view.queryByText(/Action interrupted/)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(view.getByText(/Action interrupted/)).toBeTruthy();
  } finally {
    history.replaceState(null, "", original);
  }
});

test.each([undefined, 16, 32])("an action shares the native image size (%s) past its ordinary deadline", async sprite_size => {
  vi.spyOn(browserApps, "generateImage").mockResolvedValue({png_base64: "test"});
  const {view, emit, sent, validate, invokeId} = await openReviewFromAction("images.generate", readyModels.map(model => ({...model, sprite_size})));
  await act(async () => { fireEvent.click(view.getByRole("button", {name: "Generate preview"})); });
  await act(async () => { fireEvent.click(view.getByRole("button", {name: "Use this image"})); });
  expect(sent).toHaveBeenCalledWith(expect.objectContaining({id: "image", value: expect.objectContaining({width: sprite_size ?? 512, height: sprite_size ?? 512})}), expect.anything());
  await emit({type: "action-result", id: invokeId, value: {text: "Illustration saved"}});
  expect(validate).toHaveBeenCalledWith(expect.anything(), "illustrate", {result: {text: "Illustration saved"}});
});

test("cancelling image review returns null and restores only the remaining action time", async () => {
  const {view, sent} = await openReviewFromAction("images.recognize");
  await act(async () => { fireEvent.click(view.getByRole("button", {name: "Cancel"})); });
  expect(sent).toHaveBeenCalledWith(expect.objectContaining({id: "image", value: null}), expect.anything());
  await act(async () => { await vi.advanceTimersByTimeAsync(9_999); });
  expect(view.queryByText(/Action interrupted/)).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(view.getByText(/Action interrupted/)).toBeTruthy();
});

test("closing the App document ends the pending action and image review together", async () => {
  const {view, emit, validate, invokeId} = await openReviewFromAction("images.generate");
  await emit({type: "sdk-pagehide"});
  expect(view.queryByRole("dialog")).toBeNull();
  expect(view.getByText(/App closed; inspect saved data/)).toBeTruthy();
  await emit({type: "action-result", id: invokeId, value: {text: "Late result"}});
  expect(validate).toHaveBeenCalledTimes(1);
});

test("an App receives the generated image only after the preview is approved and permission is rechecked", async () => {
  const access = vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  vi.spyOn(models, "getLocalModels").mockResolvedValue(readyModels);
  const generate = vi.spyOn(browserApps, "generateImage").mockResolvedValue({png_base64: "test"});
  const view = render(<BrowserAppFrame app={imageApp} attach={vi.fn()} />);
  const reply = request(view, "images.generate", {prompt: "A boat"});
  const start = await view.findByRole("button", {name: "Generate preview"});
  expect(generate).not.toHaveBeenCalled();
  fireEvent.click(start);
  const share = await view.findByRole("button", {name: "Use this image"});
  expect(generate).toHaveBeenCalledWith(imageApp, "sd", "A boat", expect.any(AbortSignal));
  const response = expect.objectContaining({id: "images.generate", value: expect.objectContaining({dataUrl: "data:image/png;base64,test"})});
  expect(reply).not.toHaveBeenCalledWith(response, expect.anything());
  access.mockRejectedValueOnce(new Error("App settings changed"));
  fireEvent.click(share);
  await view.findByText("App settings changed");
  expect(reply).not.toHaveBeenCalledWith(response, expect.anything());
  fireEvent.click(view.getByRole("button", {name: "Cancel"}));
  await waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({id: "images.generate", value: null}), expect.anything()));
});

test("recognition shares only the approved answer from a host-selected PNG", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  vi.spyOn(models, "getLocalModels").mockResolvedValue(readyModels);
  const recognize = vi.spyOn(browserApps, "recognizeImage").mockResolvedValue({text: "A blue boat"});
  const view = render(<BrowserAppFrame app={imageApp} attach={vi.fn()} />);
  const reply = request(view, "images.recognize", {prompt: "What color?"});
  const input = await view.findByLabelText("PNG for recognition");
  fireEvent.change(input, {target: {files: [new File(["host-only bytes"], "chosen.png", {type: "image/png"})]}});
  fireEvent.click(view.getByRole("button", {name: "Recognize PNG"}));
  const share = await view.findByRole("button", {name: "Share answer"});
  expect(recognize).toHaveBeenCalledWith(imageApp, "vision", "What color?", btoa("host-only bytes"), expect.any(AbortSignal));
  const response = expect.objectContaining({id: "images.recognize", value: {text: "A blue boat"}});
  expect(reply).not.toHaveBeenCalledWith(response, expect.anything());
  fireEvent.click(share);
  await waitFor(() => expect(reply).toHaveBeenCalledWith(response, expect.anything()));
});

test("closing a review aborts inference and ignores a late result", async () => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok: true});
  vi.spyOn(models, "getLocalModels").mockResolvedValue(readyModels);
  let finish!: (result: {png_base64: string}) => void;
  const generate = vi.spyOn(browserApps, "generateImage").mockImplementation(() => new Promise(resolve => {finish = resolve;}));
  const view = render(<BrowserAppFrame app={imageApp} attach={vi.fn()} />);
  const reply = request(view, "images.generate", {prompt: "A boat"});
  fireEvent.click(await view.findByRole("button", {name: "Generate preview"}));
  await waitFor(() => expect(generate).toHaveBeenCalled());
  fireEvent.click(view.getByRole("button", {name: "Cancel"}));
  expect(generate.mock.calls[0]![3].aborted).toBe(true);
  await act(async () => finish({png_base64: "late"}));
  expect(reply).not.toHaveBeenCalledWith(expect.objectContaining({value: expect.objectContaining({dataUrl: expect.any(String)})}), expect.anything());
});

test.each(["approve", "cancel", "cancel during fetch"])("webpage review handles %s", async choice => {
  vi.spyOn(browserApps, "rpc").mockResolvedValue({ok:true});
  const result = {url:"https://example.org/article", title:"Article", text:"Page body"};
  const load = vi.spyOn(browserApps, "readWebpage").mockResolvedValue(result);
  let signal: AbortSignal | undefined;
  if (choice === "cancel during fetch") load.mockImplementation((_app, _url, abort) => {
    signal = abort;
    return new Promise((_resolve, reject) => abort.addEventListener("abort", () => reject(abort.reason)));
  });
  const reader = {...app, grants:["web.readPage"], manifest:{...app.manifest, capabilities:["web.readPage"]}};
  const view = render(<BrowserAppFrame app={reader} attach={vi.fn()} />);
  const reply = request(view, "web.readPage", {url:result.url});
  await view.findByText(result.url);
  expect(load).not.toHaveBeenCalled();
  if (choice !== "cancel") fireEvent.click(view.getByRole("button", {name:"Read and share"}));
  if (choice === "cancel during fetch") await waitFor(() => expect(signal).toBeDefined());
  if (choice !== "approve") fireEvent.click(view.getByRole("button", {name:"Cancel"}));
  await waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({
    id:"web.readPage", value:choice === "approve" ? result : null,
  }), window.location.origin));
  expect(load).toHaveBeenCalledTimes(choice === "cancel" ? 0 : 1);
  if (signal) expect(signal.aborted).toBe(true);
});
