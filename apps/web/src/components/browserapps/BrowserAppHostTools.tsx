import { LocalToolDialog } from "@/components/settings/LocalTools";
import { isLocalToolMethod, isToolRequest } from "@/lib/local-tools";
import { hostGrant } from "@/lib/browser-app-contract";
import { AUDIO_ACCEPT, MAX_AUDIO_OPEN_BYTES, describeWav, readAudioFile } from "@/lib/browser-app-audio";
import { FilePicker } from "@/components/ui/file-input";
import { BrowserAppImageReview, isReadyPixelModel, type GeneratedImage } from "./BrowserAppImageReview";
import { CameraCapture } from "./CameraCapture";
import { LocalFileToolsDialog } from "@/components/settings/LocalFileToolsDialog";
import { browserFileTools, isBrowserFileTool } from "@/lib/local-file-tools";
import { getLocalModels } from "@/api/local-models";
import { recordMicrophone, type MicrophoneRecording } from "@/lib/microphone-recording";
import type { VoiceActivity } from "@/lib/voice-turn";
import { readFileBase64 } from "@/lib/read-file-base64";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { isDownload, nativeDownloadBridge } from "./browser-app-context";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { browserApps, resolveModelRole, type BrowserApp, type BrowserSpeechVoice } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { appSpeechBusy, canCapturePhotos, parseHostTool, prepareLocalVoice, readAppSpeech, readTextFile, speakAppText, stopAppSpeech, textFileAccept, type CameraCaptureResult, type HostToolMethod, type HostToolRequest } from "@/lib/browser-app-host-tools";

type Pending = {
  request: HostToolRequest;
  app: BrowserApp;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  nativeDeadline?: NativeSaveDeadline;
  nativeSave?: "saving" | "waiting";
  pixelApprovalRevision: number;
  imageReviewChanged?: (open: boolean) => void;
  busy?: boolean;
  controller?: AbortController;
};
type SpeechRequest = Extract<HostToolRequest, {method: "speech.read" | "speech.speak"}>;
type PixelApproval = {appID: string; model: string; revision: number};
type AutoplayWrite = {appID: string; enabled: boolean; result: Promise<{enabled: boolean}>};
let dialogOwner: symbol | undefined;
let recordingOwner: symbol | undefined;
const nativeSaveReplyGraceMs = 10_000;
const saveExpired = "The save request expired. Choose Save to try again.";
const saveUnconfirmed = "Save unconfirmed. Check the destination before retrying.";

type NativeSaveDeadline = {wall: number; monotonic: number};

function saveDeadline(requested?: number): NativeSaveDeadline {
  const now = Date.now();
  const wall = Math.min(requested ?? Infinity, now + 600_000);
  return {wall, monotonic: performance.now() + (wall - now)};
}

// A wall-clock adjustment during authorization or review must not add time.
function remainingSaveTime(deadline: NativeSaveDeadline, now = Date.now()) {
  return Math.min(deadline.wall - now, Math.floor(deadline.monotonic - performance.now()));
}

function reviewTitle(request?: HostToolRequest) {
  switch (request?.method) {
    case "images.generatePixel": return "Remember a pixel model?";
    case "speech.setAutoplay": return "Allow automatic reading?";
    case "web.readPage": return "Read a public webpage";
    case "images.generate": return "Generate an image";
    case "images.recognize": return "Recognize an image";
    case "ui.confirm": return request.title;
    case "files.open": return "Import a text file";
    case "audio.open": return "Open an audio file";
    case "audio.save": return "Save a WAV file?";
    case "media.export": return "Save media from this App?";
    case "files.save": return "Export a text file";
    default: return "Read aloud on this device";
  }
}

export type SpeechPlayback = "idle" | "preparing" | "playing" | "failed";
export type SpeechRecording = "idle" | "opening" | "recording" | "transcribing";
export type RecordingContext = {speechRecording: SpeechRecording; speechInputLevel: number; speechCallActive: boolean; speechVoiceActivity: VoiceActivity};

