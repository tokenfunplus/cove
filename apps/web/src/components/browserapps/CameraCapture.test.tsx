// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { SpeechConfiguration } from "@cove/api-contract";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { LocalServiceError } from "@/api/client";
import * as models from "@/api/speech";
import { cameraModels } from "./CameraCaptureVoices";
import type { CameraCaptureRequest } from "@/lib/browser-app-host-tools";
import { cameraLook } from "@/lib/camera-look";
import * as reader from "@/lib/read-file-base64";
import * as effects from "./camera-effect-art";
import { CameraCapture } from "./CameraCapture";

// Keep animation frames off the shutter's fake clock and snapshot canvas.
vi.mock("./camera-face-live", () => ({
  mountFaces: () => ({setBeauty: vi.fn(), stop: vi.fn()}),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function booth(options: Partial<CameraCaptureRequest> = {}, authorizeSpeech?: () => Promise<void>, speechApp?: BrowserApp) {
  vi.useFakeTimers();
  const controller = new AbortController();
  const track = Object.assign(new EventTarget(), {kind: "video", readyState: "live", stop: vi.fn()});
  const stream = {getTracks: () => [track]} as unknown as MediaStream;
  const getUserMedia = vi.fn<() => Promise<MediaStream>>().mockResolvedValue(stream);
  const activation = {isActive: true};
  vi.stubGlobal("navigator", {mediaDevices: {getUserMedia}, userActivation: activation});
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  const drawImage = vi.fn();
  const setTransform = vi.fn();
  const putImageData = vi.fn(), clearRect = vi.fn();
  const createImageData = (w: number, h: number) => ({data: new Uint8ClampedArray(w*h*4)});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue({drawImage, setTransform, createImageData, putImageData, clearRect} as unknown as CanvasRenderingContext2D);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback =>
    callback(new Blob(["jpeg"], {type: "image/jpeg"})));
  const read = vi.spyOn(reader, "readFileBase64").mockResolvedValue("anBlZw==");
  const finish = vi.fn(), error = vi.fn();
  const request: CameraCaptureRequest = {method: "camera.capture", count: 1, intervalMs: 0, ...options};
  const view = render(<CameraCapture appName="Portrait Studio" request={request}
    signal={controller.signal} onFinish={finish} onError={error} authorizeSpeech={authorizeSpeech} speechApp={speechApp} />);
  const video = screen.getByLabelText("Camera preview") as HTMLVideoElement;
  Object.defineProperties(video, {
    videoWidth: {value: 2400, configurable:true}, videoHeight: {value: 1800, configurable:true},
    readyState: {value: 4, configurable:true},
  });
  return {controller, track, stream, getUserMedia, activation, play, drawImage, setTransform, putImageData, clearRect, encode, read, finish, error, video, view, request};
}

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

async function start() {
  await act(async () => { fireEvent.click(screen.getByRole("button", {name: "Start"})); });
}

function deviceSpeech() {
  const voices = [
    {lang: "en-US", localService: false}, {lang: "ja-JP", localService: true},
    {lang: "en-US", localService: true}, {lang: "zh-CN", localService: false},
  ];
  const speech = Object.assign(new EventTarget(), {
    getVoices: vi.fn(() => voices), speaking: false, pending: false, paused: false,
    speak: vi.fn((utterance: SpeechSynthesisUtterance) => utterance.onstart?.({} as SpeechSynthesisEvent)),
    cancel: vi.fn(),
  });
  vi.stubGlobal("speechSynthesis", speech);
  vi.stubGlobal("SpeechSynthesisUtterance", class {
    constructor(public text: string) {}
  });
  return speech;
}

test("one approved session reads each local cue on time with the shutter muted", async () => {
  const audio = vi.fn();
  vi.stubGlobal("AudioContext", audio);
  const speech = deviceSpeech();
  const authorize = vi.fn(async () => {});
  const cues = ["Wave", "Turn", "Laugh", "Smile"];
  const b = booth({voiceLanguage: "en-US", count: 4, sound: false, cues}, authorize);
  expect(screen.getByRole("checkbox", {name: /English/})).toBeTruthy();
  expect(authorize).not.toHaveBeenCalled();
  expect(speech.getVoices).not.toHaveBeenCalled();
  await start();
  expect(authorize).toHaveBeenCalledOnce();
  expect(audio).not.toHaveBeenCalled();
  for (const cue of cues) {
    expect(speech.speak).toHaveBeenLastCalledWith(expect.objectContaining({
      text: cue, lang: "en-US", voice: {lang: "en-US", localService: true},
    }));
    await advance(900);
  }
  expect(speech.speak).toHaveBeenCalledTimes(4);
  expect(speech.cancel).toHaveBeenCalledTimes(4);
  await advance(120);
  expect(b.finish).toHaveBeenCalledOnce();
});

test("the review mute option skips voice authorization but keeps the visual cue", async () => {
  const speech = deviceSpeech();
  const authorize = vi.fn(async () => {});
  const cue = "\u30d4\u30fc\u30b9";
  const b = booth({voiceLanguage: "ja-JP", cues: [cue]}, authorize);
  fireEvent.click(screen.getByRole("checkbox", {name: /Japanese/}));
  await start();
  expect(screen.getByText(cue)).toBeTruthy();
  await advance(1100);
  expect(authorize).not.toHaveBeenCalled();
  expect(speech.speak).not.toHaveBeenCalled();
  expect(b.finish).toHaveBeenCalledOnce();
});

test.each(["missing", "denied", "remote", "busy", "error"])(
  "a %s speech service leaves the camera usable and explains silent capture", async cause => {
    const speech = deviceSpeech();
    speech.pending = cause === "busy";
    if (cause === "error") speech.speak.mockImplementation(() => { throw new Error("Device unavailable"); });
    const authorize = async () => { if (cause === "denied") throw new Error("Revoked"); };
    const b = booth({
      intervalMs: 4000, voiceLanguage: cause === "remote" ? "zh-CN" : "en-US", cues: ["Wave"],
    }, cause === "missing" ? undefined : authorize);
    await start();
    await advance(3010);
    expect(screen.getByText(/Voice off/)).toBeTruthy();
    if (cause === "remote") expect(screen.getByText(/No local Mandarin/)).toBeTruthy();
    if (cause !== "error") expect(speech.speak).not.toHaveBeenCalled();
    await advance(1200);
    expect(speech.cancel).not.toHaveBeenCalled();
    expect(b.finish).toHaveBeenCalledOnce();
    expect(b.error).not.toHaveBeenCalled();
  });

test("a long countdown reads only numbers that do not overlap a pose cue", async () => {
  const speech = deviceSpeech();
  booth({voiceLanguage: "en-US", intervalMs: 5000, cues: ["Look at the camera"]}, async () => {});
  await start();
  await advance(2250);
  expect(speech.speak).toHaveBeenCalledOnce();
  speech.speak.mock.calls[0][0].onend?.({} as SpeechSynthesisEvent);
  await advance(800);
  speech.speak.mock.calls[1][0].onend?.({} as SpeechSynthesisEvent);
  await advance(1000);
  expect(speech.speak.mock.calls.map(([u]) => u.text)).toEqual(["Look at the camera", "2", "1"]);
});

test("an unstarted countdown number expires without silencing its replacement", async () => {
  const speech = deviceSpeech();
  speech.speak.mockImplementationOnce(() => {});
  const b = booth({voiceLanguage: "en-US", intervalMs: 5000}, async () => {});
  await start();
  await advance(2999);
  const three = speech.speak.mock.calls[0][0];
  const staleStart = three.onstart;
  expect(three.text).toBe("3");
  expect(speech.cancel).not.toHaveBeenCalled();
  await advance(1);
  expect(speech.cancel).toHaveBeenCalledOnce();
  expect(speech.speak.mock.calls.map(([u]) => u.text)).toEqual(["3", "2"]);
  staleStart?.call(three, new Event("start") as SpeechSynthesisEvent);
  speech.speak.mock.calls[1][0].onend?.({} as SpeechSynthesisEvent);
  await advance(1000);
  expect(speech.speak.mock.lastCall![0].text).toBe("1");
  await advance(1120);
  expect(b.finish).toHaveBeenCalledOnce();
});

test("delayed voice discovery skips expired cues and never delays a frame", async () => {
  const speech = deviceSpeech();
  const b = booth({voiceLanguage: "zh-CN", count: 2, cues: ["First", "Second"]}, async () => {});
  await start();
  await advance(1000);
  expect(b.drawImage).toHaveBeenCalledOnce();
  expect(speech.speak).not.toHaveBeenCalled();
  speech.getVoices().push({lang: "zh-CN", localService: true});
  await act(async () => { speech.dispatchEvent(new Event("voiceschanged")); });
  expect(speech.speak).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({text: "Second"}));
  expect(screen.queryByText(/Waiting for local voice/)).toBeNull();
  await advance(1000);
  expect(b.finish).toHaveBeenCalledOnce();
});

test("a late speech grant after final capture cannot start a reader", async () => {
  const speech = deviceSpeech();
  let grant!: () => void;
  const b = booth({voiceLanguage: "en-US", cues: ["Wave"]}, () => new Promise(resolve => { grant = resolve; }));
  await start();
  await advance(1100);
  expect(b.finish).toHaveBeenCalledOnce();
  await act(async () => grant());
  expect(speech.getVoices).not.toHaveBeenCalled();
  expect(speech.speak).not.toHaveBeenCalled();
});

test("revoking only the speech grant stops the current cue and all later cues", async () => {
  const speech = deviceSpeech();
  const b = booth({count: 2, voiceLanguage: "en-US", cues: ["Wave", "Smile"]}, async () => {});
  await start();
  expect(speech.speak).toHaveBeenCalledOnce();
  b.view.rerender(<CameraCapture appName="Portrait Studio" request={b.request}
    signal={b.controller.signal} onFinish={b.finish} onError={b.error} />);
  expect(speech.cancel).toHaveBeenCalledOnce();
  expect(screen.getByText(/Voice off/)).toBeTruthy();
  await advance(2000);
  expect(speech.speak).toHaveBeenCalledOnce();
  expect(b.finish).toHaveBeenCalledOnce();
});

test("an alignment frame stays inside the live image and out of the reviewed exposure", async () => {
  const reference = {width: 16, height: 9, pixels: new Uint8ClampedArray(16*9*4).fill(255), opacity: 32};
  const b = booth({reference, timerSeconds: 0});
  Object.defineProperties(b.video, {clientWidth:{value:600}, clientHeight:{value:300}});
  expect(b.getUserMedia).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByRole("button",{name:"Open camera"})); });
  await advance(3000);
  expect(b.encode).not.toHaveBeenCalled();
  const layer = screen.getByLabelText("App reference frame");
  expect(layer.style.opacity).toBe("0.32");
  expect(layer.style.width).toBe("400px");
  expect(layer.style.height).toBe("225px");
  expect(b.putImageData).toHaveBeenCalledWith({data:reference.pixels},0,0);
  fireEvent.click(screen.getByRole("button",{name:/Hide reference/}));
  expect(screen.queryByLabelText("App reference frame")).toBeNull();
  expect(b.clearRect).toHaveBeenCalledWith(0,0,16,9);
  fireEvent.click(screen.getByRole("button",{name:/Show reference/}));
  await start();
  await advance(130);
  expect(b.drawImage).toHaveBeenCalledExactlyOnceWith(b.video,0,0,1600,1200);
  expect(b.finish).toHaveBeenCalledExactlyOnceWith({photos:[expect.objectContaining({width:1600,height:1200})]});
  expect(b.track.stop).toHaveBeenCalledOnce();
});

