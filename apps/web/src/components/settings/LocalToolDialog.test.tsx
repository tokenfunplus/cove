// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { BrowserApp } from "@/api/browser-apps";
import { runLocalTool } from "@/api/local-models";
import { chooseOption, setupControlTests } from "@/test/control-helpers";
import { LocalToolDialog } from "./LocalToolDialog";

vi.mock("@/api/hooks/useLocalModels", () => ({
  useLocalModels: () => ({data:["slanet-plus","pp-lcnet-doc-ori","pp-ocrv6-small","siglip2-base","qwen3-reranker-06b","gtcrn"]
    .map(id => ({id,name:id,state:"installed",runtime_ready:true}))}),
}));
vi.mock("@/api/local-models", () => ({ runLocalTool: vi.fn() }));
const copy = {id:"copy1",name:"Test App", generation:3,revision:5} as BrowserApp;
const image = "data:image/png;base64,AAAA";
const run = vi.mocked(runLocalTool);
setupControlTests();
afterEach(() => { cleanup(); run.mockReset(); });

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

test("closing the review aborts an in-flight operation", async () => {
  const user = userEvent.setup();
  run.mockImplementationOnce(() => new Promise(() => {}));
  const {unmount} = render(<LocalToolDialog onClose={vi.fn()} app={{copy,request:{method:"local.embed",query:"red circle"},share:vi.fn()}}/>);
  await user.click(screen.getByRole("button",{name:"Run locally"}));
  const signal = run.mock.calls[0][2];
  unmount();
  expect(signal.aborted).toBe(true);
});
