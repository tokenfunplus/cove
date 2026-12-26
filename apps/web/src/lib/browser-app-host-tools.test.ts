// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { appSpeechBusy, localVoice, parseHostTool, prepareLocalVoice, readTextFile, speakAppText, stopAppSpeech, textFileName } from "./browser-app-host-tools";
import { bitcrushSpeech } from "./speech-bitcrusher";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
test("only managed speech accepts a finite bitcrusher strength, independently of tone", () => {
  const read = (bitcrusher: unknown) => parseHostTool("speech.read", {text: "Hello", bitcrusher});
  expect(read(undefined)).not.toHaveProperty("bitcrusher");
  for (const bitcrusher of [0, 0.64, 1]) expect(read(bitcrusher)).toMatchObject({bitcrusher});
  expect(parseHostTool("speech.read", {text: "Hello", tone: "calm", bitcrusher: .25}))
    .toMatchObject({tone: "calm", bitcrusher: .25});
  for (const strength of [-0.001, 1.001, Infinity, -Infinity, NaN, "0.5", null, true, {}])
    expect(() => read(strength)).toThrow("bitcrusher");
  expect(() => parseHostTool("speech.speak", {text: "Hello", language: "en", bitcrusher: .25})).toThrow("Unexpected");
});

test("bitcrushing preserves quiet voices, isolated silent channels and bounded peaks", () => {
  const process = (scale: number, strength: number) => {
    const voice = Float32Array.from({length: 480}, (_, i) => scale * Math.sin(i / 5));
    const silence = new Float32Array(voice.length);
    const buffer = {sampleRate: 48000, numberOfChannels: 2, getChannelData: (ch: number) => ch ? silence : voice};
    bitcrushSpeech(buffer as AudioBuffer, strength);
    expect(silence.every(sample => sample === 0)).toBe(true);
    expect(voice.every(sample => Number.isFinite(sample) && Math.abs(sample) <= 1)).toBe(true);
    return voice;
  };
  const normal = process(.5, .64);
  const quiet = process(.5 / 16, .64);
  expect(quiet.map(sample => sample * 16)).toEqual(normal);
  expect(normal).not.toEqual(process(.5, 0));
  expect(process(0, 1).every(sample => sample === 0)).toBe(true);
  expect(process(1, 1).some(sample => sample !== 0)).toBe(true);
});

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

test("camera references are copied from a bounded local RGBA buffer only", () => {
  const input = {width: 2, height: 1, opacity: 30, pixels: new Uint8ClampedArray(8)};
  const parse = (reference: unknown) => parseHostTool("camera.capture", {reference});
  const request = parse(input);
  if (request.method !== "camera.capture") throw Error();
  expect(request.reference).toEqual(input);
  input.pixels[0] = 255;
  expect(request.reference?.pixels[0]).toBe(0);
  for (const extra of [
    {opacity: 0}, {opacity: 91}, {opacity: 2.3}, {height: 0}, {height: 1.5}, {width: "2"},
    {width: 641, pixels: new Uint8ClampedArray(4*641)}, {pixels: new Uint8Array(8)},
    {pixels: new Uint8ClampedArray(9).subarray(1)}, {pixels: new Uint8ClampedArray(7)},
    {url: "https://example.org/frame.jpg"}, {pixels: "data:image/png;base64,/9j/"},
  ]) expect(() => parse({...input, ...extra})).toThrow("RGBA reference");
  expect(() => parseHostTool("camera.capture", {reference: input, effect: "film"})).toThrow("separately");
});