test("a live look waits for Start and returns clean full-size stills and the chosen settings", async () => {
  const look = cameraLook({zoom:1.25});
  const b = booth({look, highResolution:true, timerSeconds:3});
  await act(async () => { fireEvent.click(screen.getByRole("button",{name:"Open camera"})); });
  await advance(3100);
  expect(b.encode).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Increase warmth"}));
  fireEvent.click(screen.getByRole("button",{name:"Decrease exposure"}));
  await start();
  await advance(2999);
  expect(b.encode).not.toHaveBeenCalled();
  await advance(125);
  expect(b.finish).toHaveBeenCalledExactlyOnceWith({
    photos:[expect.objectContaining({width:2400,height:1800})],
    look:{...look,warmth:5,exposure:-.3},
  });
  expect(b.track.stop).toHaveBeenCalledOnce();
});

test("effects follow only the active preview and stay out of the JPEG", async () => {
  const stop = vi.fn();
  const animate = vi.spyOn(effects, "animateCameraEffect").mockReturnValue(stop);
  const b = booth({count: 2, effect: "sakura"});
  expect(animate).not.toHaveBeenCalled();
  await start();
  expect(animate).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), "sakura", 0, b.video);
  await advance(900);
  expect(animate).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), "sakura", 1, b.video);
  await advance(900);
  expect(stop).toHaveBeenCalledTimes(2);
  expect(b.drawImage.mock.calls.map(([source]) => source)).toEqual([b.video, b.video]);
});

