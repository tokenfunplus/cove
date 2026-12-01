// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { BrowserAppFrame } from "./BrowserAppFrame";
import { browserApps, type BrowserApp } from "@/api/browser-apps";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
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
test("closed frames cancel dialogs and inline snapshots cannot invoke host tools", async () => {
  const authorize=vi.spyOn(browserApps,"rpc").mockResolvedValue({ok:true});
  const view=render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  request(view,"files.open"); await view.findByText("Import a text file");
  view.unmount();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  const inline=render(<BrowserAppFrame app={app} attach={vi.fn()} surface="inline" />);
  const before=authorize.mock.calls.length;
  for(const method of ["ui.confirm","ui.toast","files.open","files.save","speech.speak","speech.stop"]) {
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

test("speech starts only from the host button and is stopped when the App closes", async () => {
  vi.spyOn(browserApps,"rpc").mockResolvedValue({ok:true});
  const synth={getVoices:()=>[{lang:"ja-JP",localService:true}],speak:vi.fn(),cancel:vi.fn()};
  vi.stubGlobal("speechSynthesis",synth);
  vi.stubGlobal("SpeechSynthesisUtterance",class {constructor(public text:string){}});
  const view=render(<BrowserAppFrame app={app} attach={vi.fn()} />);
  const reply=request(view,"speech.speak",{text:"\u3053\u3093\u306b\u3061\u306f",language:"ja-JP"});
  await view.findByText("Read aloud on this device");
  expect(synth.speak).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button",{name:"Start reading"}));
  await waitFor(()=>expect(reply).toHaveBeenCalledWith(expect.objectContaining({value:{started:true}}),window.location.origin));
  expect(synth.speak).toHaveBeenCalledTimes(1);
  view.unmount(); expect(synth.cancel).toHaveBeenCalledTimes(1);
});