export function useBrowserAppHostTools(
  app: BrowserApp, reload: number, surface: string,
  onPlayback?: (state: SpeechPlayback, failure?: string, voice?: BrowserSpeechVoice) => void,
  onAutoplay?: (enabled: boolean) => void,
  onRecording?: (state: RecordingContext) => void,
  onSpeechOutputLevel?: (level: number) => void,
) {
  const owner = useRef(Symbol("App host tools"));
  const workspaceActive = useWorkspaceActive();
  const activeWorkspace = useRef(workspaceActive);
  const current = useRef(app); current.current = app;
  const pending = useRef<Pending | undefined>(undefined);
  const alive = useRef(false);
  const pageHidden = useRef(false);
  const epoch = useRef(0);
  const autoplay = useRef<{audio?: AudioContext} | undefined>(undefined);
  const savedAutoplay = useRef(app.speechAutoplay === true);
  const autoplayRevision = useRef(0);
  const autoplayWrite = useRef<AutoplayWrite | undefined>(undefined);
  const automaticRequest = useRef<AbortController | undefined>(undefined);
  const pixelGeneration = useRef<AbortController | undefined>(undefined);
  const pixelApproval = useRef<PixelApproval>({appID: app.id, model: app.pixelModelId ?? "", revision: app.pixelModelRevision ?? 0});
  const recording = useRef<{controller: AbortController; stop?: () => void} | undefined>(undefined);
  const recordingState = useRef<SpeechRecording>("idle");
  const recordingLevel = useRef(0);
  const callActive = useRef(false);
  const voiceActivity = useRef<VoiceActivity>("waiting");
  const lastToast = useRef(-Infinity);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [readingPage, setReadingPage] = useState(false);
  const [readingAudio, setReadingAudio] = useState(false);
  const [savingApproval, setSavingApproval] = useState<Pending>();
  const [dialogItem, setDialogItem] = useState<Pending>();
  const dialog = dialogItem?.request;
  const [notice, setNotice] = useState("");
  const playback = useRef<SpeechPlayback>("idle");
  const playbackError = useRef<string | undefined>(undefined);
  const [showHostStop, setShowHostStop] = useState(false);
  function setPlayback(state: SpeechPlayback, hostControls = false, failure?: string, voice?: BrowserSpeechVoice) {
    playback.current = state;
    playbackError.current = failure;
    setShowHostStop((state === "preparing" || state === "playing") && hostControls);
    if (voice) onPlayback?.(state, failure, voice);
    else onPlayback?.(state, failure);
  }
  const [error, setError] = useState("");

  function settle(value: unknown, failure?: Error) {
    const item = pending.current;
    if (!item) return;
    pending.current = undefined;
    clearTimeout(item.timer);
    item.imageReviewChanged?.(false);
    if (dialogOwner === owner.current) dialogOwner = undefined;
    setReadingAudio(false);
    setReadingPage(false); setSavingApproval(undefined); setDialogItem(undefined); setError("");
    if (failure || item.request.method === "camera.capture") item.controller?.abort();
    if (failure) item.reject(failure);
    else item.resolve(value);
  }
  function clearView() {
    setReadingAudio(false);
    setReadingPage(false); setSavingApproval(undefined); setDialogItem(undefined); setNotice(""); setError("");
    if (playback.current !== "idle") setPlayback("idle");
  }
  function recordingContext(): RecordingContext {
    return {speechRecording: recordingState.current, speechInputLevel: recordingLevel.current, speechCallActive: callActive.current, speechVoiceActivity: voiceActivity.current};
  }
  function setRecording(state: SpeechRecording) {
    recordingState.current = state;
    if (state !== "recording") recordingLevel.current = 0;
    onRecording?.(recordingContext());
  }
  function restoreAutoplay(audio?: AudioContext) {
    if (!alive.current || surface === "inline" || !savedAutoplay.current) return;
    if (autoplay.current) {
      autoplay.current.audio ??= audio;
    } else {
      autoplay.current = {audio};
      onAutoplay?.(true);
    }
  }
  function start() {
    if (pageHidden.current) return;
    alive.current = true; epoch.current++;
    clearView();
    restoreAutoplay();
  }
  function stopSpeech(automaticOnly = false) {
    const request = automaticRequest.current;
    automaticRequest.current = undefined;
    request?.abort();
    stopAppSpeech(owner.current, automaticOnly);
  }
  function saveAutoplay(app: BrowserApp, enabled: boolean) {
    // A revoke must reach the service after any approval already in flight.
    const previous = autoplayWrite.current;
    const result = previous?.appID === app.id
      ? previous.result.catch(() => {}).then(() => browserApps.setSpeechAutoplay(app, enabled))
      : browserApps.setSpeechAutoplay(app, enabled);
    const write = {appID: app.id, enabled, result};
    autoplayWrite.current = write;
    function clear() {
      if (autoplayWrite.current === write) autoplayWrite.current = undefined;
    }
    void result.then(clear, clear);
    return result;
  }
  function revokeAutoplay() {
    autoplayRevision.current++;
    const approved = autoplay.current;
    autoplay.current = undefined;
    if (approved) {
      stopSpeech();
      endCall();
      if (approved.audio) void approved.audio.close().catch(() => {});
      onAutoplay?.(false);
    }
  }
  function stop() {
    alive.current = false; epoch.current++;
    const item = pending.current;
    pending.current = undefined;
    if (item) {
      clearTimeout(item.timer);
      item.imageReviewChanged?.(false);
      item.controller?.abort();
      item.reject(new Error("App closed; the host request was cancelled."));
    }
    if (dialogOwner === owner.current) dialogOwner = undefined;
    pixelGeneration.current?.abort();
    pixelGeneration.current = undefined;
    revokeAutoplay();
    stopSpeech();
    endCall();
    cancelRecording();
    clearTimeout(noticeTimer.current);
  }
  function cancelRecording() {
    if (!recording.current) return;
    recording.current.controller.abort();
    recording.current = undefined;
    if (recordingOwner === owner.current) recordingOwner = undefined;
    setRecording("idle");
  }
  function endCall() {
    if (!callActive.current) return;
    callActive.current = false;
    if (recording.current) cancelRecording();
    else onRecording?.(recordingContext());
  }
  function resetDocument() {
    if (!alive.current) return;
    stop();
    start();
  }
  useEffect(() => {
    if (autoplayWrite.current?.appID === app.id && !autoplayWrite.current.enabled) return;
    savedAutoplay.current = app.speechAutoplay === true;
    if (savedAutoplay.current) restoreAutoplay();
    else revokeAutoplay();
  }, [app.id, app.speechAutoplay]);
  function updatePixelApproval(approval: PixelApproval) {
    const saved = pixelApproval.current;
    if (saved.appID === approval.appID) {
      if (saved.revision > approval.revision) return;
      if (saved.revision === approval.revision && saved.model === approval.model) return;
    }
    pixelGeneration.current?.abort();
    pixelApproval.current = approval;
  }
  useEffect(() => {
    updatePixelApproval({appID: app.id, model: app.pixelModelId ?? "", revision: app.pixelModelRevision ?? 0});
  }, [app.id, app.pixelModelId, app.pixelModelRevision]);
  function cancelForegroundReview() {
    const method = pending.current?.request.method;
    if (method === "camera.capture" || method?.startsWith("local.") || method?.startsWith("audio.")) cancel();
  }
  useLayoutEffect(() => {
    activeWorkspace.current = workspaceActive;
    if (!workspaceActive) cancelForegroundReview();
  }, [workspaceActive]);
  const cameraAllowed = workspaceActive && app.enabled && app.grants.includes("camera.capture");
  useLayoutEffect(() => {
    if (!cameraAllowed && pending.current?.request.method === "camera.capture") settle(null);
  }, [cameraAllowed]);
  useEffect(() => {
    start();
    const hide = () => {
      pageHidden.current = true;
      stop();
      clearView();
    };
    const show = (event: PageTransitionEvent) => {
      pageHidden.current = false;
      if (event.persisted && !alive.current) start();
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") {
        cancelForegroundReview();
        stopSpeech(!callActive.current);
        endCall();
        cancelRecording();
      }
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stop(); window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [app.id, app.generation, app.revision, reload, surface]);

  function requireGrant(method: HostToolMethod | "speech.autoplay") {
    const capability = hostGrant(method);
    if (capability && !current.current.grants.includes(capability))
      throw new Error(`Allow ${capability} in App settings first.`);
  }
  function requireActiveAudioView() {
    if (!current.current.enabled || !activeWorkspace.current || document.visibilityState !== "visible" ||
        (surface !== "page" && surface !== "panel"))
      throw new Error("Open this App in an active page or panel.");
  }
  async function authorize(method: HostToolMethod | "speech.autoplay", signal?: AbortSignal) {
    const version = epoch.current;
    const frozen = current.current;
    requireGrant(method);
    if (signal) await browserApps.rpc(frozen, method, {}, signal);
    else await browserApps.rpc(frozen, method);
    if (!alive.current || version !== epoch.current || frozen.id !== current.current.id ||
        frozen.generation !== current.current.generation || frozen.revision !== current.current.revision)
      throw new Error("App changed before the host request completed.");
    if (method.startsWith("audio.")) requireActiveAudioView();
  }
  async function handle(method: HostToolMethod, params: unknown, onImageReviewChange?: (open: boolean) => void, saveExpiresAt?: number) {
    if (surface === "inline") throw new Error("Saved App views cannot use host tools.");
    // The frame may shorten the host's native save window, never extend it.
    // Older SDKs omit the deadline, so start their clock before authorization.
    const nativeDeadline = isDownload(method) && nativeDownloadBridge(surface)
      ? saveDeadline(saveExpiresAt) : undefined;
    if (nativeDeadline && remainingSaveTime(nativeDeadline) <= 0) throw new Error(saveExpired);
    const request = parseHostTool(method, params);
    const version = epoch.current;
    if (!alive.current) throw new Error("App closed.");
    if (request.method === "audio.open" || request.method === "audio.save") {
      requireGrant(request.method);
      requireActiveAudioView();
      // Reserve the review before awaiting permission so leaving the view
      // invalidates the request even if the user returns before it resolves.
      return reviewTool(request, current.current, onImageReviewChange, nativeDeadline);
    }
    if (request.method === "camera.capture") {
      if ((surface !== "page" && surface !== "panel") || !current.current.enabled || !canCapturePhotos())
        throw new Error("Open an enabled App in a Cove page or panel with camera support.");
      if (!workspaceActive || document.visibilityState !== "visible" || !document.hasFocus() || navigator.userActivation?.isActive !== true)
        throw new Error("Click the App camera button in the active tab to take photos.");
      // Reserve the dialog before admission so hiding the page cancels a slow check.
      return reviewTool(request, current.current, onImageReviewChange);
    }
    if (request.method === "images.clearPixelModel") {
      const app = current.current;
      await authorize("images.generatePixel");
      pixelGeneration.current?.abort();
      if (pending.current?.request.method === "images.generatePixel") cancel();
      const cleared = await browserApps.setPixelModel(app, "", pixelApproval.current.revision);
      if (current.current.id === app.id)
        updatePixelApproval({appID: app.id, model: cleared.model, revision: cleared.approvalRevision});
      return {cleared: true};
    }
    if (request.method === "speech.setAutoplay" && !request.enabled) {
      const app = current.current;
      const previousWrite = autoplayWrite.current?.appID === app.id ? autoplayWrite.current : undefined;
      if (previousWrite?.enabled === false) return previousWrite.result;
      const wasEnabled = savedAutoplay.current;
      savedAutoplay.current = false;
      revokeAutoplay();
      if (pending.current?.request.method === "speech.setAutoplay") cancel();
      try {
        return await saveAutoplay(app, false);
      } catch (error) {
        const enabled = await previousWrite?.result.then(result => result.enabled, () => wasEnabled) ?? wasEnabled;
        if (alive.current && epoch.current === version) {
          savedAutoplay.current = enabled;
          restoreAutoplay();
        }
        throw error;
      }
    }
    if (request.method === "speech.record") return startRecording(request);
    if (request.method === "speech.endCall") {
      endCall();
      return {ended: true};
    }
    if (request.method === "speech.stopRecording") {
      const stopCapture = recording.current?.stop;
      if (stopCapture) stopCapture();
      else if (recordingState.current === "opening") {
        endCall();
        cancelRecording();
      } else return {stopped: false};
      return {stopped: true};
    }
    if (request.method === "speech.stop") {
      // Stop this frame's speech before yielding to the authorization request.
      if (pending.current?.request.method === "speech.read") settle({accepted: false});
      else if (pending.current?.request.method === "speech.speak" && pending.current.controller)
        settle(undefined, new Error("Device speech was stopped before it started."));
      stopSpeech();
      await authorize(method);
      return {stopped: true};
    }
    const frozen = current.current;
    if (request.method === "speech.read") resolveModelRole(frozen, request.role);
    if ((request.method === "speech.read" || request.method === "speech.speak") && request.autoplay)
      return startAutomaticReading(request, frozen);
    const permissionVersion = autoplayRevision.current;
    await authorize(method);
    if (isToolRequest(request) && (!activeWorkspace.current || document.visibilityState !== "visible" ||
      (surface !== "page" && surface !== "panel"))) throw new Error("Open this App in an active page or panel.");
    const approval = pixelApproval.current;
    if (request.method === "images.generatePixel" && approval.appID === frozen.id && approval.model && (!request.model || request.model === approval.model)) {
      const result = await generateApprovedPixel(frozen, request.prompt, approval);
      if (result) return result;
      if (!alive.current || epoch.current !== version) throw new Error("App closed.");
    }
    if (request.method === "speech.setAutoplay") {
      if (permissionVersion !== autoplayRevision.current ||
          (autoplayWrite.current?.appID === frozen.id && !autoplayWrite.current.enabled)) return {enabled: false};
      if (autoplay.current) return {enabled: true};
    }
    if (request.method === "ui.toast") {
      if (performance.now() - lastToast.current < 2000) throw new Error("Wait before showing another App notice.");
      lastToast.current = performance.now(); clearTimeout(noticeTimer.current);
      setNotice(request.message);
      noticeTimer.current = setTimeout(() => { if (alive.current && version === epoch.current) setNotice(""); }, 5000);
      return {ok: true};
    }
    return reviewTool(request, frozen, onImageReviewChange, nativeDeadline);
  }
  // Swift may have moved the file just before a cancellation or timeout.
  // Only the original save reply can confirm the outcome.
  function waitForSaveReply(item: Pending) {
    if (!item.nativeDeadline || !item.nativeSave) return false;
    if (item.nativeSave === "waiting") return true;
    item.nativeSave = "waiting";
    clearTimeout(item.timer);
    const overdue = Math.max(0, -remainingSaveTime(item.nativeDeadline));
    item.timer = setTimeout(() => {
      if (pending.current === item) settle(undefined, new Error(saveUnconfirmed));
    }, Math.max(0, nativeSaveReplyGraceMs - overdue));
    return true;
  }
  function reviewTool(request: HostToolRequest, frozen: BrowserApp, onImageReviewChange?: (open: boolean) => void, nativeDeadline?: NativeSaveDeadline) {
    const remaining = nativeDeadline && remainingSaveTime(nativeDeadline);
    if (remaining !== undefined && remaining <= 0) throw new Error(saveExpired);
    if (dialogOwner) throw new Error("Another App request is awaiting review. Finish or cancel it first.");
    if (recordingOwner) throw new Error("Finish recording before opening another App request.");
    dialogOwner = owner.current;
    return new Promise((resolve, reject) => {
      const method = request.method;
      const isImageReview = method.startsWith("images.") || isBrowserFileTool(method) || isLocalToolMethod(method);
      const isAudioReview = method === "audio.open" || method === "audio.save";
      const timer = setTimeout(() => {
        if (pending.current !== item || waitForSaveReply(item)) return;
        settle(undefined, new Error(nativeDeadline ? saveExpired : "Host request expired. Try again."));
      }, remaining ?? (method === "camera.capture" ? 115000 : isImageReview ? 600000 : 90000));
      const imageReviewChanged = isImageReview || isAudioReview || nativeDeadline || method === "web.readPage" || method === "camera.capture"
        ? onImageReviewChange : undefined;
      const item: Pending = {request, app: frozen, resolve, reject, timer, nativeDeadline, imageReviewChanged, pixelApprovalRevision: pixelApproval.current.revision};
      pending.current = item;
      imageReviewChanged?.(true);
      setError("");
      if (method === "camera.capture") {
        item.controller = new AbortController();
        void checkCamera(item);
      } else if (isAudioReview) {
        item.controller = new AbortController();
        void authorize(method, item.controller.signal).then(
          () => { if (pending.current === item) setDialogItem(item); },
          error => { if (pending.current === item) settle(undefined, error); },
        );
      } else setDialogItem(item);
    });
  }
  function cameraActive(item: Pending) {
    const copy = current.current;
    return pending.current === item && !item.controller?.signal.aborted && alive.current && workspaceActive &&
      document.visibilityState === "visible" && document.hasFocus() && copy.enabled && copy.grants.includes("camera.capture") &&
      copy.id === item.app.id && copy.generation === item.app.generation && copy.revision === item.app.revision;
  }
  // Speech is optional and never settles the camera request.
  async function authorizeCameraSpeech(item: Pending, mode?: "fallback") {
    function check() {
      if (!cameraActive(item) || item.busy || !current.current.grants.includes("speech.speak") || appSpeechBusy())
        throw new Error("Voice prompts are unavailable for this camera session.");
    }
    check();
    const signal = item.controller?.signal;
    if (mode === "fallback") {
      // Match the managed endpoint's revision and grant checks before switching engines.
      await Promise.all([authorize("speech.read", signal), authorize("camera.capture", signal)]);
    } else await authorize("speech.speak", signal);
    check();
  }
  // Only authorize the operation. Neither App cues nor JPEGs belong in the RPC.
  async function checkCamera(item: Pending, result?: CameraCaptureResult) {
    if (pending.current !== item || item.busy) return;
    item.busy = true;
    try {
      await authorize("camera.capture", item.controller?.signal);
      if (pending.current !== item) return;
      if (!cameraActive(item)) return settle(null);
      if (result) return settle(result);
      item.busy = false;
      setDialogItem(item);
    } catch (failure) {
      if (pending.current === item) settle(undefined, failure instanceof Error ? failure : new Error("Camera approval failed."));
    }
  }
  async function generateApprovedPixel(app: BrowserApp, prompt: string, approval: PixelApproval): Promise<GeneratedImage | undefined> {
    if (dialogOwner || pixelGeneration.current) throw new Error("Another App request is in progress.");
    const controller = new AbortController();
    const {signal} = controller;
    pixelGeneration.current = controller;
    try {
      const installed = await getLocalModels(signal);
      signal.throwIfAborted();
      if (!installed.some(entry => entry.id === approval.model && isReadyPixelModel(entry))) return;
      const {png_base64, size} = await browserApps.generatePixel(app, prompt, signal, approval.model, approval.revision);
      signal.throwIfAborted();
      return {mimeType:"image/png", dataUrl:"data:image/png;base64," + png_base64, width:size, height:size};
    } finally {
      if (pixelGeneration.current === controller) pixelGeneration.current = undefined;
    }
  }
  async function rememberPixelModel(model: string, result: GeneratedImage, signal: AbortSignal) {
    const item = pending.current;
    if (!item || item.request.method !== "images.generatePixel") throw new Error("App request changed.");
    setSavingApproval(item);
    try {
      const saved = await browserApps.setPixelModel(item.app, model, item.pixelApprovalRevision, signal);
      if (signal.aborted || pending.current !== item) return;
      updatePixelApproval({appID: item.app.id, model: saved.model, revision: saved.approvalRevision});
      settle(result);
    } finally {
      setSavingApproval(saving => saving === item ? undefined : saving);
    }
  }
  async function act(action: (request: HostToolRequest, item: Pending) => Promise<unknown> | unknown) {
    const item = pending.current;
    if (!item || item.busy) return;
    item.busy = true;
    if (item.request.method === "audio.open") {
      setReadingAudio(true);
      setError("");
    }
    try {
      if (item.request.method === "speech.speak") {
        item.controller = new AbortController();
        await prepareLocalVoice(item.request.language, item.controller.signal);
      }
      if (pending.current !== item) return;
      // Managed speech performs its final check when admitting the WAV request.
      // Creating the audio context here retains the Start reading click.
      if (item.request.method !== "speech.read" && item.request.method !== "speech.setAutoplay")
        await authorize(item.request.method);
      if (pending.current !== item) return;
      const value = await action(item.request, item);
      if (pending.current !== item) return;
      if (item.request.method === "files.open" || item.request.method === "audio.open") await authorize(item.request.method);
      if (pending.current === item) settle(value);
    } catch (failure) {
      if (pending.current === item) {
        item.busy = false;
        item.controller = undefined;
        setReadingAudio(false);
        setReadingPage(false);
        setError(failure instanceof Error ? failure.message : "Host operation failed.");
      }
    }
  }
  async function saveReviewedFile(request: HostToolRequest, item: Pending) {
    const deadline = item.nativeDeadline;
    const bridge = deadline && nativeDownloadBridge(surface);
    if (deadline && !bridge) throw new Error("The Mac save dialog is unavailable. Try again.");
    const now = Date.now();
    const remaining = deadline && remainingSaveTime(deadline, now);
    if (remaining !== undefined && remaining <= 0) {
      settle(undefined, new Error(saveExpired));
      return;
    }
    let file: Blob;
    switch (request.method) {
      case "media.export": file = request.file; break;
      case "files.save": file = new Blob([request.text], {type: "text/plain;charset=utf-8"}); break;
      case "audio.save": file = new Blob([request.bytes], {type: "audio/wav"}); break;
      default: throw new Error("Export request changed.");
    }
    const url = URL.createObjectURL(file);
    if (bridge && deadline && remaining !== undefined) {
      item.nativeSave = "saving";
      setSavingApproval(item);
      const controller = new AbortController();
      item.controller = controller;
      const abort = () => {
        // A blob URL identifies exactly one reviewed save, including retries.
        URL.revokeObjectURL(url);
        void bridge.postMessage({action: "cancel-download", url}).catch(() => {});
      };
      controller.signal.addEventListener("abort", abort, {once: true});
      try {
        const saved = await bridge.postMessage({action: "save-download", url, name: request.name, expiresAt: now + remaining});
        if (typeof saved !== "boolean") {
          item.controller = undefined;
          if (pending.current === item) settle(undefined, new Error(saveUnconfirmed));
          return;
        }
        return {downloaded: saved};
      } catch {
        if (controller.signal.aborted) {
          if (pending.current === item) settle(undefined, new Error(saveUnconfirmed));
          return;
        }
        if (pending.current === item && remainingSaveTime(deadline) <= 0) {
          item.controller = undefined;
          settle(undefined, new Error(saveExpired));
          return;
        }
        throw new Error("Could not save this file on your Mac. Try again.");
      } finally {
        item.nativeSave = undefined;
        controller.signal.removeEventListener("abort", abort);
        if (!controller.signal.aborted) URL.revokeObjectURL(url);
        item.controller = undefined;
        setSavingApproval(saving => saving === item ? undefined : saving);
      }
    }
    const link = document.createElement("a");
    link.href = url;
    link.download = request.name;
    document.body.append(link);
    try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    return {downloaded: true};
  }
  function cancel() {
    const item = pending.current;
    item?.controller?.abort();
    if (item && waitForSaveReply(item)) return;
    const method = item?.request.method;
    if (isDownload(method)) settle({downloaded: false});
    else if (method === "speech.setAutoplay") settle({enabled: false});
    else if (method === "ui.confirm") settle({confirmed: false});
    else if (method === "speech.read") settle({accepted: false});
    else if (method === "web.readPage" || method === "files.open" || method === "audio.open" || method === "camera.capture" ||
        method?.startsWith("images.") || method?.startsWith("local.") || method === "speech.transcribe") settle(null);
    else settle({started: false});
  }
  async function approveAutoplay(_request: HostToolRequest, item: Pending) {
    const audio = typeof AudioContext === "function" ? new AudioContext() : undefined;
    if (audio) void audio.resume().catch(() => {});
    setSavingApproval(item);
    try {
      const updated = await saveAutoplay(item.app, true);
      if (pending.current === item) {
        savedAutoplay.current = updated.enabled;
        restoreAutoplay(audio);
      }
      return updated;
    } finally {
      if (audio && autoplay.current?.audio !== audio) void audio.close().catch(() => {});
      setSavingApproval(saving => saving === item ? undefined : saving);
    }
  }
  async function startAutomaticReading(request: SpeechRequest, app: BrowserApp) {
    const approved = autoplay.current;
    if (!approved) throw new Error("Enable automatic reading in Cove first.");
    if (document.visibilityState !== "visible") throw new Error("Open the App tab to play speech.");
    if (dialogOwner || recordingOwner || automaticRequest.current) throw new Error("Another App request is in progress.");
    const controller = new AbortController();
    automaticRequest.current = controller;
    const active = () => automaticRequest.current === controller && autoplay.current === approved && !controller.signal.aborted;
    try {
      if (request.method === "speech.speak") await prepareLocalVoice(request.language, controller.signal);
      if (!active()) throw new Error("Automatic reading stopped.");
      await authorize("speech.autoplay");
      if (!active() || document.visibilityState !== "visible") throw new Error("Automatic reading stopped.");
      if (dialogOwner || recordingOwner) throw new Error("Another App request is in progress.");
      if (request.method === "speech.read") approved.audio ??= new AudioContext();
      return await playSpeech(request, app, active, controller.signal, approved.audio);
    } finally {
      if (automaticRequest.current === controller) automaticRequest.current = undefined;
    }
  }
  async function startRecording({language, mode}: Extract<HostToolRequest, {method: "speech.record"}>) {
    if (document.visibilityState !== "visible" || (mode !== "continue" && navigator.userActivation?.isActive !== true))
      throw new Error("Click the App microphone button to start recording.");
    if (mode === "continue" && !callActive.current) throw new Error("Start a new call before recording again.");
    if (dialogOwner || recordingOwner) throw new Error("Another App request is in progress.");
    if (mode === "continue" && (playback.current === "preparing" || playback.current === "playing"))
      throw new Error("Wait for the reply to finish playing.");
    callActive.current = Boolean(mode);
    voiceActivity.current = "waiting";
    let keepCall = false;
    const operation = {controller: new AbortController(), stop: undefined as (() => void) | undefined};
    const {signal} = operation.controller;
    const app = current.current;
    recording.current = operation;
    recordingOwner = owner.current;
    stopSpeech();
    setRecording("opening");
    try {
      await authorize("speech.record", signal);
      const available = (await getLocalModels(signal)).filter(model =>
        model.role === "transcription" && model.state === "installed" && model.runtime_ready);
      const model = available.find(model => model.id === "sensevoice") ??
        available.find(model => model.id === "whisper-small-int8") ?? available[0];
      if (!model) return {text: "", reason: "model_required"};
      let capture: MicrophoneRecording;
      try {
        capture = await recordMicrophone(signal, level => {
          if (recording.current !== operation || recordingState.current !== "recording") return;
          recordingLevel.current = level;
          onRecording?.(recordingContext());
        }, mode ? activity => {
          if (recording.current !== operation || recordingState.current !== "recording") return;
          voiceActivity.current = activity;
          onRecording?.(recordingContext());
        } : undefined);
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof DOMException && ["NotAllowedError", "NotFoundError", "NotReadableError"].includes(error.name))
          return {text: "", reason: "microphone_unavailable"};
        throw error;
      }
      signal.throwIfAborted();
      operation.stop = capture.stop;
      setRecording("recording");
      const file = await capture.file;
      signal.throwIfAborted();
      if (!file) return {text: "", reason: mode ? "no_speech" : "no_signal"};
      operation.stop = undefined;
      setRecording("transcribing");
      const data = await readFileBase64(file, signal);
      const attachment = {name: file.name, data};
      let result = await browserApps.processLocalFile(app, "speech.record", attachment, language, signal, model.id);
      if (!result.text?.trim()) {
        const alternate = available.find(entry => entry.id !== model.id);
        if (alternate) result = await browserApps.processLocalFile(app, "speech.record", attachment, language, signal, alternate.id);
      }
      signal.throwIfAborted();
      const text = result.text?.trim() ?? "";
      keepCall = Boolean(mode);
      return text ? {text} : {text: "", reason: "no_transcript"};
    } finally {
      if (recording.current === operation) {
        if (!keepCall) callActive.current = false;
        cancelRecording();
      }
    }
  }
  async function startReading(request: HostToolRequest, item: Pending) {
    if (request.method !== "speech.read" && request.method !== "speech.speak") throw new Error("Speech request changed.");
    try {
      return await playSpeech(request, item.app, () => pending.current === item, item.controller?.signal);
    } catch (failure) {
      if (request.method !== "speech.speak") throw failure;
      if (pending.current === item) {
        const error = failure instanceof Error ? failure : new Error("Device speech could not start.");
        settle(undefined, error);
        if (request.controls !== "app") setNotice(error.message);
      }
    }
  }
  async function playSpeech(request: SpeechRequest, app: BrowserApp, active: () => boolean, signal?: AbortSignal, audio?: AudioContext) {
    const version = epoch.current;
    clearTimeout(noticeTimer.current);
    setNotice("");
    if (request.method === "speech.read") {
      const hostControls = request.controls !== "app";
      const loadPassage = (text: string) => (signal: AbortSignal) => {
        const args = [app, text, request.rate, signal, request.role] as const;
        if (request.language || request.tone)
          return browserApps.readSpeech(...args, request.autoplay, request.language, request.tone === "calm");
        return request.autoplay ? browserApps.readSpeech(...args, true) : browserApps.readSpeech(...args);
      };
      readAppSpeech(owner.current, loadPassage(request.text),
        voice => { if (alive.current && version === epoch.current) setPlayback("playing", hostControls, undefined, voice); },
        failure => {
          if (!alive.current || version !== epoch.current) return;
          setPlayback(failure ? "failed" : "idle", false, failure);
          if (failure && hostControls) setNotice(failure);
        }, audio, request.visualize && onSpeechOutputLevel ? level => {
          if (alive.current && version === epoch.current) onSpeechOutputLevel(level);
        } : undefined, {
          calm: request.tone === "calm",
          bitcrusher: request.bitcrusher,
          continuation: (request.continuation ?? []).map(loadPassage),
        });
      setPlayback("preparing", hostControls);
      return {accepted: true};
    }
    let finished = false;
    try {
      await speakAppText(owner.current, request, failure => {
        finished = true;
        if (!alive.current || version !== epoch.current) return;
        setPlayback(failure ? "failed" : "idle");
        if (failure && request.controls !== "app") setNotice(failure);
      }, signal);
    } catch (failure) {
      // A second request can fail while the current utterance continues playing.
      if (active() && playback.current !== "playing") setPlayback("failed");
      throw failure;
    }
    if (active() && !finished) setPlayback("playing", request.controls !== "app");
    return {started: true};
  }
  const saveLocation = dialogItem?.nativeDeadline ? "Choose a save location on this Mac." : "Your browser controls the save location.";
  const fileMethod = dialog && isBrowserFileTool(dialog.method) ? dialog.method : undefined;
  const cameraSpeaker = dialog?.method === "camera.capture" && dialog.voiceLanguage &&
    app.grants.includes("speech.speak") && dialogItem?.app.grants.includes("speech.speak") ? dialogItem.app : undefined;
  const view = <>
    {notice && <div role="status" className="rounded-lg border border-border bg-muted p-3 text-sm"><strong>{app.name}</strong><p className="whitespace-pre-wrap">{notice}</p></div>}
    {showHostStop && <Button className="absolute right-3 top-3 z-10" variant="outline" size="sm" onClick={() => stopAppSpeech(owner.current)}>Stop reading</Button>}
    {dialogItem && dialog && isToolRequest(dialog) && <LocalToolDialog onClose={cancel} app={{
      request: dialog, copy: dialogItem.app,
      async share(result) {
        if (pending.current !== dialogItem) throw new Error("App request changed.");
        await authorize(dialog.method);
        if (pending.current !== dialogItem) throw new Error("App request changed.");
        settle(result);
      },
    }} />}
    {fileMethod && <LocalFileToolsDialog tool={browserFileTools[fileMethod]} onClose={cancel} app={{
      name: app.name,
      async run(file, signal, language, model) {
        const item = pending.current;
        if (!item || item.request.method !== fileMethod) throw new Error("App request changed.");
        return browserApps.processLocalFile(item.app, fileMethod, file, language, signal, model);
      },
      async share(result) {
        const item = pending.current;
        if (!item || item.request.method !== fileMethod) throw new Error("App request changed.");
        await authorize(fileMethod);
        if (pending.current !== item) throw new Error("App request changed.");
        settle(result.png_base64
          ? {mimeType: "image/png", dataUrl: "data:image/png;base64," + result.png_base64}
          : {text: result.text});
      },
    }} />}
    {dialog?.method === "camera.capture" && dialogItem?.controller &&
      <CameraCapture appName={dialogItem.app.name} request={dialog} signal={dialogItem.controller.signal}
        speechApp={cameraSpeaker} authorizeSpeech={cameraSpeaker ? mode => authorizeCameraSpeech(dialogItem, mode) : undefined}
        onFinish={result => {
          if (pending.current !== dialogItem) return;
          if (result) void checkCamera(dialogItem, result);
          else settle(null);
        }}
        onError={error => { if (pending.current === dialogItem) settle(undefined, error); }} />}
    <Dialog open={!!dialog && !fileMethod && !isToolRequest(dialog) && dialog.method !== "camera.capture"} onClose={() => { if (!savingApproval) cancel(); }} layer="confirmation" className="fixed inset-0">
      <DialogOverlay />
      <div className="fixed inset-0 flex items-center justify-center p-4">
        <DialogContent className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6">
          <p className="mb-2 text-sm text-muted-foreground">Cove · Request from {app.name}</p>
          <DialogTitle>{reviewTitle(dialog)}</DialogTitle>
          {(dialog?.method === "images.generate" || dialog?.method === "images.recognize" || dialog?.method === "images.generatePixel") &&
            <BrowserAppImageReview app={app} request={dialog} onShare={value => void act(() => value)} onRemember={rememberPixelModel} onCancel={cancel} />}
          {dialog?.method === "web.readPage" && <>
            <p className="my-3 text-sm">Cove will request this URL and share the page title, final URL and readable text with {app.name}.</p>
            <p dir="ltr" className="max-h-32 overflow-auto break-all rounded-lg bg-muted p-3 text-sm">{dialog.url}</p>
          </>}
          {dialog?.method === "ui.confirm" && <p className="my-4 whitespace-pre-wrap">{dialog.message}</p>}
          {dialog?.method === "audio.open" && <div className="my-4 grid gap-2 text-sm">
            Choose a WAV, MP3, M4A or FLAC file up to {MAX_AUDIO_OPEN_BYTES / 1048576} MiB. {app.name} will receive the original recording, filename and any embedded metadata.
            <FilePicker label="Audio file for App" buttonLabel={readingAudio ? "Reading audio…" : "Choose audio file"}
              accept={AUDIO_ACCEPT} disabled={readingAudio}
              onPickerCancel={() => { if (pending.current === dialogItem && !dialogItem?.busy) settle(null); }}
              onChange={event => {
                if (pending.current !== dialogItem || dialogItem?.busy) return;
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void act(() => readAudioFile(file));
                else settle(null);
              }} />
          </div>}
          {dialog?.method === "files.open" && <div className="my-4 grid gap-2 text-sm">Choose UTF-8 text (.txt, .md, .csv, .tsv, .json), up to 1 MiB. Only this file's name and text are shared with this App.
            <FilePicker label="Text file for App" buttonLabel="Choose text file" accept={textFileAccept} onPickerCancel={() => settle(null)} onChange={event => {
              const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
              if (file) void act(() => readTextFile(file));
            }} />
          </div>}
          {(dialog?.method === "media.export" || dialog?.method === "audio.save") && <>
            <p className="my-3 break-all text-sm">{dialog.name}</p>
            <p className="text-sm text-muted-foreground">
              {dialog.method === "audio.save" ? describeWav(dialog.bytes) : `${dialog.file.type} · ${(dialog.file.size / 1048576).toFixed(2)} MiB`}. {saveLocation}
            </p>
          </>}
          {dialog?.method === "files.save" && <><p className="my-3 text-sm">Download {dialog.name} from this App. {saveLocation}</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{dialog.text.slice(0, 4000)}{dialog.text.length > 4000 ? "\n… Preview shortened; the download contains the complete text." : ""}</pre></>}
          {dialog?.method === "speech.speak" && <><p className="my-3 text-sm">Language: {dialog.language}. Uses an available local device voice. No remote voice fallback.</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{dialog.text}</pre></>}
          {dialog?.method === "speech.read" && <><p className="my-3 text-sm">{dialog.role ? `Read on this Mac using the speech settings for ${dialog.role}.` : dialog.language ? "Cove will read this on your Mac using a voice for the selected language." : "Japanese audio is generated on this Mac with Supertonic 3."}</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm" lang={dialog.language ?? (dialog.role ? undefined : "ja")}>{[dialog.text, ...(dialog.continuation ?? [])].join("\n\n")}</pre></>}
          {dialog?.method === "speech.setAutoplay" && <p className="my-3 text-sm">Allow {app.name} to play local speech automatically when you use this App copy. Cove remembers your choice. Turn off automatic reading in the App to revoke it.</p>}
          {error && <p role="alert" className="my-3 text-sm text-destructive">{error}</p>}
          {savingApproval?.request.method === "images.generatePixel" && <p role="status" className="mt-3 text-sm">Saving approval…</p>}
          <div className="mt-5 flex justify-end gap-2">
            <Button autoFocus variant="ghost" onClick={cancel} disabled={Boolean(savingApproval)}>Cancel</Button>
            {dialog?.method === "web.readPage" && <Button disabled={readingPage} onClick={() => void act((_request, item) => {
              setReadingPage(true);
              item.controller = new AbortController();
              return browserApps.readWebpage(item.app, dialog.url, item.controller.signal);
            })}>{readingPage ? "Reading…" : "Read and share"}</Button>}
            {dialog?.method === "ui.confirm" && <Button onClick={() => void act(() => ({confirmed: true}))}>Confirm</Button>}
            {isDownload(dialog?.method) && <Button disabled={Boolean(savingApproval)} onClick={() => void act(saveReviewedFile)}>Download file</Button>}
            {(dialog?.method === "speech.speak" || dialog?.method === "speech.read") && <Button onClick={() => void act(startReading)}>Start reading</Button>}
            {dialog?.method === "speech.setAutoplay" && <Button disabled={Boolean(savingApproval)} onClick={() => void act(approveAutoplay)}>{savingApproval ? "Saving approval…" : "Allow automatic reading"}</Button>}
          </div>
        </DialogContent>
      </div>
    </Dialog>
  </>;
  return {handle, resetDocument, playback, playbackError, autoplay, recordingContext, awaitingApproval: !!dialog, view};
}
