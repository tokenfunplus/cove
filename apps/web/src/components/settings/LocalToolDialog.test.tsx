// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { BrowserApp } from "@/api/browser-apps";
import { runLocalTool } from "@/api/local-models";
import { chooseOption, setupControlTests } from "@/test/control-helpers";
import { LocalToolDialog } from "./LocalToolDialog";
import { LocalToolResults } from "./LocalToolResults";

vi.mock("@/api/hooks/useLocalModels", () => ({
  useWordTimingLocales: (enabled: boolean) => ({data: enabled ? ["fr_FR", "en_US"] : []}),
  useLocalModels: () => ({data:["slanet-plus","pp-lcnet-doc-ori","pp-ocrv6-small","siglip2-base","qwen3-reranker-06b","gtcrn","sam21-tiny",...extraModels]
    .map(id => ({id,name:id,state:"installed",runtime_ready:true,role:id==="whisper-small-int8"?"transcription":undefined}))}),
}));
vi.mock("@/api/local-models", () => ({ runLocalTool: vi.fn() }));
vi.mock("./LocalModelControl", () => ({LocalModelControl: ({id}: {id: string}) => <span>Install {id}</span>}));
const copy = {id:"copy1",name:"Test App", generation:3,revision:5} as BrowserApp;
const image = "data:image/png;base64,AAAA";
const run = vi.mocked(runLocalTool);
const extraModels: string[] = [];
setupControlTests();
afterEach(() => { cleanup(); vi.restoreAllMocks(); run.mockReset(); extraModels.length = 0; });

function mockAudioPreview() {
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:preview");
    static revokeObjectURL = vi.fn();
  });
}

test("Find speech can add timed text to a draft with no Mini App or managed model installed", async () => {
  const user = userEvent.setup();
  mockAudioPreview();
  const useText = vi.fn(() => true);
  run.mockResolvedValueOnce({segments:[{text:"One ",start:0,end:0.3},{text:"two.",start:0.4,end:0.8}]});
  render(<LocalToolDialog onClose={vi.fn()} initialMethod="local.segments" onUseText={useText}/>);
  expect(screen.getByText("Install silero-vad")).toBeTruthy();
  await user.click(screen.getByRole("checkbox",{name:/Include a transcript/}));
  expect(screen.queryByText("Install silero-vad")).toBeNull();
  await user.upload(screen.getByLabelText("Local input"),new File(["audio"],"recording.wav",{type:"audio/wav"}));
  await vi.waitFor(() => expect(screen.getByRole("button",{name:"Run locally"}).hasAttribute("disabled")).toBe(false));
  expect(run).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button",{name:"Run locally"}));
  const word = await screen.findByRole("textbox",{name:"Selected word"});
  expect((word as HTMLInputElement).value).toBe("One");
  await user.clear(word);
  await user.type(word,"First one");
  await user.click(await screen.findByRole("button",{name:"Add to draft"}));
  expect(useText).toHaveBeenCalledWith("First one two.");
});

test.each(["local.layout","local.segments"] as const)("%s preserves indentation and trailing newlines in drafts", async method => {
  const user = userEvent.setup();
  const useText = vi.fn(() => true);
  const speech = method === "local.segments";
  extraModels.push("pp-doclayout-v3","silero-vad","whisper-small-int8");
  mockAudioPreview();
  const lines = ["    First","    Second\n"];
  run.mockResolvedValueOnce(speech
    ? {segments:lines.map((text,i) => ({text,start:i,end:i+1}))}
    : {regions:lines.map(text => ({text,label:"Text",score:1,box:[0,0,1,1]}))});
  render(<LocalToolDialog onClose={vi.fn()} initialMethod={method} onUseText={useText}/>);
  await user.click(screen.getByRole("checkbox",{name:speech ? /Include a transcript/ : /Include recognized text/}));
  await user.upload(screen.getByLabelText("Local input"),new File(["input"],speech ? "recording.wav" : "page.png"));
  // FileReader may still be active when user.upload finishes dispatching events.
  const button = await screen.findByRole("button",{name:"Run locally"});
  expect(button.hasAttribute("disabled")).toBe(false);
  await user.click(button);
  if (speech) expect(run.mock.calls[0]?.[1].transcriber).toBe("whisper-small-int8");
  await user.click(await screen.findByRole("button",{name:"Add to draft"}));
  expect(useText).toHaveBeenCalledWith(lines.join("\n"));
});