test("shows the recipient, automatic delivery and count before any camera access", async () => {
  const b = booth({count:4});
  expect(screen.getByRole("dialog", {name:"Portrait Studio"})).toBeTruthy();
  expect(screen.getByText("4 photos")).toBeTruthy();
  expect(screen.getByText(/without another prompt/)).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("button", {name:"Cancel"}));
  await advance(4000);
  expect(b.getUserMedia).not.toHaveBeenCalled();
  b.activation.isActive = false;
  await start();
  expect(b.getUserMedia).not.toHaveBeenCalled();
  expect(b.error).toHaveBeenCalledOnce();
});

test("one approval takes four paced mirrored stills, with cues and no partial results", async () => {
  const b = booth({count:4, mirror:true, cues:["Wave", "Turn", "Laugh", "Smile"]});
  await start();
  expect(b.getUserMedia).toHaveBeenCalledExactlyOnceWith({audio:false, video:expect.any(Object)});
  expect(b.video.srcObject).toBe(b.stream);
  expect(screen.getByText("Wave")).toBeTruthy();
  expect(screen.queryByRole("button", {name:"Start"})).toBeNull();
  await advance(899);
  expect(b.drawImage).not.toHaveBeenCalled();
  for (let i=0; i<4; i++) {
    await advance(i ? 900 : 1);
    expect(b.drawImage).toHaveBeenCalledTimes(i+1);
    expect(b.finish).not.toHaveBeenCalled();
    if (i === 1) expect(screen.getByText("Laugh")).toBeTruthy();
  }
  expect(b.track.stop).toHaveBeenCalledOnce();
  expect(b.video.srcObject).toBeNull();
  expect(b.setTransform).toHaveBeenCalledWith(-1,0,0,1,1600,0);
  expect(b.drawImage).toHaveBeenCalledWith(b.video,0,0,1600,1200);
  await advance(150);
  expect(b.finish).toHaveBeenCalledExactlyOnceWith({photos:Array(4).fill({
    mimeType:"image/jpeg", dataUrl:"data:image/jpeg;base64,anBlZw==", width:1600, height:1200,
  })});
  expect(b.error).not.toHaveBeenCalled();
});

