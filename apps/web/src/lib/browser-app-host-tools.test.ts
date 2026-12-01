// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { localVoice, parseHostTool, readTextFile, speakAppText, stopAppSpeech, textFileName } from "./browser-app-host-tools";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
test("host tools reject authority fields, active downloads and oversized or binary text", async () => {
  expect(() => parseHostTool("files.open", {generation: 1})).toThrow("Unexpected");
  for (const name of ["../notes.txt", "a/b.txt", "notes.html", "notes.exe", ".private.txt", "bad\n.txt"])
    expect(() => textFileName(name)).toThrow("plain filename");
  expect(textFileName("\u65e5\u672c\u8a9e.txt")).toBe("\u65e5\u672c\u8a9e.txt");
  expect(() => parseHostTool("files.save", {name: "notes.txt", text: "x".repeat(1048577)})).toThrow("1 MiB");
  expect(() => parseHostTool("speech.speak", {text:"test", language:"ja-JP", rate: Infinity})).toThrow("rate");
  const file = (data: number[]) => ({name:"notes.txt",size:data.length,arrayBuffer:async()=>Uint8Array.from(data).buffer}) as File;
  expect(await readTextFile(file([0xe3,0x81,0x82]))).toEqual({name:"notes.txt",text:"\u3042"});
  await expect(readTextFile(file([0xff]))).rejects.toThrow("UTF-8");
  await expect(readTextFile(file([0]))).rejects.toThrow("Binary");
});

test("speech selects local voices only, isolates owners and clears delayed work on stop", () => {
  vi.useFakeTimers();
  const remote = {lang:"ja-JP",localService:false};
  const local = {lang:"ja-JP",localService:true};
  const synth = {getVoices:vi.fn(()=>[remote,local]),speak:vi.fn(),cancel:vi.fn()};
  vi.stubGlobal("speechSynthesis", synth);
  vi.stubGlobal("SpeechSynthesisUtterance", class {constructor(public text: string) {}});
  expect(localVoice("ja-JP")).toBe(local);
  const first=Symbol(),second=Symbol(), ended=vi.fn();
  const request={method:"speech.speak",text:"\u3053\u3093\u306b\u3061\u306f",language:"ja-JP",rate:1} as const;
  speakAppText(first,request,ended);
  expect(synth.speak.mock.calls[0][0]).toMatchObject({voice:local});
  expect(()=>speakAppText(second,request,vi.fn())).toThrow("Another App");
  stopAppSpeech(second); expect(synth.cancel).not.toHaveBeenCalled();
  stopAppSpeech(first); expect(synth.cancel).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(180001); expect(ended).not.toHaveBeenCalled();
  synth.getVoices.mockReturnValue([remote]);
  expect(()=>speakAppText(first,request,ended)).toThrow("No local voice");
  vi.useRealTimers();
});