test("only a successful empty transcript can be shared when no words are returned", async () => {
  const user = userEvent.setup();
  mockAudioPreview();
  const share = vi.fn();
  run.mockResolvedValueOnce({}).mockResolvedValueOnce({segments:[]});
  render(<LocalToolDialog onClose={vi.fn()} app={{copy,request:{method:"local.segments",transcribe:true,audio:"data:audio/wav;base64,AAAA"},share}}/>);
  await user.click(screen.getByRole("button",{name:"Run locally"}));
  const send = {name:"Share result with Test App"};
  expect((await screen.findByRole("button",send)).hasAttribute("disabled")).toBe(true);
  await user.click(screen.getByRole("button",{name:"Run again"}));
  expect((await screen.findByRole("status")).textContent).toContain("No words detected");
  expect(share).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button",send));
  expect(share).toHaveBeenCalledExactlyOnceWith({segments:[]});
});

test("running again resets the selected word and its separators", async () => {
  const user = userEvent.setup();
  mockAudioPreview();
  run.mockResolvedValueOnce({segments:[{text:"One ",start:0,end:0.3},{text:"two",start:0.3,end:0.6}]})
    .mockResolvedValueOnce({segments:[{text:"Again",start:0,end:0.5}]});
  render(<LocalToolDialog onClose={vi.fn()} app={{copy,request:{method:"local.segments",transcribe:true,audio:"data:audio/wav;base64,AAAA"},share:vi.fn()}}/>);
  await user.click(screen.getByRole("button",{name:"Run locally"}));
  await user.click(await screen.findByRole("button",{name:"Run again"}));
  expect((await screen.findByRole("textbox",{name:"Selected word"}) as HTMLInputElement).value).toBe("Again");
});

test("a reviewed transcript can use installed system speech without a model download", async () => {
  const user = userEvent.setup();
  mockAudioPreview();
  const share = vi.fn();
  const segments = [{text:" Hello\n", start:0, end:0.42}];
  run.mockResolvedValueOnce({segments});
  render(<LocalToolDialog onClose={vi.fn()} app={{copy,request:{method:"local.segments",transcribe:true,audio:"data:audio/wav;base64,AAAA"},share}}/>);
  expect(screen.queryByText("Install silero-vad")).toBeNull();
  expect(run).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button",{name:"Run locally"}));
  expect(run.mock.calls[0]?.[1].transcriber).toBe("word-timing-en_US");
  expect(share).not.toHaveBeenCalled();
  const word = await screen.findByRole("textbox",{name:"Selected word"});
  const send = screen.getByRole("button",{name:"Share result with Test App"});
  fireEvent.change(word,{target:{value:" "}});
  expect(send.hasAttribute("disabled")).toBe(true);
  fireEvent.change(word,{target:{value:"Hello!"}});
  await user.click(send);
  expect(share).toHaveBeenCalledWith({segments:[{text:" Hello!\n",start:0,end:0.42}]});
});

test("correcting adjacent Chinese words does not insert spaces or move timestamps", async () => {
  const user = userEvent.setup();
  const update = vi.fn();
  const segments = [{text:"\u4f60",start:0,end:0.4},{text:"\u53f7",start:0.5,end:1}];
  render(<LocalToolResults result={{segments}} update={update} seek={vi.fn()} passages={[]} busy={false} timed/>);
  await user.click(screen.getByRole("button",{name:"\u53f7"}));
  fireEvent.change(screen.getByRole("textbox",{name:"Selected word"}),{target:{value:"\u597d"}});
  expect(update).toHaveBeenCalledWith({segments:[segments[0],{text:"\u597d",start:0.5,end:1}]});
});

test("spacing on each side can be removed and restored independently after retyping", async () => {
  const user = userEvent.setup();
  mockAudioPreview();
  const share = vi.fn();
  run.mockResolvedValueOnce({segments:[{text:"  Hello\n",start:0,end:1}]});
  render(<LocalToolDialog onClose={vi.fn()} app={{copy,request:{method:"local.segments",transcribe:true,audio:"data:audio/wav;base64,AAAA"},share}}/>);
  await user.click(screen.getByRole("button",{name:"Run locally"}));
  const word = await screen.findByRole("textbox",{name:"Selected word"});
  const before = screen.getByRole("checkbox",{name:"Keep spacing before"});
  await user.click(before);
  await user.click(screen.getByRole("checkbox",{name:"Keep spacing after"}));
  await user.clear(word);
  const send = screen.getByRole("button",{name:"Share result with Test App"});
  expect(send.hasAttribute("disabled")).toBe(true);
  await user.type(word,"Hi");
  await user.click(before);
  await user.click(send);
  expect(share).toHaveBeenCalledExactlyOnceWith({segments:[{text:"  Hi",start:0,end:1}]});
});