test("a failed shutter sound does not discard the photo", async () => {
  vi.stubGlobal("AudioContext", class {
    state = "running";
    resume = async () => {};
    close = async () => {};
    createOscillator() { throw new Error("Audio output unavailable"); }
  });
  const b = booth();
  await start();
  await advance(1100);
  expect(b.error).not.toHaveBeenCalled();
  expect(b.finish).toHaveBeenCalledWith(expect.objectContaining({photos: [expect.any(Object)]}));
});

test("single photos honor a longer countdown, preserve small dimensions and retry oversized JPEGs", async () => {
  const b = booth({intervalMs:3000});
  Object.defineProperties(b.video, {videoWidth:{value:480},videoHeight:{value:640}});
  b.encode.mockImplementationOnce(callback => callback(new Blob([new ArrayBuffer(1048577)], {type:"image/jpeg"})));
  await start();
  expect(screen.getByText("3")).toBeTruthy();
  await advance(2999);
  expect(b.drawImage).not.toHaveBeenCalled();
  await advance(151);
  expect(b.encode).toHaveBeenCalledTimes(2);
  expect(b.read).toHaveBeenCalledOnce();
  expect(b.setTransform).not.toHaveBeenCalled();
  expect(b.finish).toHaveBeenCalledExactlyOnceWith({photos:[expect.objectContaining({width:480,height:640})]});
});

test("Cancel remains available while the host checks the final grant", async () => {
  const b = booth();
  await start();
  await advance(1100);
  expect(b.finish).toHaveBeenCalledOnce();
  expect(b.track.stop).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
  expect(b.finish).toHaveBeenLastCalledWith(null);
  expect(b.track.stop).toHaveBeenCalledOnce();
});

test("revocation during JPEG conversion cannot deliver even a finished frame", async () => {
  const b = booth();
  let complete!: BlobCallback;
  b.encode.mockImplementationOnce(callback => { complete = callback; });
  await start();
  await advance(1000);
  expect(b.track.stop).toHaveBeenCalledOnce();
  b.controller.abort();
  await act(async () => complete(new Blob(["jpeg"], {type:"image/jpeg"})));
  await advance(1000);
  expect(b.finish).not.toHaveBeenCalled();
  expect(b.error).not.toHaveBeenCalled();
});

test.each(["cancel","hidden","blur","pagehide","abort","unmount"] as const)(
  "%s stops a partial set and prevents subsequent exposures", async cause => {
    const speech = deviceSpeech();
    const b = booth({count:4, voiceLanguage:"en-US", cues:["Wave","Turn","Smile","Laugh"]}, async () => {});
    await start();
    await advance(950);
    act(() => {
      switch(cause) {
        case "cancel": fireEvent.click(screen.getByRole("button",{name:"Cancel"})); break;
        case "hidden":
          vi.spyOn(document,"hidden","get").mockReturnValue(true);
          document.dispatchEvent(new Event("visibilitychange"));
          break;
        case "blur": window.dispatchEvent(new Event("blur")); break;
        case "pagehide": window.dispatchEvent(new Event("pagehide")); break;
        case "abort": b.controller.abort(); break;
        case "unmount": b.view.unmount(); break;
      }
    });
    expect(b.track.stop).toHaveBeenCalledOnce();
    expect(b.video.srcObject).toBeNull();
    await advance(60_000);
    expect(speech.speak).toHaveBeenCalledTimes(2);
    expect(speech.cancel).toHaveBeenCalledTimes(2);
    expect(b.drawImage).toHaveBeenCalledOnce();
    expect(b.error).not.toHaveBeenCalled();
    if (cause === "abort" || cause === "unmount") expect(b.finish).not.toHaveBeenCalled();
    else expect(b.finish).toHaveBeenCalledExactlyOnceWith(null);
  });

