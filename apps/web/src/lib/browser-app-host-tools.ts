import type { BrowserSpeechVoice } from "@/api/browser-apps";
import { browserFileTools, type BrowserFileTool } from "./local-file-tools";
import { waitForBrowserAudio } from "./browser-audio";

// Host-only validation and playback. App windows do not receive audio objects.
export const hostToolMethods = ["web.readPage", "ui.confirm", "ui.toast", "files.open", "files.save", "files.savePNG", "speech.speak", "speech.read", "speech.stop", "speech.setAutoplay", "speech.record", "speech.stopRecording", "speech.endCall", "images.recognize", "images.generate", "images.generatePixel", "images.clearPixelModel", ...Object.keys(browserFileTools) as BrowserFileTool[]] as const;
export type HostToolMethod = typeof hostToolMethods[number];
export type HostToolRequest =
  | { method: "images.recognize" | "images.generate"; prompt: string }
  | { method: "images.generatePixel"; prompt: string; model?: string }
  | { method: "images.clearPixelModel" }
  | { method: BrowserFileTool }
  | { method: "ui.confirm"; title: string; message: string }
  | { method: "ui.toast"; message: string }
  | { method: "web.readPage"; url: string }
  | { method: "files.open" }
  | { method: "files.save"; name: string; text: string }
  | { method: "files.savePNG"; name: string; base64: string; width: number; height: number }
  | { method: "speech.speak"; text: string; language: string; rate: number; controls?: "app"; autoplay?: boolean }
  | { method: "speech.read"; text: string; rate: number; role?: string; controls?: "app"; autoplay?: boolean; visualize?: boolean;
      language?: "en" | "zh" | "ja"; tone?: "calm"; continuation?: string[] }
  | { method: "speech.setAutoplay"; enabled: boolean }
  | { method: "speech.record"; language: string; mode?: "call" | "continue" }
  | { method: "speech.stopRecording" }
  | { method: "speech.endCall" }
  | { method: "speech.stop" };
export const maxTextFileBytes = 1024 * 1024;
export const textFileAccept = ".txt,.md,.csv,.tsv,.json";
const bytes = (text: string) => new TextEncoder().encode(text).length;
export function textFileName(value: unknown): string {
  if (typeof value !== "string" || bytes(value) > 180 ||
      !/^[^\\/\u0000-\u001f\u007f:]+\.(txt|md|csv|tsv|json)$/i.test(value) || value.startsWith("."))
    throw new Error("Choose a plain filename ending in .txt, .md, .csv, .tsv or .json.");
  return value;
}
export function pngBytes(base64: string) {
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}

function pngExport({name, base64}: Record<string, unknown>): Extract<HostToolRequest, {method: "files.savePNG"}> {
  if (typeof name !== "string" || bytes(name) > 180 || name.startsWith(".") ||
    !/^[^\\/:\u0000-\u001f\u007f]+\.png$/i.test(name) ||
    typeof base64 !== "string" || base64.length > 5_592_408)
    throw new Error("Choose a PNG file up to 4 MiB.");
  const data = pngBytes(base64);
  const header = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];
  if (data.length < 33 || data.length > 4 * 1024 * 1024 ||
    header.some((byte, index) => data[index] !== byte))
    throw new Error("Invalid PNG file.");
  const view = new DataView(data.buffer);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (!width || !height || width * height > 16_000_000)
    throw new Error("PNG dimensions exceed the export limit.");
  return {method: "files.savePNG", name, base64, width, height};
}