test("reviewers can remove a space before Chinese punctuation without changing word timings", async () => {
  const user = userEvent.setup();
  mockAudioPreview();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  const share = vi.fn();
  const segments = [
    {text:"\u597d",start:0,end:0.42},
    {text:" \uff0c",start:0.42,end:0.84},
    {text:"\u4eca",start:0.84,end:1.02},
  ];
  run.mockResolvedValueOnce({segments});
  render(<LocalToolDialog onClose={vi.fn()} app={{copy,request:{method:"local.segments",transcribe:true,audio:"data:audio/wav;base64,AAAA"},share}}/>);
  await user.click(screen.getByRole("button",{name:"Run locally"}));
  await user.click(await screen.findByRole("button",{name:"\uff0c"}));
  const before = screen.getByRole("checkbox",{name:"Keep spacing before"});
  expect(before.getAttribute("aria-checked")).toBe("true");
  await user.click(before);
  await user.click(screen.getByRole("button",{name:"\u4eca"}));
  expect(screen.queryByRole("checkbox",{name:"Keep spacing before"})).toBeNull();
  await user.click(screen.getByRole("button",{name:"\uff0c"}));
  expect(screen.getByRole("checkbox",{name:"Keep spacing before"}).getAttribute("aria-checked")).toBe("false");
  await user.click(screen.getByRole("button",{name:"Share result with Test App"}));
  expect(share).toHaveBeenCalledExactlyOnceWith({segments:[segments[0],{text:"\uff0c",start:0.42,end:0.84},segments[2]]});
});

test("time-aligned words support local playback, paging and corrections without moving boundaries", async () => {
  const user = userEvent.setup();
  const seek = vi.fn(), update = vi.fn();
  const segments = Array.from({length:73}, (_,i) => ({text:"word "+i, start:i, end:i+.5}));
  render(<LocalToolResults result={{segments}} update={update} seek={seek} passages={[]} busy={false} timed/>);
  await user.click(screen.getByRole("button",{name:"word 7"}));
  expect(seek).toHaveBeenCalledWith(7);
  fireEvent.change(screen.getByRole("textbox",{name:"Selected word"}), {target:{value:"um"}});
  expect(update).toHaveBeenCalledWith({segments:segments.map((s,i)=>i===7?{...s,text:"um"}:s)});
  await user.click(screen.getByRole("button",{name:"Next"}));
  expect(screen.getByRole("status").textContent).toBe("73–73 of 73");
  expect(screen.getByRole("button",{name:"word 72"}).getAttribute("aria-pressed")).toBe("true");
  expect(seek).toHaveBeenCalledTimes(1);
});

test("review an App table, edit a value, then explicitly share only the result", async () => {
  const user = userEvent.setup();
  const share = vi.fn();
  const cell = {row:0,column:0,rowSpan:1,columnSpan:1,box:[0,0,1,1] as [number,number,number,number],text:"I2"};
  run.mockResolvedValueOnce({cells:[cell]});
  render(<LocalToolDialog onClose={vi.fn()} app={{copy,request:{method:"local.table",image,readText:true},share}}/>);
  expect(run).not.toHaveBeenCalled();
  expect(screen.queryByRole("combobox")).toBeNull();
  await user.click(screen.getByRole("button",{name:"Run locally"}));
  expect(run).toHaveBeenCalledWith("local.table",{file:{name:"input.png",data:"AAAA"},readText:true},expect.any(AbortSignal),copy);
  const input = await screen.findByRole("textbox",{name:"Row 1, column 1"});
  await user.clear(input);
  await user.type(input,"12");
  expect(share).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button",{name:"Share result with Test App"}));
  expect(share).toHaveBeenCalledWith({cells:[{...cell,text:"12"}]});
});

