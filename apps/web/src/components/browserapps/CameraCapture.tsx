import { Camera, CameraOff, Check, LoaderCircle, ScanLine } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { VideoPreview } from "@/components/ui/video-preview";
import type { BrowserApp } from "@/api/browser-apps";
import { FrontSelect } from "@/components/ui/front-select";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { canCapturePhotos, type CameraCaptureRequest, type CameraCaptureResult } from "@/lib/browser-app-host-tools";
import { readFileBase64 } from "@/lib/read-file-base64";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { cameraVoice } from "./CameraCaptureVoice";
import { cameraLanguages, useCameraVoices } from "./CameraCaptureVoices";
import { CameraEffect } from "./CameraEffect";
import { CameraFaces } from "./CameraFaces";
import { CameraPortraitControls } from "./CameraPortraitControls";
import { CameraLookControls, LiveLook } from "./CameraLookControls";

type Props = {
  appName: string;
  request: CameraCaptureRequest;
  signal: AbortSignal;
  speechApp?: BrowserApp;
  authorizeSpeech?: (mode?: "fallback") => Promise<void>;
  onFinish: (result: CameraCaptureResult | null) => void;
  onError: (error: Error) => void;
};

const foreground = () => document.visibilityState === "visible" && document.hasFocus();

// The App supplies only the previous exposure. Its canvas never contains live
// pixels and cannot enter snapshot(), which always draws straight from video.
function ReferenceLayer({video, reference}: {
  video: RefObject<HTMLVideoElement | null>;
  reference: NonNullable<CameraCaptureRequest["reference"]>;
}) {
  const layer = useRef<HTMLCanvasElement>(null);
  const {width, height, opacity, pixels} = reference;
  useLayoutEffect(() => {
    const canvas = layer.current, source = video.current;
    const context = canvas?.getContext("2d");
    if (!source || !canvas || !context) return;
    const image = context.createImageData(width, height);
    image.data.set(pixels);
    context.putImageData(image, 0, 0);
    // Fit to the visible part of the camera, excluding any letterboxing.
    const fit = () => {
      const w = source.videoWidth, h = source.videoHeight;
      if (!w || !h) return;
      const scale = Math.min(source.clientWidth / w, source.clientHeight / h) * Math.min(w / width, h / height);
      canvas.style.width = width * scale + "px";
      canvas.style.height = height * scale + "px";
    };
    const observer = new ResizeObserver(fit);
    observer.observe(source);
    source.addEventListener("resize", fit);
    fit();
    return () => {
      observer.disconnect();
      source.removeEventListener("resize", fit);
      context.clearRect(0, 0, width, height);
    };
  }, [video, width, height, pixels]);
  return <canvas ref={layer} width={width} height={height} aria-label="App reference frame"
    className="pointer-events-none absolute inset-0 m-auto outline outline-white/70" style={{opacity: opacity / 100}} />;
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    function stop() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener("abort", stop, {once: true});
  });
}

function snapshot(video: HTMLVideoElement, mirror: boolean, maxEdge: number) {
  const {videoWidth: w, videoHeight: h} = video;
  if (!w || !h || video.readyState < 2) throw new Error("Camera frame unavailable.");
  const image = document.createElement("canvas");
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  image.width = Math.max(1, Math.round(w * scale));
  image.height = Math.max(1, Math.round(h * scale));
  const context = image.getContext("2d", {alpha: false});
  if (!context) throw new Error("Camera image unavailable.");
  if (mirror) context.setTransform(-1, 0, 0, 1, image.width, 0);
  context.drawImage(video, 0, 0, image.width, image.height);
  return image;
}

async function encode(image: HTMLCanvasElement, signal: AbortSignal, large: boolean): Promise<CameraCaptureResult["photos"][number]> {
  const mimeType = "image/jpeg";
  const maxPhotoBytes = (large ? 4 : 1) * 1024 * 1024;
  try {
    for (const quality of (large ? [.97,.91,.82,.69,.54,.4] : [0.9, 0.76, 0.56])) {
      signal.throwIfAborted();
      const blob = await new Promise<Blob | null>(resolve => image.toBlob(resolve, mimeType, quality));
      if (!blob?.size || blob.type !== mimeType) break;
      if (blob.size > maxPhotoBytes) continue;
      const data = await readFileBase64(new File([blob], "photo.jpg", {type: mimeType}), signal);
      if (data) return {dataUrl: "data:image/jpeg;base64," + data, mimeType, width: image.width, height: image.height};
    }
    throw new Error("Could not prepare a JPEG within the size limit.");
  } finally {
    image.width = image.height = 0;
  }
}