test.each(["cancel","timeout","unmount"] as const)("a late grant after %s is stopped before preview", async cause => {
  const b = booth();
  let grant!: (stream: MediaStream) => void;
  b.getUserMedia.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
  await start();
  if (cause === "cancel") fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
  else if (cause === "timeout") await advance(25_001);
  else b.view.unmount();
  await act(async () => grant(b.stream));
  expect(b.play).not.toHaveBeenCalled();
  expect(b.track.stop).toHaveBeenCalledOnce();
  if (cause === "timeout") expect(b.error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({message:expect.stringMatching(/timed out/)}));
  else expect(b.error).not.toHaveBeenCalled();
});

test.each(["Start", "Adjust first"])("blur during %s invalidates a pending grant even after refocus", async name => {
  const b = booth({beauty:[[0,0,0,0],[0,0,0,0]]});
  let grant!: (stream: MediaStream) => void;
  b.getUserMedia.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
  await act(async () => { fireEvent.click(screen.getByRole("button", {name})); });
  act(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
  });
  expect(b.finish).toHaveBeenCalledExactlyOnceWith(null);
  await act(async () => grant(b.stream));
  expect(b.track.stop).toHaveBeenCalledOnce();
  expect(b.video.srcObject).toBeFalsy();
  expect(b.play).not.toHaveBeenCalled();
  expect(b.error).not.toHaveBeenCalled();
});

test("a permission prompt that leaves the window inactive releases the stream and offers a retry", async () => {
  const b = booth();
  b.getUserMedia.mockImplementationOnce(async () => {
    vi.mocked(document.hasFocus).mockReturnValue(false);
    return b.stream;
  });
  await start();
  expect(b.track.stop).toHaveBeenCalledOnce();
  expect(b.video.srcObject).toBeFalsy();
  expect(b.error).toHaveBeenCalledWith(expect.objectContaining({message: expect.stringMatching(/active Cove window/)}));
  expect(b.finish).not.toHaveBeenCalled();
});

test.each(["ended","mute"] as const)("a camera track reporting %s cancels every pending shot", async event => {
  const b = booth({count:4});
  await start();
  act(() => { b.track.dispatchEvent(new Event(event)); });
  await advance(5000);
  expect(b.drawImage).not.toHaveBeenCalled();
  expect(b.track.stop).toHaveBeenCalledOnce();
  expect(b.error).toHaveBeenCalledOnce();
  expect(b.finish).not.toHaveBeenCalled();
});

test("a camera denial returns a bounded error without device details", async () => {
  const b = booth();
  b.getUserMedia.mockRejectedValueOnce(new DOMException("Private driver name", "NotAllowedError"));
  await start();
  expect(b.error).toHaveBeenCalledOnce();
  expect(b.error.mock.calls[0][0].message).toMatch(/denied/);
  expect(b.error.mock.calls[0][0].message).not.toContain("Private");
  expect(b.finish).not.toHaveBeenCalled();
});

test.each(["large","format","null","stall"] as const)("rejects a %s encoder output without partial disclosure", async kind => {
  const b = booth({count:4});
  await start();
  await advance(1000);
  b.encode.mockImplementation(callback => {
    if (kind === "large") callback(new Blob([new ArrayBuffer(1048577)], {type:"image/jpeg"}));
    if (kind === "format") callback(new Blob(["unexpected"], {type:"image/png"}));
    if (kind === "null") callback(null);
  });
  await advance(51_000);
  expect(b.read).toHaveBeenCalledOnce();
  expect(b.track.stop).toHaveBeenCalledOnce();
  expect(b.finish).not.toHaveBeenCalled();
  expect(b.error).toHaveBeenCalledOnce();
});

const speechApp = {
  id:"copy", generation:2, revision:3, grants:["camera.capture","speech.speak"],
  modelRoles:[{id:"guide", speechModelId:"kokoro-en", voiceId:"guide-voice"}],
} as BrowserApp;
const localCues = {voiceEngine:"local", voiceLanguage:"en-US", sound:false, cues:["Smile"]} satisfies Partial<CameraCaptureRequest>;
const inventory: SpeechConfiguration = {
  settings: {mode:"auto", model_id:"", english_model_id:"kokoro-en", chinese_model_id:"",
    profiles:{}, include_code:false, volume:0.9, threads:1},
  models:[{
    id:"kokoro-en", name:"Kokoro", engine:"kokoro", languages:["en"],
    installed:true, runtime_ready:true, default_voice:"default",
    voices:[{id:"default", name:"Heart", language:"en", speaker:0},
      {id:"guide-voice", name:"Rose", language:"en", speaker:1}],
  }],
};

