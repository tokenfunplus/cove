import { FilePicker } from "@/components/ui/file-input";
import { BrowserAppImageReview } from "./BrowserAppImageReview";
import { LocalFileToolsDialog } from "@/components/settings/LocalFileToolsDialog";
import { browserFileTools, isBrowserFileTool } from "@/lib/local-file-tools";
import { useEffect, useRef, useState } from "react";
import { browserApps, resolveModelRole, type BrowserApp } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { parseHostTool, prepareLocalVoice, readAppSpeech, readTextFile, speakAppText, stopAppSpeech, textFileAccept, type HostToolMethod, type HostToolRequest } from "@/lib/browser-app-host-tools";

type Pending = {
  request: HostToolRequest;
  app: BrowserApp;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  imageReviewChanged?: (open: boolean) => void;
  busy?: boolean;
  controller?: AbortController;
};
let dialogOwner: symbol | undefined;

export type SpeechPlayback = "idle" | "preparing" | "playing" | "failed";

export function useBrowserAppHostTools(app: BrowserApp, reload: number, surface: string, onPlayback?: (state: SpeechPlayback, failure?: string) => void) {
  const owner = useRef(Symbol("App host tools"));
  const current = useRef(app); current.current = app;
  const pending = useRef<Pending | undefined>(undefined);
  const alive = useRef(false);
  const pageHidden = useRef(false);
  const epoch = useRef(0);
  const lastToast = useRef(-Infinity);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [readingPage, setReadingPage] = useState(false);
  const [dialog, setDialog] = useState<HostToolRequest>();
  const [notice, setNotice] = useState("");
  const playback = useRef<SpeechPlayback>("idle");
  const playbackError = useRef<string | undefined>(undefined);
  const [showHostStop, setShowHostStop] = useState(false);
  function setPlayback(state: SpeechPlayback, hostControls = false, failure?: string) {
    playback.current = state;
    playbackError.current = failure;
    setShowHostStop((state === "preparing" || state === "playing") && hostControls);
    onPlayback?.(state, failure);
  }
  const [error, setError] = useState("");

  function settle(value: unknown, failure?: Error) {
    const item = pending.current;
    if (!item) return;
    pending.current = undefined;
    clearTimeout(item.timer);
    item.imageReviewChanged?.(false);
    if (dialogOwner === owner.current) dialogOwner = undefined;
    setReadingPage(false); setDialog(undefined); setError("");
    if (failure) {
      item.controller?.abort();
      item.reject(failure);
    } else item.resolve(value);
  }
  function clearView() {
    setReadingPage(false); setDialog(undefined); setNotice(""); setError("");
    if (playback.current !== "idle") setPlayback("idle");
  }
  function start() {
    if (pageHidden.current) return;
    alive.current = true; epoch.current++;
    clearView();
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
    stopAppSpeech(owner.current);
    clearTimeout(noticeTimer.current);
  }
  function resetDocument() {
    if (!alive.current) return;
    stop();
    start();
  }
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
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => {
      stop(); window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, [app.id, app.generation, app.revision, reload, surface]);

  async function authorize(method: HostToolMethod) {
    const version = epoch.current;
    const frozen = current.current;
    const capability = method === "speech.stop" || method === "speech.read" ? "speech.speak" : method;
    if (!method.startsWith("ui.") && !frozen.grants.includes(capability))
      throw new Error(`Allow ${capability} in App settings first.`);
    await browserApps.rpc(frozen, method);
    if (!alive.current || version !== epoch.current || frozen.generation !== current.current.generation)
      throw new Error("App changed before the host request completed.");
  }
  async function handle(method: HostToolMethod, params: unknown, onImageReviewChange?: (open: boolean) => void) {
    if (surface === "inline") throw new Error("Saved App views cannot use host tools.");
    const request = parseHostTool(method, params);
    const version = epoch.current;
    if (!alive.current) throw new Error("App closed.");
    if (request.method === "speech.stop") {
      // Stop this frame's speech before yielding to the authorization request.
      if (pending.current?.request.method === "speech.read") settle({accepted: false});
      else if (pending.current?.request.method === "speech.speak" && pending.current.controller)
        settle(undefined, new Error("Device speech was stopped before it started."));
      stopAppSpeech(owner.current);
      await authorize(method);
      return {stopped: true};
    }
    const frozen = current.current;
    if (request.method === "speech.read") resolveModelRole(frozen, request.role);
    await authorize(method);
    if (request.method === "ui.toast") {
      if (performance.now() - lastToast.current < 2000) throw new Error("Wait before showing another App notice.");
      lastToast.current = performance.now(); clearTimeout(noticeTimer.current);
      setNotice(request.message);
      noticeTimer.current = setTimeout(() => { if (alive.current && version === epoch.current) setNotice(""); }, 5000);
      return {ok: true};
    }
    if (dialogOwner) throw new Error("Another App request is awaiting review. Finish or cancel it first.");
    dialogOwner = owner.current;
    return new Promise((resolve, reject) => {
      const isImageReview = method.startsWith("images.") || isBrowserFileTool(method);
      const timer = setTimeout(() => settle(undefined, new Error("Host request expired. Try again.")), isImageReview ? 600000 : 90000);
      const imageReviewChanged = isImageReview || method === "web.readPage" ? onImageReviewChange : undefined;
      pending.current = {request, app: frozen, resolve, reject, timer, imageReviewChanged};
      imageReviewChanged?.(true);
      setError(""); setDialog(request);
    });
  }
  async function act(action: (request: HostToolRequest, item: Pending) => Promise<unknown> | unknown) {
    const item = pending.current;
    if (!item || item.busy) return;
    item.busy = true;
    try {
      if (item.request.method === "speech.speak") {
        item.controller = new AbortController();
        await prepareLocalVoice(item.request.language, item.controller.signal);
      }
      if (pending.current !== item) return;
      // Managed speech performs its final check when admitting the WAV request.
      // Creating the audio context here retains the Start reading click.
      if (item.request.method !== "speech.read") await authorize(item.request.method);
      if (pending.current !== item) return;
      const value = await action(item.request, item);
      if (pending.current !== item) return;
      if (item.request.method === "files.open") await authorize(item.request.method);
      if (pending.current === item) settle(value);
    } catch (failure) {
      if (pending.current === item) {
        item.busy = false;
        item.controller = undefined;
        setReadingPage(false);
        setError(failure instanceof Error ? failure.message : "Host operation failed.");
      }
    }
  }
  function cancel() {
    pending.current?.controller?.abort();
    settle(dialog?.method === "ui.confirm" ? {confirmed: false} : (dialog?.method === "web.readPage" || dialog?.method === "files.open" || dialog?.method.startsWith("images.") || dialog?.method === "speech.transcribe") ? null : dialog?.method === "files.save" ? {downloaded: false} : dialog?.method === "speech.read" ? {accepted: false} : {started: false});
  }
  async function startReading(request: HostToolRequest, item: Pending) {
    const version = epoch.current;
    clearTimeout(noticeTimer.current);
    setNotice("");
    if (request.method === "speech.read") {
      const hostControls = request.controls !== "app";
      readAppSpeech(owner.current,
        signal => browserApps.readSpeech(item.app, request.text, request.rate, signal, request.role),
        () => { if (alive.current && version === epoch.current) setPlayback("playing", hostControls); },
        failure => {
          if (!alive.current || version !== epoch.current) return;
          setPlayback(failure ? "failed" : "idle", false, failure);
          if (failure && hostControls) setNotice(failure);
        });
      setPlayback("preparing", hostControls);
      return {accepted: true};
    }
    if (request.method !== "speech.speak") throw new Error("Speech request changed.");
    let finished = false;
    try {
      await speakAppText(owner.current, request, failure => {
        finished = true;
        if (!alive.current || version !== epoch.current) return;
        setPlayback(failure ? "failed" : "idle");
        if (failure && request.controls !== "app") setNotice(failure);
      }, item.controller?.signal);
    } catch (failure) {
      if (pending.current === item) {
        const error = failure instanceof Error ? failure : new Error("Device speech could not start.");
        // A second request can fail while the current utterance continues playing.
        if (playback.current !== "playing") setPlayback("failed");
        settle(undefined, error);
        if (request.controls !== "app") setNotice(error.message);
      }
      return;
    }
    if (pending.current === item && !finished) setPlayback("playing", request.controls !== "app");
    return {started: true};
  }
  const title = dialog?.method === "web.readPage" ? "Read a public webpage" : dialog?.method === "images.generate" ? "Generate an image" : dialog?.method === "images.recognize" ? "Recognize an image" : dialog?.method === "ui.confirm" ? dialog.title : dialog?.method === "files.open" ? "Import a text file" : dialog?.method === "files.save" ? "Export a text file" : "Read aloud on this device";
  const fileMethod = dialog && isBrowserFileTool(dialog.method) ? dialog.method : undefined;
  const view = <>
    {notice && <div role="status" className="rounded-lg border border-border bg-muted p-3 text-sm"><strong>{app.name}</strong><p className="whitespace-pre-wrap">{notice}</p></div>}
    {showHostStop && <Button className="absolute right-3 top-3 z-10" variant="outline" size="sm" onClick={() => stopAppSpeech(owner.current)}>Stop reading</Button>}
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
    <Dialog open={!!dialog && !fileMethod} onClose={cancel} layer="confirmation" className="fixed inset-0">
      <DialogOverlay />
      <div className="fixed inset-0 flex items-center justify-center p-4">
        <DialogContent className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6">
          <p className="mb-2 text-sm text-muted-foreground">Cove · Request from {app.name}</p>
          <DialogTitle>{title}</DialogTitle>
          {(dialog?.method === "images.generate" || dialog?.method === "images.recognize") &&
            <BrowserAppImageReview app={app} request={dialog} onShare={value => void act(() => value)} onCancel={cancel} />}
          {dialog?.method === "web.readPage" && <>
            <p className="my-3 text-sm">Cove will request this URL and share the page title, final URL and readable text with {app.name}.</p>
            <p dir="ltr" className="max-h-32 overflow-auto break-all rounded-lg bg-muted p-3 text-sm">{dialog.url}</p>
          </>}
          {dialog?.method === "ui.confirm" && <p className="my-4 whitespace-pre-wrap">{dialog.message}</p>}
          {dialog?.method === "files.open" && <div className="my-4 grid gap-2 text-sm">Choose UTF-8 text (.txt, .md, .csv, .tsv, .json), up to 1 MiB. Only this file's name and text are shared with this App.
            <FilePicker label="Text file for App" buttonLabel="Choose text file" accept={textFileAccept} onPickerCancel={() => settle(null)} onChange={event => {
              const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
              if (file) void act(() => readTextFile(file));
            }} />
          </div>}
          {dialog?.method === "files.save" && <><p className="my-3 text-sm">Download {dialog.name} from this App. Your browser controls the save location.</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{dialog.text.slice(0, 4000)}{dialog.text.length > 4000 ? "\n… Preview shortened; the download contains the complete text." : ""}</pre></>}
          {dialog?.method === "speech.speak" && <><p className="my-3 text-sm">Language: {dialog.language}. Uses an available local device voice. No remote voice fallback.</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{dialog.text}</pre></>}
          {dialog?.method === "speech.read" && <><p className="my-3 text-sm">{dialog.role ? `Read on this Mac using the speech settings for ${dialog.role}.` : "Japanese audio is generated on this Mac with Supertonic 3."}</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm" lang={dialog.role ? undefined : "ja"}>{dialog.text}</pre></>}
          {error && <p role="alert" className="my-3 text-sm text-destructive">{error}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <Button autoFocus variant="ghost" onClick={cancel}>Cancel</Button>
            {dialog?.method === "web.readPage" && <Button disabled={readingPage} onClick={() => void act((_request, item) => {
              setReadingPage(true);
              item.controller = new AbortController();
              return browserApps.readWebpage(item.app, dialog.url, item.controller.signal);
            })}>{readingPage ? "Reading…" : "Read and share"}</Button>}
            {dialog?.method === "ui.confirm" && <Button onClick={() => void act(() => ({confirmed: true}))}>Confirm</Button>}
            {dialog?.method === "files.save" && <Button onClick={() => void act(request => {
              if (request.method !== "files.save") throw new Error("Export request changed.");
              const url = URL.createObjectURL(new Blob([request.text], {type: "text/plain;charset=utf-8"}));
              const link = document.createElement("a"); link.href = url; link.download = request.name;
              document.body.append(link);
              try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
              return {downloaded: true};
            })}>Download file</Button>}
            {(dialog?.method === "speech.speak" || dialog?.method === "speech.read") && <Button onClick={() => void act(startReading)}>Start reading</Button>}
          </div>
        </DialogContent>
      </div>
    </Dialog>
  </>;
  return {handle, resetDocument, playback, playbackError, view};
}