// An output-only click. Audio is optional and never part of the camera request.
function shutter(signal: AbortSignal) {
  try {
    const audio = new AudioContext();
    signal.addEventListener("abort", () => { void audio.close().catch(() => {}); }, {once: true});
    void audio.resume().catch(() => {});
    return () => {
      if (audio.state !== "running") return;
      const t = audio.currentTime;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.setValueAtTime(980, t);
      oscillator.frequency.exponentialRampToValueAtTime(240, t + 0.065);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.065, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(t);
      oscillator.stop(t + 0.09);
    };
  } catch { return undefined; }
}

export function CameraCapture({appName, request, signal, speechApp, authorizeSpeech, onFinish, onError}: Props) {
  const workspaceActive = useWorkspaceActive();
  const consentId = useId();
  const video = useRef<HTMLVideoElement>(null);
  const flash = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const operation = useRef<AbortController | null>(null);
  const activeVoice = useRef<ReturnType<typeof cameraVoice> | undefined>(undefined);
  const callbacks = useRef({onFinish, onError});
  const [phase, setPhase] = useState<"review" | "opening" | "tuning" | "shooting" | "finishing">("review");
  const [levels, setLevels] = useState(request.beauty);
  const beginSequence = useRef<(() => void) | undefined>(undefined);
  const selected = useRef(request.beauty);
  const [look,setLook] = useState(request.look);
  const finalLook = useRef(request.look);
  const [original,setOriginal] = useState(false);
  const [showReference, setShowReference] = useState(true);
  const [progress, setProgress] = useState({shot: 0, seconds: 0});
  const [readCues, setReadCues] = useState(true);
  const [voiceNotice, setVoiceNotice] = useState("");
  const {count, cues, mirror = false, voiceLanguage} = request;
  const voices = useCameraVoices(request, authorizeSpeech ? speechApp : undefined, phase === "review", signal);
  const interval = Math.max(900, request.intervalMs);
  const initialDelay = request.timerSeconds === undefined ? interval : request.timerSeconds*1000;
  const maxEdge = request.highResolution ? 4096 : 1600;

  useLayoutEffect(() => { callbacks.current = {onFinish, onError}; });
  useLayoutEffect(() => {
    // A revoked speech grant silences only the cues. Camera consent is separate.
    if (!authorizeSpeech && activeVoice.current) {
      activeVoice.current.close();
      activeVoice.current = undefined;
      setVoiceNotice("Voice off. Speech access is unavailable.");
    }
  }, [authorizeSpeech]);

  function cancel(error?: Error) {
    const current = operation.current;
    if (!current || current.signal.aborted || signal.aborted) return;
    current.abort();
    if (error) callbacks.current.onError(error);
    else callbacks.current.onFinish(null);
  }

  useLayoutEffect(() => {
    const task = new AbortController();
    operation.current = task;
    function leave() { cancel(); }
    function hidden() { if (document.hidden) cancel(); }
    function abort() { task.abort(); }
    signal.addEventListener("abort", abort, {once: true});
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    if (signal.aborted) abort();
    else if (!workspaceActive || document.hidden) cancel();
    return () => {
      operation.current = null;
      abort();
      signal.removeEventListener("abort", abort);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leave);
    };
  }, [signal, workspaceActive]);

  async function start(tune = false) {
    const task = operation.current;
    const preview = video.current;
    if (!task || !preview || task.signal.aborted || phase !== "review") return;
    if (!foreground() || !navigator.userActivation?.isActive || !canCapturePhotos()) {
      cancel(new Error("Start the camera from the active Cove window."));
      return;
    }
    const live = task.signal;
    // Refocusing before a permission response cannot resume an interrupted session.
    window.addEventListener("blur", () => cancel(), {signal: live});
    const timeout = () => cancel(new Error("Camera request timed out. Try again."));
    let timer = window.setTimeout(timeout, 25_000);
    live.addEventListener("abort", () => clearTimeout(timer), {once: true});
    setPhase("opening");
    cancelButton.current?.focus();
    const click = request.sound === false ? undefined : shutter(live);
    const prepareVoice = () => readCues && voiceLanguage && authorizeSpeech
      ? cameraVoice(voiceLanguage, authorizeSpeech, live, setVoiceNotice,
        speechApp && voices.model ? {app: speechApp, model: voices.model, firstCue: cues?.[0]} : undefined,
        voices.fallback) : undefined;
    if (!tune) activeVoice.current = prepareVoice();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: {facingMode: {ideal: "user"}, width: {ideal: maxEdge}},
      });
      const tracks = stream.getTracks();
      const lost = () => cancel(new Error("Camera disconnected. No photos were shared."));
      function release() {
        preview?.removeEventListener("error", lost);
        for (const track of tracks) {
          track.removeEventListener("ended", lost);
          track.removeEventListener("mute", lost);
          track.stop();
        }
        if (preview?.srcObject === stream) preview.srcObject = null;
        live.removeEventListener("abort", release);
      }
      // Permission can resolve long after the sheet, document or grant has gone away.
      if (live.aborted) { release(); return; }
      live.addEventListener("abort", release, {once: true});
      if (!foreground()) {
        cancel(new Error("Return to the active Cove window and start the camera again."));
        return;
      }
      if (!tracks.length || tracks.some(track => track.kind !== "video" || track.readyState !== "live")) {
        lost();
        return;
      }
      for (const track of tracks) {
        track.addEventListener("ended", lost);
        track.addEventListener("mute", lost);
      }
      preview.addEventListener("error", lost);
      preview.srcObject = stream;
      await preview.play();
      live.throwIfAborted();
      clearTimeout(timer);
      if (tune) {
        // Only the second Start gesture can leave this preview. Expiry cancels it.
        timer = window.setTimeout(timeout, 40_000);
        setPhase("tuning");
        await new Promise<void>((resolve,reject) => {
          const abort = () => { beginSequence.current = undefined; reject(live.reason); };
          live.addEventListener("abort", abort, {once:true});
          beginSequence.current = () => {
            if (!foreground() || !navigator.userActivation?.isActive || live.aborted) return;
            beginSequence.current = undefined;
            live.removeEventListener("abort", abort);
            activeVoice.current = prepareVoice();
            resolve();
          };
        });
        live.throwIfAborted();
        clearTimeout(timer);
      }
      const voice = activeVoice.current;
      timer = window.setTimeout(timeout, 50_000);
      setPhase("shooting");
      const photos: CameraCaptureResult["photos"] = [];
      let next = performance.now() + initialDelay;
      for (let shot = 0; shot < count; shot++) {
        voice?.cue(cues?.[shot], next);
        let lastNumber = 4;
        for (let left = next - performance.now(); left > 0; left = next - performance.now()) {
          const seconds = Math.ceil(left / 1000);
          if (interval >= 5000 && seconds < lastNumber) {
            lastNumber = seconds;
            voice?.number(seconds, next - (seconds - 1) * 1000);
          }
          setProgress({shot, seconds});
          await wait(left - (seconds - 1) * 1000, live);
        }
        live.throwIfAborted();
        if (!foreground()) { cancel(); return; }
        if (tracks.some(track => track.muted || track.readyState !== "live")) { lost(); return; }
        if (shot === count - 1) voice?.close();
        else voice?.stop();
        const image = snapshot(preview, mirror, maxEdge);
        next = performance.now() + interval;
        if (shot === count - 1) release();
        setProgress({shot: shot + 1, seconds: 0});
        if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
          flash.current?.animate?.([{opacity: 0.42}, {opacity: 0}], {duration: 180, easing: "ease-out"});
        }
        try { click?.(); } catch { /* Optional audio must not discard a capture. */ }
        photos.push(await encode(image, live, !!request.highResolution));
        live.throwIfAborted();
      }
      setPhase("finishing");
      await wait(120, live);
      clearTimeout(timer);
      if (!foreground()) { cancel(); return; }
      // The host rechecks the grant before delivery. Keep Cancel active until it settles.
      if (!live.aborted) callbacks.current.onFinish({photos,
        ...(tune && selected.current && {beauty: selected.current}),
        ...(finalLook.current && {look: finalLook.current})});
    } catch (error) {
      if (live.aborted) return;
      const denied = error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name);
      cancel(new Error(denied
        ? "Camera access was denied. Check camera permissions for this window."
        : "Could not finish the camera session. No photos were shared."));
    }
  }

  const review = phase === "review";
  const completed = progress.shot;
  const cue = phase === "shooting" ? cues?.[completed] : undefined;
  const status = phase === "opening" ? "Waiting for the camera…"
    : completed >= count ? "Preparing photos…"
    : `Photo ${completed + 1} of ${count}`;

  return <Dialog open onClose={() => cancel()} layer="confirmation" className="fixed inset-0 flex items-center justify-center p-3">
    <DialogOverlay />
    <DialogContent className={`flex max-h-full w-full flex-col gap-4 rounded-2xl p-4 sm:p-6 motion-safe:transition-[max-width] ${review ? "max-w-lg" : "max-w-2xl"}`}
      aria-describedby={review ? consentId : undefined}
      onOpenAutoFocus={event => { event.preventDefault(); cancelButton.current?.focus(); }}>
      <div className="min-h-0 overflow-y-auto">
        <div className="mb-3 flex items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Camera className="size-5" /></div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Cove · Camera</p>
            <DialogTitle className="break-words"><bdi>{appName}</bdi></DialogTitle>
          </div>
        </div>
        {review && <p id={consentId} className="mb-4 text-sm leading-relaxed">
          Select Start to take <strong>{count === 1 ? "one photo" : `${count} photos`}</strong> automatically.
          Cove will share {count === 1 ? "it" : "the full set"} with <strong className="break-words"><bdi>{appName}</bdi></strong> without another prompt.
          {request.look ? "Open camera starts a live preview. The app receives uncropped stills and your final preview settings."
            : request.beauty ? "The app receives stills and any portrait levels you adjust." : "The app receives still photos only."} Your microphone stays off.
          {request.highResolution && " Larger photos requested, up to 4096 pixels and 4 MiB each."}
          {(request.faceMasks?.some(Boolean) || request.beauty?.some(row => row.some(Boolean))) &&
            " On-device effects follow up to two faces in the preview."}
          {request.backdrop && " The app receives original photos including your real background."}
          {request.beauty && " Adjust first opens a live preview without taking photos."}
          {request.reference && " Open camera lets you line up this app’s reference frame before Start. The reference stays out of your photos."}
        </p>}
        <div className={`relative isolate grid min-h-28 place-items-center overflow-hidden rounded-xl ${review
          ? "h-[min(28dvh,14rem)] bg-muted" : phase === "tuning"
          ? "h-[min(39dvh,20rem)] bg-neutral-950 text-white" : "h-[min(48dvh,25rem)] bg-neutral-950 text-white"}`}>
          <VideoPreview ref={video} mirror={mirror} label="Camera preview" className="absolute inset-0" />
          {look && (phase === "shooting" || (phase === "tuning" && !original)) && completed < count &&
            <LiveLook video={video} look={look} mirror={mirror} />}
          {request.reference && showReference && !original && (phase === "tuning" || phase === "shooting") && completed < count &&
            <ReferenceLayer video={video} reference={request.reference} />}
          {(phase === "shooting" || phase === "tuning") && completed < count &&
            (request.faceMasks?.some(Boolean) || request.backdrop || levels?.some(row => row.some(Boolean)) || (phase === "tuning" && levels)) &&
            <CameraFaces faceMasks={request.faceMasks} mirror={mirror} beauty={levels}
              backdrop={request.backdrop} widePortrait={request.widePortrait} />}
          {(phase === "shooting" || phase === "tuning") && completed < count &&
            <CameraEffect effect={request.effect} shot={progress.shot} />}
          {review ? <div className="relative grid justify-items-center gap-2 text-sm">
            <span className="grid size-14 place-items-center rounded-full border border-border bg-card shadow-sm">
              <CameraOff className="size-6 text-muted-foreground" strokeWidth={1.6} />
            </span>
            <span className="font-medium">Camera off</span>
            <span className="text-xs text-muted-foreground">{initialDelay / 1000}s {count === 1 || initialDelay !== interval ? "timer" : "per photo"}
              {count > 1 && initialDelay !== interval && " · "+(interval/1000)+"s between photos"}{mirror && " · Mirrored"}</span>
          </div> : <div className="absolute inset-0 flex items-center justify-center">
            {phase === "opening" && <LoaderCircle className="size-7 motion-safe:animate-spin" />}
            {phase === "shooting" && completed < count && <>
              <ScanLine className="absolute top-3 left-3 size-6 text-white drop-shadow" />
              <span className="absolute right-3 bottom-3 grid size-16 place-items-center rounded-full border border-white/50 bg-black/45 text-4xl font-semibold text-white tabular-nums">
                <span key={`${completed}-${progress.seconds}`} className="motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:duration-200">
                  {progress.seconds || <Check className="size-6" />}
                </span>
              </span>
            </>}
            {completed >= count && <Check className="size-9 text-primary" />}
          </div>}
          <div ref={flash} className="pointer-events-none absolute inset-0 bg-white opacity-0" />
        </div>
        {voiceLanguage && review && <label className="mt-3 flex items-center gap-2 text-sm">
          <Checkbox disabled={!authorizeSpeech} checked={readCues && Boolean(authorizeSpeech)}
            onCheckedChange={checked => setReadCues(checked === true)} />
          Read app cues aloud in {cameraLanguages[voiceLanguage].name} on this device
        </label>}
        {review && voiceLanguage && readCues && speechApp && authorizeSpeech && <div className="mt-2 grid gap-1.5">
          <FrontSelect ariaLabel="Camera voice" value={voices.model?.id ?? "device"} onValueChange={voices.select}
            options={[{value: "device", label: "Device voice"}, ...(voices.choices ?? []).map(choice => ({
              value: choice.id, label: choice.label,
            }))]} />
          <div className="text-xs leading-relaxed text-muted-foreground">
            {!voices.choices ? "Checking installed voices. Start now to use the device voice."
              : voices.fallback ? "No compatible model is available. Using the device voice."
              : voices.model ? "Cove reads cues locally. The device voice takes over if needed." : null}
          </div>
          {cues?.length ? <Disclosure className="text-xs text-muted-foreground">
            <DisclosureTrigger>Review app cues</DisclosureTrigger>
            <DisclosureContent>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                {cues.map((text, i) => <li key={i} className="break-words"><bdi>{text}</bdi></li>)}
              </ol>
            </DisclosureContent>
          </Disclosure> : null}
        </div>}
        {voiceLanguage && (!authorizeSpeech || voiceNotice) && <p role="status" className="mt-2 text-xs text-muted-foreground">
          {voiceNotice || "Voice off. Speech access is unavailable."}
        </p>}
        {request.reference && phase === "tuning" && <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">App reference · Preview only</span>
          <Button variant="outline" aria-pressed={showReference} onClick={() => setShowReference(on => !on)}>
            {showReference ? "Hide reference" : "Show reference"} · {request.reference.opacity}%
          </Button>
        </div>}
        {phase === "tuning" && look && <CameraLookControls look={look} video={video} onOriginal={setOriginal}
          onChange={next => { finalLook.current = next; setLook(next); }} />}
        {phase === "tuning" && levels && <CameraPortraitControls levels={levels} onChange={value => {
          selected.current = value;
          setLevels(value);
        }} />}
        {!review && phase !== "tuning" && <div className="mt-3 grid gap-2">
          <div className="flex gap-1.5" aria-hidden="true">
            {Array.from({length:count}, (_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${i < completed ? "bg-primary" : i === completed ? "bg-primary/50" : "bg-muted"}`} />)}
          </div>
          <div role="status" className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm font-medium">
            <span className="tabular-nums">{status}</span>
            {cue && <p key={completed} className="min-w-0 break-words text-xs text-muted-foreground motion-safe:animate-in motion-safe:slide-in-from-bottom-1">
              App cue · <bdi className="align-middle text-xl font-semibold text-foreground sm:text-2xl">{cue}</bdi>
            </p>}
          </div>
        </div>}
      </div>
      <div className="flex shrink-0 items-center justify-end gap-2">
        <Button ref={cancelButton} variant="outline" onClick={() => cancel()}>Cancel</Button>
        {review && request.beauty && <Button variant="outline" onClick={() => void start(true)}>Adjust first</Button>}
        {phase === "tuning" && <Button onClick={() => beginSequence.current?.()}><Camera />Start</Button>}
        {review && <Button onClick={() => void start(!!(request.look || request.reference))}><Camera />{request.look || request.reference ? "Open camera" : "Start"}</Button>}
      </div>
    </DialogContent>
  </Dialog>;
}