function managedSpeech() {
  const device = deviceSpeech();
  const config = vi.spyOn(models, "getSpeechConfiguration").mockResolvedValue(inventory);
  const clip = {bytes:new ArrayBuffer(8), volume:0.8, playbackRate:1, speechVoice:{model:"Kokoro", voice:"Rose"}};
  const read = vi.spyOn(browserApps, "readSpeech").mockResolvedValue(clip);
  const play = vi.fn(), stop = vi.fn(), close = vi.fn(async () => {});
  vi.stubGlobal("AudioContext", class {
    resume = async () => {};
    close = close;
    decodeAudioData = async () => ({duration:0.6});
    createBufferSource = () => ({connect: (node:unknown) => node, disconnect: vi.fn(), start: play, stop});
    createGain = () => ({connect:vi.fn(), gain:{value:0}, disconnect:vi.fn()});
  });
  return {device, config, read, play, stop, close, clip};
}

test("the trusted model list filters unavailable languages, runtime and role voices", () => {
  const english = inventory.models[0];
  const mixed = {...english, id:"mixed", languages:["en","zh"], default_voice:"cn",
    voices:[...english.voices, {id:"cn", name:"Lan", language:"zh", speaker:3}]};
  const config = {...inventory, models:[mixed, english,
    {...english, id:"absent", installed:false}, {...english, id:"disabled", runtime_ready:false}]};
  const roles = [...speechApp.modelRoles!, {id:"cn", speechModelId:"mixed", voiceId:"cn"}];
  const choices = cameraModels({...speechApp, modelRoles:roles}, "en-US", config);
  expect(choices.map(c => c.id)).toEqual(["role:guide","model:kokoro-en","model:mixed"]);
  expect(choices[0].label).toBe("guide · Kokoro · Rose");
  expect(choices[2].label).toBe("Kokoro · Heart");
  expect(cameraModels(speechApp, "ja-JP", config)).toEqual([]);
});

test("local model warmup waits for Start and speech approval, playback waits for the countdown", async () => {
  const m = managedSpeech();
  let approve!: () => void;
  const b = booth({...localCues}, () => new Promise(resolve => { approve = resolve; }), speechApp);
  let open!: () => void;
  b.play.mockReturnValueOnce(new Promise(resolve => { open = resolve; }));
  await advance(0);
  expect(screen.getByRole("combobox", {name:"Camera voice"}).textContent).toContain("guide · Kokoro · Rose");
  expect(m.read).not.toHaveBeenCalled();
  await start();
  expect(m.read).not.toHaveBeenCalled();
  await act(async () => approve());
  expect(m.read).toHaveBeenCalledExactlyOnceWith(speechApp, "Smile", 1, expect.any(AbortSignal),
    "guide", undefined, "en", undefined, "kokoro-en");
  expect(m.play).not.toHaveBeenCalled();
  await act(async () => open());
  expect(m.play).toHaveBeenCalledOnce();
  await advance(1100);
  expect(b.finish).toHaveBeenCalledOnce();
  expect(m.stop).toHaveBeenCalledOnce();
  expect(m.close).toHaveBeenCalledOnce();
  expect(m.device.speak).not.toHaveBeenCalled();
});

test("existing requests still use the device voice when installed models are offered", async () => {
  const m = managedSpeech();
  booth({...localCues, voiceEngine:undefined}, async () => {}, speechApp);
  await advance(0);
  expect(screen.getByRole("combobox", {name:"Camera voice"}).textContent).toContain("Device voice");
  await start();
  expect(m.device.speak).toHaveBeenCalledOnce();
  expect(m.read).not.toHaveBeenCalled();
});

test("the user's model selection overrides the app preference without modifying a role", async () => {
  const m = managedSpeech();
  const b = booth({...localCues, voiceEngine:"device", count:2, cues:["Smile","Wave"]}, async () => {}, speechApp);
  await advance(0);
  const select = screen.getByRole("combobox", {name:"Camera voice"});
  fireEvent.keyDown(select, {key:"k"});
  expect(select.textContent).toBe("Kokoro · Heart");
  await start();
  await advance(1950);
  expect(m.read.mock.calls.map(call => [call[1],call[4],call[8]])).toEqual([
    ["Smile",undefined,"kokoro-en"],["Wave",undefined,"kokoro-en"],
  ]);
  expect(m.play).toHaveBeenCalledTimes(2);
  expect(m.device.speak).not.toHaveBeenCalled();
  expect(b.finish).toHaveBeenCalledOnce();
});