test("feed the oriented PNG to the next model without reselecting the source", async () => {
  const user = userEvent.setup();
  run.mockResolvedValueOnce({dataUrl:image,angle:90}).mockResolvedValueOnce({cells:[]});
  render(<LocalToolDialog onClose={vi.fn()} initialMethod="local.orient"/>);
  await user.upload(screen.getByLabelText("Local input"),new File(["image"],"page.jpg",{type:"image/jpeg"}));
  await user.click(await screen.findByRole("button",{name:"Run locally"}));
  await chooseOption(user,await screen.findByRole("combobox",{name:"Use result in"}),"Extract a table");
  await user.click(await screen.findByRole("button",{name:"Run locally"}));
  expect(run).toHaveBeenLastCalledWith("local.table",{file:{name:"input.png",data:"AAAA"}},expect.any(AbortSignal),undefined);
});

test("audio previews use a fixed media type even when the file reports a different one", async () => {
  const user = userEvent.setup();
  const create = vi.fn((_blob: Blob) => "blob:preview");
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = vi.fn();
  });
  render(<LocalToolDialog onClose={vi.fn()} initialMethod="local.denoise"/>);
  const file = new File(["audio"], "clip.m4a", {type:"audio/unknown"});
  await user.upload(screen.getByLabelText("Local input"), file);
  await vi.waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({type:"audio/mp4"})));
});

test("a PDF requires a fresh page preview before running the granted tool", async () => {
  const user = userEvent.setup();
  const share = vi.fn();
  run.mockResolvedValueOnce({dataUrl:image}).mockResolvedValueOnce({dataUrl:image}).mockResolvedValueOnce({cells:[]});
  render(<LocalToolDialog onClose={vi.fn()} app={{copy,request:{method:"local.table",readText:true},share}}/>);
  await user.upload(screen.getByLabelText("Local input"),new File(["%PDF-1.4"],"sample.pdf",{type:"application/pdf"}));
  const first = await screen.findByAltText("PDF page 1 preview");
  const button = screen.getByRole("button",{name:"Run locally"}) as HTMLButtonElement;
  expect(run).toHaveBeenCalledWith("local.table",{file:expect.anything(),page:1,previewPage:true},expect.any(AbortSignal),copy);
  expect(button.disabled).toBe(true);
  fireEvent.load(first);
  expect(button.disabled).toBe(false);
  fireEvent.change(screen.getByLabelText("PDF page"),{target:{value:"2"}});
  expect(screen.queryByAltText("PDF page 1 preview")).toBeNull();
  expect(button.disabled).toBe(true);
  fireEvent.load(await screen.findByAltText("PDF page 2 preview"));
  expect(run).toHaveBeenLastCalledWith("local.table",{file:expect.anything(),page:2,previewPage:true},expect.any(AbortSignal),copy);
  await user.click(button);
  expect(run).toHaveBeenLastCalledWith("local.table",{file:expect.objectContaining({name:"input.pdf"}),page:2,readText:true},expect.any(AbortSignal),copy);
  expect(share).not.toHaveBeenCalled();
});

test("keyboard users can select a cutout point and run the tool", async () => {
  const user = userEvent.setup();
  run.mockResolvedValueOnce({dataUrl:image});
  render(<LocalToolDialog onClose={vi.fn()} initialMethod="local.cutout"/>);
  await user.upload(screen.getByLabelText("Local input"),new File(["image"],"item.png",{type:"image/png"}));
  const x = await screen.findByLabelText("From left (%)");
  x.focus();
  await user.keyboard("{Control>}a{/Control}25{Tab}{Control>}a{/Control}75{Tab}{Enter}");
  const button = screen.getByRole("button",{name:"Run locally"});
  button.focus();
  await user.keyboard("{Enter}");
  expect(run).toHaveBeenCalledWith("local.cutout",expect.objectContaining({points:[{x:0.25,y:0.75,exclude:false}]}),expect.any(AbortSignal),undefined);
});

test("closing the review aborts an in-flight operation", async () => {
  const user = userEvent.setup();
  run.mockImplementationOnce(() => new Promise(() => {}));
  const {unmount} = render(<LocalToolDialog onClose={vi.fn()} app={{copy,request:{method:"local.embed",query:"red circle"},share:vi.fn()}}/>);
  await user.click(screen.getByRole("button",{name:"Run locally"}));
  const signal = run.mock.calls[0][2];
  unmount();
  expect(signal.aborted).toBe(true);
});
