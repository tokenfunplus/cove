import { browserApps, type BrowserApp } from "@/api/browser-apps";
import {
  appSpeechBusy, localVoice, prepareLocalVoice, readAppSpeech, speakAppText, stopAppSpeech,
} from "@/lib/browser-app-host-tools";
import { cameraLanguages, type CameraLanguage, type CameraModel } from "./CameraCaptureVoices";

type Selection = {app: BrowserApp; model: CameraModel; firstCue?: string};
type Cue = {text: string; until: number};
const foreground = () => !document.hidden && document.hasFocus();
const fallbackNotice = "Local model unavailable. Using the device voice.";

// One shared App playback owner for the session. The shutter never awaits
// synthesis, and a cue can only start during its own countdown.
export function cameraVoice(language: CameraLanguage, authorize: () => Promise<void>, signal: AbortSignal,
  report: (message: string) => void, selection?: Selection, fallback = false) {
  const owner = Symbol("camera cues");
  const session = new AbortController();
  const unavailable = `Voice off. No local ${cameraLanguages[language].name} voice is available.`;
  let audio: AudioContext | undefined;
  let deviceReady = false;
  let approved = false;
  let shooting = false;
  let phrase: symbol | undefined;
  let pending: Cue | undefined;
  let beginPlayback: (() => void) | undefined;
  let timer: number | undefined;

  function stop() {
    clearTimeout(timer);
    pending = undefined;
    phrase = undefined;
    stopAppSpeech(owner);
    beginPlayback?.();
    beginPlayback = undefined;
  }
  function releaseAudio() {
    if (audio) void audio.close().catch(() => {});
    audio = undefined;
  }
  function close() {
    signal.removeEventListener("abort", close);
    session.abort();
    stop();
    releaseAudio();
  }
  function mute(message: string) {
    if (session.signal.aborted) return;
    close();
    report(message);
  }
  signal.addEventListener("abort", close, {once: true});

  function device(cue: Cue) {
    const left = cue.until - performance.now();
    if (session.signal.aborted || phrase || left < 350 || !foreground()) return;
    const id = Symbol();
    const failed = () => {
      if (phrase === id) mute("Voice off. Device speech could not play.");
    };
    try {
      if (appSpeechBusy()) return mute("Voice off. Another reader is active.");
      if (localVoice(language)?.lang.toLowerCase() !== language.toLowerCase()) return mute(unavailable);
      phrase = id;
      void speakAppText(owner, {method: "speech.speak", language, text: cue.text, rate: left < 1400 ? 1.18 : 1},
        error => {
          if (error) failed();
          else if (phrase === id) phrase = undefined;
        }).catch(failed);
    } catch {
      mute("Voice off. Device speech could not play.");
    }
  }

  async function prepareDevice() {
    report(fallback ? "Local model unavailable. Checking the device voice." : "Voice off for now. Waiting for local voice.");
    try {
      await prepareLocalVoice(language, session.signal);
      if (session.signal.aborted) return;
      if (localVoice(language)?.lang.toLowerCase() !== language.toLowerCase()) return mute(unavailable);
      deviceReady = true;
      report(fallback ? fallbackNotice : "");
      if (pending) device(pending);
    } catch {
      mute(unavailable);
    }
  }

  function fallbackToDevice() {
    const current = pending;
    stop();
    releaseAudio();
    pending = current;
    fallback = true;
    void prepareDevice();
  }

  function managed(text: string, selected: Selection) {
    if (appSpeechBusy()) return mute("Voice off. Another reader is active.");
    const {app, model} = selected;
    const id = Symbol();
    phrase = id;
    let started = false;
    // Warm up the first cue on approval, but never play it over a permission
    // prompt. A cancelled or expired gate cannot start playback later.
    const countdown = new Promise<void>(resolve => {
      beginPlayback = () => {
        beginPlayback = undefined;
        if (pending && phrase === id) {
          const remaining = pending.until - performance.now();
          // Keep a short window for a system voice if synthesis is slow.
          timer = window.setTimeout(() => {
            if (phrase === id && !started) fallbackToDevice();
          }, Math.min(2200, remaining * 0.6, Math.max(0, remaining - 450)));
        }
        resolve();
      };
    });
    if (pending) beginPlayback?.();
    try {
      readAppSpeech(owner, async abort => {
        if (!foreground()) throw new Error("Camera preview is inactive.");
        const clip = await browserApps.readSpeech(app, text, 1, abort, model.role, undefined,
          cameraLanguages[language].code, undefined, model.modelId);
        await countdown;
        abort.throwIfAborted();
        if (!foreground() || phrase !== id || !pending || pending.until - performance.now() < 350)
          throw new Error("Camera cue expired.");
        if (clip.volume === 0) {
          // Respect the saved mute preference instead of bypassing it.
          mute("Voice off. Cove speech volume is muted.");
          abort.throwIfAborted();
        }
        return clip;
      }, () => {
        started = true;
        clearTimeout(timer);
      }, error => {
        if (phrase !== id) return;
        clearTimeout(timer);
        if (error) fallbackToDevice();
        else phrase = undefined;
      }, audio);
    } catch {
      fallbackToDevice();
    }
  }

  async function prepare() {
    try {
      await authorize();
    } catch {
      mute("Voice off. Speech access is unavailable.");
      return;
    }
    if (session.signal.aborted) return;
    approved = true;
    if (selection && audio) {
      report("");
      const text = shooting ? pending?.text : selection.firstCue;
      if (text && foreground()) managed(text, selection);
    } else {
      void prepareDevice();
    }
  }
  if (selection) {
    // Unlock audio inside the Start gesture. No text is sent until approved.
    try {
      audio = new AudioContext();
      void audio.resume().catch(() => {});
    } catch {
      releaseAudio();
      fallback = true;
    }
  }
  void prepare();

  return {
    cue(text: string | undefined, until: number) {
      shooting = true;
      if (!text || session.signal.aborted) return;
      pending = {text, until};
      if (!approved) report("Voice off for now. Waiting for speech approval.");
      else if (beginPlayback) beginPlayback();
      else if (selection && audio && foreground()) managed(text, selection);
      else if (deviceReady) device(pending);
    },
    number(seconds: number, until: number) {
      if (session.signal.aborted || phrase || !foreground()) return;
      const text = String(seconds);
      if (deviceReady) device({text, until});
      else if (approved && selection && audio) {
        pending = {text, until};
        managed(text, selection);
      }
    },
    stop, close,
  };
}