test.each(["missing", "inventory", "model", "synthesis", "late"])(
  "model fallback (%s) uses the device without delaying or replaying an exposure", async reason => {
    const m = managedSpeech();
    if (reason === "missing") m.config.mockResolvedValueOnce({...inventory, models:[]});
    if (reason === "inventory") m.config.mockRejectedValueOnce(new Error("Unavailable"));
    if (reason === "model") m.read.mockRejectedValueOnce(new Error("Removed"));
    if (reason === "synthesis") m.read.mockRejectedValueOnce(new LocalServiceError({
      error: {code:"speech_error", message:"Synthesis failed", details:null, request_id:"local"},
    }));
    let late: (() => void) | undefined;
    if (reason === "late") m.read.mockImplementationOnce(() => new Promise(resolve => { late = () => resolve(m.clip); }));
    const b = booth({...localCues}, async () => {}, speechApp);
    await advance(0);
    await start();
    await advance(500);
    expect(screen.getByText(/Using the device voice/)).toBeTruthy();
    expect(m.device.speak).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({text:"Smile", volume:0.9}));
    if (late) {
      expect(m.read.mock.lastCall![3].aborted).toBe(true);
      await act(async () => late?.());
    }
    await advance(520);
    expect(m.play).not.toHaveBeenCalled();
    expect(b.finish).toHaveBeenCalledOnce();
  });

test.each(["app_request_failed", "refresh_required", "invalid_session", "speech_stopped"])(
  "a managed speech refusal (%s) silences this session without retrying on the device", async code => {
    const m = managedSpeech();
    m.read.mockRejectedValueOnce(new LocalServiceError({
      error: {code, message:"Request refused", details:null, request_id:"local"},
    }));
    const b = booth({...localCues, count:2, cues:["Smile","Wave"]}, async () => {}, speechApp);
    await advance(0);
    await start();
    await advance(2000);
    expect(m.read).toHaveBeenCalledOnce();
    expect(m.device.speak).not.toHaveBeenCalled();
    expect(m.play).not.toHaveBeenCalled();
    expect(b.finish).toHaveBeenCalledOnce();
  });

test.each(["mute", "denied", "missing settings"])(
  "slow synthesis cannot bypass %s when switching to the device voice", async reason => {
    const m = managedSpeech();
    m.read.mockImplementationOnce(() => new Promise(() => {}));
    const authorize = vi.fn(async () => {});
    const b = booth(localCues, authorize, speechApp);
    await advance(0);
    await start();
    if (reason === "mute") m.config.mockResolvedValue({...inventory, settings:{...inventory.settings, volume:0}});
    if (reason === "denied") authorize.mockRejectedValueOnce(new Error("Revoked"));
    if (reason === "missing settings") m.config.mockRejectedValueOnce(new Error("Unavailable"));
    await advance(500);
    expect(m.read.mock.lastCall![3].aborted).toBe(true);
    expect(screen.getByText(/Voice off/)).toBeTruthy();
    await advance(600);
    expect(m.device.speak).not.toHaveBeenCalled();
    expect(m.play).not.toHaveBeenCalled();
    expect(b.finish).toHaveBeenCalledOnce();
  });

test("late fallback settings cannot replay a cue or change the next cue's volume", async () => {
  const m = managedSpeech();
  m.config.mockResolvedValueOnce({...inventory, models:[]});
  let resolve!: () => void;
  m.config.mockImplementationOnce(() => new Promise(done => { resolve = () => done(inventory); }));
  m.config.mockResolvedValue({...inventory, settings:{...inventory.settings, volume:0.25}});
  const b = booth({...localCues, count:2, cues:["Smile","Wave"]}, async () => {}, speechApp);
  await advance(0);
  await start();
  await advance(950);
  await act(async () => resolve());
  expect(m.device.speak).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({text:"Wave", volume:0.25}));
  await advance(1000);
  expect(b.finish).toHaveBeenCalledOnce();
});