test("camera capture defaults and bounds apply to the entire set of stills", () => {
  const method = "camera.capture";
  expect(parseHostTool(method, {})).toStrictEqual({method, count: 1, intervalMs: 3000, mirror: false});
  const options = {count: 4, intervalMs: 0, mirror: true, cues: ["A", "B", "C", "\u{1f338}".repeat(64)]};
  expect(parseHostTool(method, options)).toEqual({method, ...options});
  expect(parseHostTool(method, {intervalMs: 10000})).toMatchObject({intervalMs: 10000});
  for (const voiceLanguage of ["zh-CN", "ja-JP", "en-US"]) {
    for (const effect of ["none", "sakura", "hearts", "sparkle", "bubbles", "confetti", "film", "rainbow", "snow"]) {
      const enhanced = {...options, voiceLanguage, effect, sound: effect !== "none", voiceEngine: "local", faceMasks: [5,14]};
      expect(parseHostTool(method, enhanced)).toStrictEqual({method, ...enhanced});
    }
  }
  for (const input of [
    {count: null}, {count: "1"}, {count: 0}, {count: 5}, {count: 1.1}, {count: NaN},
    {intervalMs: -1}, {intervalMs: 10001}, {intervalMs: Infinity}, {intervalMs: 0.5}, {intervalMs: "0"},
    {mirror: 1}, {mirror: null}, {cues: null}, {cues: "A"}, {cues: [1]}, {cues: Array(1)},
    {cues: Array(5).fill("A")}, {cues: ["\u65e5".repeat(65)]}, {cues: ["A\nB"]},
    {voiceLanguage: null}, {voiceLanguage: "en"}, {voiceLanguage: "fr-FR"}, {voiceLanguage: ["ja-JP"]},
    {voiceEngine: "local"}, {voiceLanguage: "en-US", voiceEngine: "remote"},
    {faceMasks: [0,3]}, {faceMasks: [15,0]}, {faceMasks: [2.5,4]}, {faceMasks: [-1,1]},
    {faceMasks: [1]}, {faceMasks: [1,2,4]}, {faceMasks: ["1",2]}, {faceMasks: Array(2)}, {faceMasks: null},
    {beauty: [[3,2,1,0]]}, {beauty: [Array(4),Array(4)]}, {beauty: [null,null]},
    {beauty: [[1,1,1,1],[1,2,100.1,0]]}, {beauty: [[-1,0,0,0],[1,1,1,1]]},
    {beauty: [[0,0,0,0],[0,0,0,"1"]]}, {backdrop: "https://example.org/file"}, {backdrop: null},
    {backdrop: new Uint8ClampedArray(4)}, {backdrop: new Uint8Array(960*640*4)},
    {widePortrait:true}, {backdrop:new Uint8ClampedArray(960*640*4),widePortrait:1},
    {sound: null}, {sound: "false"}, {sound: 1}, {effect: null}, {effect: "unknown"}, {effect: ["snow"]},
    {approved: true}, {deviceId: "default"}, {stream: true}, {audio: true},
  ]) expect(() => parseHostTool(method, input)).toThrow();
});

test("preview takes a copy of bounded numbers and cannot be combined with portrait processing", () => {
  const method = "camera.capture";
  const look = {zoom:2, warmth:-60, contrast:150, exposure:.7};
  const parsed = parseHostTool(method,{count:3,look,timerSeconds:10,highResolution:true});
  look.zoom = 20;
  expect(parsed).toMatchObject({count:3,timerSeconds:10,highResolution:true,
    look:{zoom:2,warmth:-60,contrast:150,exposure:.7,saturation:100,grain:0,vignette:0,fade:0}});
  for (const input of [
    {look}, {look:null}, {look:[]}, {look:{shader:"x"}}, {look:{warmth:"2"}}, {look:{contrast:NaN}},
    {look:{zoom:.9}}, {look:{grain:-1}}, {look:{exposure:Infinity}}, {look:{},effect:"snow"},
    {look:{},faceMasks:[1,2]}, {timerSeconds:1}, {timerSeconds:"3"}, {highResolution:1},
  ]) expect(() => parseHostTool(method,input)).toThrow();
});

test("camera review freezes the two sets of levels and the local backdrop", () => {
  const beauty = [[20,30,0,10],[1,2,3,100]];
  const backdrop = new Uint8ClampedArray(960*640*4);
  const request = parseHostTool("camera.capture",{beauty,backdrop});
  beauty[1][3] = 0;
  backdrop[0] = 200;
  if (request.method !== "camera.capture") throw new Error("Camera required.");
  expect(request.beauty?.[1][3]).toBe(100);
  expect(request.backdrop?.[0]).toBe(0);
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
    expect(appSpeechBusy()).toBe(true);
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
    expect(appSpeechBusy()).toBe(false);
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
