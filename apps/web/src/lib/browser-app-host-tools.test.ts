// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { localVoice, parseHostTool, prepareLocalVoice, readTextFile, speakAppText, stopAppSpeech, textFileName } from "./browser-app-host-tools";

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

test("webpage review shows the URL to fetch and rejects unsupported request options", () => {
  expect(parseHostTool("web.readPage", {url: "https://EXAMPLE.ORG:443/article?q=one#section"}))
    .toEqual({method: "web.readPage", url: "https://example.org/article?q=one"});
  for (const url of ["file:///article", "/article", "https://user@example.org/article"])
    expect(() => parseHostTool("web.readPage", {url})).toThrow("HTTP or HTTPS");
  expect(() => parseHostTool("web.readPage", {url: "https://example.org", headers: {}})).toThrow("Unexpected");
});

test("UTF-8 import preserves a leading byte order mark", async () => {
  const bytes = Uint8Array.from([0xef, 0xbb, 0xbf, 0x61, 0x2c, 0x62]);
  const file = {name: "table.csv", size: bytes.length, arrayBuffer: async () => bytes.buffer} as File;
  expect(await readTextFile(file)).toEqual({name: "table.csv", text: "\uFEFFa,b"});
});

test("speech selects local voices and isolates stopped playback callbacks from its replacement", async () => {
  vi.useFakeTimers();
  const owner = Symbol();
  try {
    const remote = {lang: "ja-JP", localService: false};
    const local = {lang: "ja-JP", localService: true};
    const synth = {
      getVoices: vi.fn(() => [remote, local]),
      speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>(),
      cancel: vi.fn(),
    };
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    expect(localVoice("ja-JP")).toBe(local);
    const other = Symbol();
    const ended = vi.fn();
    const request = {method: "speech.speak", text: "\u3053\u3093\u306b\u3061\u306f", language: "ja-JP", rate: 1} as const;
    const start = speakAppText(owner, request, ended);
    const utterance = synth.speak.mock.calls[0][0];
    expect(utterance).toMatchObject({voice: local});
    const staleStart = utterance.onstart;
    const staleError = utterance.onerror;
    expect(() => speakAppText(other, request, vi.fn())).toThrow("Another App");
    stopAppSpeech(other);
    expect(synth.cancel).not.toHaveBeenCalled();
    const stopped = expect(start).rejects.toThrow("stopped before it started");
    stopAppSpeech(owner);
    await stopped;
    expect(synth.cancel).toHaveBeenCalledTimes(1);

    const replacement = speakAppText(owner, request, ended);
    const replacementUtterance = synth.speak.mock.calls[1][0];
    staleStart?.call(utterance, new Event("start") as SpeechSynthesisEvent);
    staleError?.call(utterance, new Event("error") as SpeechSynthesisErrorEvent);
    replacementUtterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
    await replacement;
    stopAppSpeech(owner);
    expect(synth.cancel).toHaveBeenCalledTimes(2);
    expect(ended).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(vi.getTimerCount()).toBe(0);

    const timeout = expect(speakAppText(owner, request, ended)).rejects.toThrow("did not start in time");
    await vi.advanceTimersByTimeAsync(10000);
    await timeout;
    expect(synth.cancel).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
    synth.getVoices.mockReturnValue([remote]);
    expect(() => speakAppText(owner, request, ended)).toThrow("No local voice");
  } finally {
    stopAppSpeech(owner);
    vi.useRealTimers();
  }
});

test("voice preparation waits for asynchronous device voices and releases its listeners and timers", async () => {
  vi.useFakeTimers();
  try {
    const events = new EventTarget();
    let voices: SpeechSynthesisVoice[] = [];
    const synth = {getVoices: () => voices, addEventListener: events.addEventListener.bind(events), removeEventListener: vi.fn(events.removeEventListener.bind(events))};
    vi.stubGlobal("speechSynthesis", synth);
    let ready = false;
    const preparation = prepareLocalVoice("ja-JP").then(() => { ready = true; });
    await vi.advanceTimersByTimeAsync(200);
    expect(ready).toBe(false);
    voices = [{lang: "ja-JP", localService: true}] as SpeechSynthesisVoice[];
    events.dispatchEvent(new Event("voiceschanged"));
    await preparation;
    expect(ready).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(synth.removeEventListener).toHaveBeenCalledWith("voiceschanged", expect.any(Function));

    voices = [{lang: "ja-JP", localService: false}] as SpeechSynthesisVoice[];
    const unavailable = prepareLocalVoice("ja-JP");
    await vi.advanceTimersByTimeAsync(3000);
    await unavailable;
    expect(localVoice("ja-JP")).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);

    const controller = new AbortController();
    const cancelled = prepareLocalVoice("ja-JP", controller.signal);
    controller.abort();
    await cancelled;
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

test("recognition accepts bounded PNG previews and never fetches app image URLs", () => {
  const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  const request = {prompt: "Describe this picture", image};
  expect(parseHostTool("images.recognize", request)).toEqual({...request, method: "images.recognize"});
  const bytes = Uint8Array.from(atob(image.slice(22)), c => c.charCodeAt(0));
  new DataView(bytes.buffer).setUint32(16, 2049);
  const oversized = image.slice(0,22) + btoa(String.fromCharCode(...bytes));
  for (const invalid of ["https://example.org/a.png", "data:image/svg+xml;base64,AAA=", oversized])
    expect(() => parseHostTool("images.recognize", {...request, image: invalid})).toThrow();
  expect(() => parseHostTool("images.generate", request)).toThrow("Unexpected");
});