test.each(["mute", "denied", "cancel", "blur"])("a %s blocks or stops approved model audio", async reason => {
  const m = managedSpeech();
  const b = booth({...localCues}, async () => {
    if (reason === "denied") throw new Error("Revoked");
  }, speechApp);
  await advance(0);
  if (reason === "mute") fireEvent.click(screen.getByRole("checkbox", {name:/English/}));
  await start();
  if (reason === "mute" || reason === "denied") {
    expect(m.read).not.toHaveBeenCalled();
    await advance(1100);
    expect(b.finish).toHaveBeenCalledOnce();
  } else {
    expect(m.play).toHaveBeenCalledOnce();
    if (reason === "cancel") fireEvent.click(screen.getByRole("button", {name:"Cancel"}));
    else act(() => { window.dispatchEvent(new Event("blur")); });
    await advance(1100);
    expect(m.read.mock.lastCall![3].aborted).toBe(true);
    expect(m.stop).toHaveBeenCalledOnce();
    expect(m.close).toHaveBeenCalledOnce();
    expect(b.finish).toHaveBeenCalledExactlyOnceWith(null);
  }
  expect(m.device.speak).not.toHaveBeenCalled();
});

test("muted local speech stays muted instead of switching to a louder device voice", async () => {
  const m = managedSpeech();
  m.read.mockResolvedValueOnce({...m.clip, volume:0});
  const b = booth(localCues, async () => {}, speechApp);
  await advance(0);
  await start();
  expect(screen.getByText(/speech volume is muted/)).toBeTruthy();
  await advance(1100);
  expect(m.device.speak).not.toHaveBeenCalled();
  expect(m.play).not.toHaveBeenCalled();
  expect(b.finish).toHaveBeenCalledOnce();
});

test("revoking speech during model synthesis aborts the WAV without aborting the camera", async () => {
  const m = managedSpeech();
  let resolve!: () => void;
  m.read.mockImplementationOnce(() => new Promise(done => { resolve = () => done(m.clip); }));
  const b = booth(localCues, async () => {}, speechApp);
  await advance(0);
  await start();
  const signal = m.read.mock.lastCall![3];
  b.view.rerender(<CameraCapture appName="Portrait Studio" request={b.request} signal={b.controller.signal}
    onFinish={b.finish} onError={b.error} />);
  expect(signal.aborted).toBe(true);
  await act(async () => resolve());
  await advance(1100);
  expect(m.close).toHaveBeenCalledOnce();
  expect(m.play).not.toHaveBeenCalled();
  expect(m.device.speak).not.toHaveBeenCalled();
  expect(b.finish).toHaveBeenCalledOnce();
});

test("Start never waits for the voice inventory or switches voices after a late response", async () => {
  const m = managedSpeech();
  let resolve!: () => void;
  m.config.mockImplementationOnce(() => new Promise(done => { resolve = () => done(inventory); }));
  const b = booth(localCues, async () => {}, speechApp);
  const inventorySignal = m.config.mock.calls[0][0]!;
  await start();
  expect(inventorySignal.aborted).toBe(true);
  expect(m.device.speak).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({volume:0.9}));
  await act(async () => resolve());
  await advance(1100);
  expect(m.read).not.toHaveBeenCalled();
  expect(m.device.speak).toHaveBeenCalledOnce();
  expect(b.finish).toHaveBeenCalledOnce();
});

test("the optional adjustment step waits for Start and keeps the two sets of levels separate", async () => {
  const speak = vi.fn(async () => {});
  deviceSpeech();
  const b = booth({beauty:[[0,0,0,0],[0,0,0,0]],voiceLanguage:"en-US",cues:["Smile"]},speak);
  await act(async () => { fireEvent.click(screen.getByRole("button",{name:"Adjust first"})); });
  await advance(1500);
  expect(b.encode).not.toHaveBeenCalled();
  expect(speak).not.toHaveBeenCalled();
  function increaseLevel(name: string, count: number) {
    const slider = screen.getByRole("slider", {name});
    slider.focus();
    for (let i = 0; i < count; i++) fireEvent.keyDown(slider, {key: "ArrowRight"});
    expect(slider.getAttribute("aria-valuenow")).toBe(String(count));
  }
  increaseLevel("Brightening", 24);
  fireEvent.click(screen.getByRole("button",{name:"Right"}));
  increaseLevel("Eye size", 17);
  await start();
  await advance(1100);
  expect(speak).toHaveBeenCalledOnce();
  expect(b.getUserMedia).toHaveBeenCalledOnce();
  expect(b.finish).toHaveBeenCalledWith(expect.objectContaining({beauty:[[0,24,0,0],[0,24,0,17]]}));
  expect(b.track.stop).toHaveBeenCalledOnce();
});

test("an abandoned adjustment never starts capture", async () => {
  const b = booth({beauty:[[0,0,0,0],[0,0,0,0]]});
  await act(async () => { fireEvent.click(screen.getByRole("button",{name:"Adjust first"})); });
  await advance(40001);
  expect(b.encode).not.toHaveBeenCalled();
  expect(b.track.stop).toHaveBeenCalledOnce();
  expect(b.finish).not.toHaveBeenCalled();
  expect(b.error).toHaveBeenCalledOnce();
});