function text(value: unknown, label: string, limit: number): string {
  if (typeof value !== "string" || !value.trim() || bytes(value) > limit || value.includes("\0"))
    throw new Error(`${label} is empty, invalid or too large.`);
  return value;
}
export function parseHostTool(method: HostToolMethod, value: unknown): HostToolRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid host tool parameters.");
  const params = value as Record<string, unknown>;
  const allowed: Record<HostToolMethod, string[]> = {
    "web.readPage": ["url"],
    "images.generate": ["prompt"], "images.recognize": ["prompt"], "images.generatePixel": ["prompt", "model"], "images.clearPixelModel": [],
    "speech.transcribe": [], "images.extractText": [], "images.removeBackground": [],
    "ui.confirm": ["title", "message"], "ui.toast": ["message"], "files.open": [],
    "files.save": ["name", "text"], "files.savePNG": ["name", "base64"], "speech.speak": ["text", "language", "rate", "controls", "autoplay"],
    "speech.read": ["text", "rate", "controls", "role", "autoplay", "visualize", "language", "tone", "continuation"], "speech.stop": [],
    "speech.setAutoplay": ["enabled"],
    "speech.record": ["language", "mode"], "speech.stopRecording": [], "speech.endCall": [],
  };
  if (Object.keys(params).some(key => !allowed[method].includes(key))) throw new Error("Unexpected host tool parameter.");
  switch (method) {
    case "web.readPage": {
      const raw = text(params.url, "Webpage URL", 8192);
      let url: URL;
      try { url = new URL(raw); }
      catch { throw new Error("Enter a public HTTP or HTTPS webpage URL."); }
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
        throw new Error("Enter a public HTTP or HTTPS webpage URL without credentials.");
      url.hash = "";
      if (bytes(url.href) > 8192) throw new Error("The webpage URL is too long.");
      return {method, url: url.href};
    }
    case "images.generate": case "images.recognize": case "images.generatePixel": {
      const prompt = text(params.prompt, "Image prompt", 4000).trim();
      if ([...prompt].length > 1000) throw new Error("Enter an image prompt of up to 1,000 characters.");
      if (method === "images.generatePixel" && params.model !== undefined) {
        if (typeof params.model !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(params.model)) throw new Error("Choose a Cove pixel model.");
        return {method, prompt, model: params.model};
      }
      return {method, prompt};
    }
    case "ui.confirm": return {method, title: text(params.title, "Title", 160), message: text(params.message, "Message", 4096)};
    case "ui.toast": return {method, message: text(params.message, "Message", 512)};
    case "files.open": case "speech.stop": case "speech.stopRecording": case "speech.endCall": case "speech.transcribe": case "images.extractText": case "images.removeBackground": case "images.clearPixelModel": return {method};
    case "speech.setAutoplay":
      if (typeof params.enabled !== "boolean") throw new Error("Choose whether to enable automatic reading.");
      return {method, enabled: params.enabled};
    case "speech.record": {
      const language = params.language ?? "";
      if (typeof language !== "string" || !["", "en", "zh", "ja"].includes(language)) throw new Error("Choose a supported transcription language.");
      const mode = params.mode;
      if (mode !== undefined && mode !== "call" && mode !== "continue") throw new Error("Choose a supported recording mode.");
      return mode ? {method, language, mode} : {method, language};
    }
    case "files.savePNG": return pngExport(params);
    case "files.save": {
      if (typeof params.text !== "string" || bytes(params.text) > maxTextFileBytes || params.text.includes("\0")) throw new Error("Export UTF-8 text up to 1 MiB.");
      return {method, name: textFileName(params.name), text: params.text};
    }
    case "speech.speak": case "speech.read": {
      const rate = params.rate === undefined ? 1 : params.rate;
      if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0.5 || rate > 2) throw new Error("Speech rate must be between 0.5 and 2.");
      if (params.controls !== undefined && params.controls !== "app") throw new Error("Unknown speech controls.");
      if (params.autoplay !== undefined && typeof params.autoplay !== "boolean") throw new Error("Invalid automatic reading option.");
      const value = text(params.text, "Speech text", 16384);
      const options = {text: value, rate, ...(params.controls === "app" ? {controls: "app" as const} : {}), ...(params.autoplay === true ? {autoplay: true} : {})};
      if (method === "speech.read") {
        const language = params.language;
        if (language !== undefined && language !== "en" && language !== "zh" && language !== "ja")
          throw new Error("Choose English, Chinese, or Japanese narration.");
        if (params.tone !== undefined && params.tone !== "calm") throw new Error("Unknown speech tone.");
        if (params.visualize !== undefined && typeof params.visualize !== "boolean") throw new Error("Invalid speech visualization option.");
        if (params.continuation !== undefined && (!Array.isArray(params.continuation) || params.continuation.length > 12))
          throw new Error("Provide up to 12 additional speech passages.");
        const continuation = (params.continuation ?? []).map((part: unknown) => text(part, "Speech passage", 9600));
        if ([value, ...continuation].some(part => [...part].length > 2400) || bytes([value, ...continuation].join("\n")) > 32000)
          throw new Error("Use up to 2,400 characters per passage and 32 KB in total.");
        return {method, ...options, language, tone: params.tone,
          ...(continuation.length && {continuation}),
          ...(params.role !== undefined && {role: text(params.role, "Model role", 64)}),
          ...(params.visualize === true && {visualize: true})};
      }
      const language = text(params.language, "Language", 35);
      if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language)) throw new Error("Use a language tag such as ja-JP.");
      return {method, language, ...options};
    }
  }
}
export async function readTextFile(file: File): Promise<{name: string; text: string}> {
  const name = textFileName(file.name);
  if (file.size > maxTextFileBytes) throw new Error("Choose a UTF-8 text file up to 1 MiB.");
  let value: string;
  try { value = new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(await file.arrayBuffer()); }
  catch { throw new Error("This file is not valid UTF-8 text. Export it as UTF-8 and try again."); }
  if (value.includes("\0")) throw new Error("Binary files are not supported.");
  return {name, text: value};
}
export function localVoice(language: string): SpeechSynthesisVoice | undefined {
  if (!("speechSynthesis" in window)) return;
  const requested = language.toLowerCase();
  const voices = window.speechSynthesis.getVoices().filter(voice => voice.localService);
  return voices.find(voice => voice.lang.toLowerCase() === requested) ??
    voices.find(voice => voice.lang.toLowerCase().split("-")[0] === requested.split("-")[0]);
}
// Some browsers populate device voices asynchronously on their first lookup.
// Start discovery from the user's host button, before its final grant check.
export async function prepareLocalVoice(language: string, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted || !("speechSynthesis" in window) || localVoice(language)) return;
  const synthesis = window.speechSynthesis;
  await new Promise<void>(resolve => {
    const finish = () => {
      clearInterval(poll); clearTimeout(timeout);
      synthesis.removeEventListener("voiceschanged", check);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const check = () => { if (localVoice(language)) finish(); };
    const poll = setInterval(check, 100);
    const timeout = setTimeout(finish, 3000);
    synthesis.addEventListener("voiceschanged", check);
    signal?.addEventListener("abort", finish, {once: true});
    check();
  });
}
// A frame may stop its own reading, including synthesis, through the same handle.
let speechOwner: {owner: symbol; automatic: boolean; stop: () => void} | undefined;
export function stopAppSpeech(owner: symbol, automaticOnly = false): void {
  if (speechOwner?.owner === owner && (!automaticOnly || speechOwner.automatic)) speechOwner.stop();
}
type LoadSpeech = (signal: AbortSignal) => Promise<{bytes: ArrayBuffer; volume: number; playbackRate?: number; speechVoice?: BrowserSpeechVoice}>;

export function readAppSpeech(
  owner: symbol,
  load: LoadSpeech,
  playing: (voice?: BrowserSpeechVoice) => void,
  ended: (error?: string) => void,
  approvedAudio?: AudioContext,
  onOutputLevel?: (level: number) => void,
  options?: {calm: boolean; continuation: LoadSpeech[]},
): void {
  if (speechOwner) throw new Error("Another App is reading. Stop that reading before starting another.");
  const audio = approvedAudio ?? new AudioContext();
  const controller = new AbortController();
  const graph: AudioNode[] = [];
  let sampler: ReturnType<typeof setInterval> | undefined;
  let lastLevel = 0;
  const finish = (error?: string) => {
    if (speechOwner !== playback) return;
    speechOwner = undefined;
    controller.abort();
    clearInterval(sampler);
    for (const node of graph) node.disconnect();
    if (lastLevel) onOutputLevel?.(0);
    if (!approvedAudio) void audio.close().catch(() => {});
    ended(error);
  };
  const playback = {owner, automatic: Boolean(approvedAudio), stop: () => finish()};
  speechOwner = playback;
  void (async () => {
    const {signal} = controller;
    try {
      await waitForBrowserAudio(audio.resume(), signal, "The browser did not start audio. Click the App and try reading again.");
      signal.throwIfAborted();
      const passages = [load, ...(options?.continuation ?? [])];
      const decode = (loader: LoadSpeech) => loader(signal).then(async ({bytes, volume, playbackRate, speechVoice}) => {
        signal.throwIfAborted();
        return {buffer: await audio.decodeAudioData(bytes), volume, playbackRate, speechVoice};
      }).then(data => ({data} as const), error => ({error} as const));
      let upcoming = decode(load);
      let input: AudioNode = audio.destination;
      if (onOutputLevel) {
        const meter = audio.createAnalyser();
        meter.fftSize = 1024;
        const samples = new Float32Array(meter.fftSize);
        meter.connect(input);
        graph.push(meter);
        input = meter;
        sampler = setInterval(() => {
          meter.getFloatTimeDomainData(samples);
          let squares = 0;
          for (const sample of samples) squares += sample * sample;
          const normalized = Math.min(1, Math.sqrt(squares / samples.length) * 3);
          const level = Math.round(normalized * 20) / 20;
          if (level !== lastLevel) {
            lastLevel = level;
            onOutputLevel(level);
          }
        }, 50);
      }
      if (options?.calm) {
        const rumble = audio.createBiquadFilter();
        rumble.type = "highpass";
        rumble.frequency.value = 85;
        const soften = audio.createBiquadFilter();
        soften.type = "lowpass";
        soften.frequency.value = 3800;
        const compressor = audio.createDynamicsCompressor();
        compressor.threshold.value = -24;
        compressor.knee.value = 18;
        compressor.ratio.value = 2.5;
        compressor.attack.value = .016;
        compressor.release.value = .34;
        rumble.connect(soften).connect(compressor).connect(input);
        graph.push(rumble, soften, compressor);
        input = rumble;
      }
      for (const [index] of passages.entries()) {
        const prepared = await upcoming;
        signal.throwIfAborted();
        if ("error" in prepared) throw prepared.error;
        const next = passages[index + 1];
        if (next) upcoming = decode(next);
        const {buffer, volume, playbackRate, speechVoice} = prepared.data;
        const voice = audio.createBufferSource();
        const gain = audio.createGain();
        voice.buffer = buffer;
        const rate = playbackRate !== undefined && playbackRate >= 0.5 && playbackRate <= 2 ? playbackRate : 1;
        if (rate !== 1) voice.playbackRate.value = rate;
        gain.gain.value = volume;
        if (options?.calm) {
          const start = audio.currentTime;
          const duration = buffer.duration / rate;
          const fade = Math.min(.13, duration / 3);
          const level = .7 * volume;
          gain.gain.setValueAtTime(0, start);
          gain.gain.linearRampToValueAtTime(level, start + fade);
          gain.gain.setValueAtTime(level, start + duration - fade);
          gain.gain.linearRampToValueAtTime(0, start + duration);
        }
        voice.connect(gain).connect(input);
        let started = false;
        let end: (() => void) | undefined;
        try {
          const completed = new Promise<void>(resolve => {
            end = () => resolve();
            voice.onended = end;
            signal.addEventListener("abort", end, {once: true});
          });
          voice.start();
          started = true;
          if (index === 0 || speechVoice) playing(speechVoice);
          await completed;
        } finally {
          voice.onended = null;
          if (end) signal.removeEventListener("abort", end);
          if (started && signal.aborted) voice.stop();
          voice.disconnect();
          gain.disconnect();
        }
        signal.throwIfAborted();
      }
      finish();
    } catch (error) {
      finish(error instanceof Error ? error.message : "Local speech could not play.");
    }
  })();
}
export function speakAppText(
  owner: symbol,
  request: Extract<HostToolRequest, {method: "speech.speak"}>,
  ended: (error?: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  if (speechOwner) throw new Error("Another App is reading. Stop that reading before starting another.");
  const voice = localVoice(request.language);
  if (!voice) throw new Error(`No local voice is available for ${request.language}. Add a device voice in macOS System Settings, then reopen Cove. Remote voices are not used.`);
  const synthesis = window.speechSynthesis;
  const utterance = new SpeechSynthesisUtterance(request.text);
  utterance.voice = voice; utterance.lang = voice.lang; utterance.rate = request.rate;
  return new Promise<void>((resolve, reject) => {
    let started = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (error?: string, cancel = false) => {
      if (speechOwner !== playback) return;
      speechOwner = undefined;
      clearTimeout(timer);
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
      signal?.removeEventListener("abort", playback.stop);
      if (cancel) synthesis.cancel();
      if (started) ended(error);
      else reject(new Error(error ?? "Device speech ended before it started."));
    };
    const playback = {
      owner,
      automatic: request.autoplay === true,
      stop: () => finish(started ? undefined : "Device speech was stopped before it started.", true),
    };
    utterance.onstart = () => {
      if (speechOwner !== playback || started) return;
      clearTimeout(timer);
      started = true;
      timer = setTimeout(() => finish("Reading timed out. Shorten the text and try again.", true), 180000);
      resolve();
    };
    utterance.onend = () => finish();
    utterance.onerror = () => finish(started
      ? "Device speech could not finish. Try again or choose another installed language."
      : "Device speech could not start. Try again or choose another installed language.");
    speechOwner = playback;
    signal?.addEventListener("abort", playback.stop, {once: true});
    timer = setTimeout(() => finish("Device speech did not start in time. Try again.", true), 10000);
    try { synthesis.speak(utterance); }
    catch { finish("Device speech could not start."); }
  });
}
