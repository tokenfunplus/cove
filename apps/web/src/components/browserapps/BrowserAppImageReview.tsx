import { FilePicker } from "@/components/ui/file-input";
import { useEffect, useRef, useState } from "react";
import type { LocalModelStatus } from "@cove/api-contract";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { getSettings } from "@/api/settings";
import { getLocalModels } from "@/api/local-models";
import { Button } from "@/components/ui/button";
import { FrontSelect } from "@/components/ui/front-select";
import type { HostToolRequest } from "@/lib/browser-app-host-tools";
import { readFileBase64 } from "@/lib/read-file-base64";
import { navigateWorkspace } from "@/lib/workspace-navigation";

type ImageRequest = Extract<HostToolRequest, {prompt: string}>;
export type GeneratedImage = {mimeType: "image/png"; dataUrl: string; width: number; height: number};
type Result = {text: string} | GeneratedImage;

export function isReadyPixelModel(model: LocalModelStatus) {
  return model.runtime_ready && model.state === "installed" && model.role === "text_to_image" &&
    (model.sprite_size ?? 0) > 0;
}

export function BrowserAppImageReview({app, request, onShare, onRemember, onCancel}: {
  app: BrowserApp; request: ImageRequest; onShare: (value: Result) => void; onCancel: () => void;
  onRemember: (model: string, value: GeneratedImage, signal: AbortSignal) => Promise<void>;
}) {
  const recognize = request.method === "images.recognize";
  const supplied = request.method === "images.recognize" ? request.image : undefined;
  const pixel = request.method === "images.generatePixel";
  const requestedModel = request.method === "images.generatePixel" ? request.model : undefined;
  const [models, setModels] = useState<LocalModelStatus[]>();
  const [requestedName, setRequestedName] = useState("");
  const [model, setModel] = useState("");
  const [file, setFile] = useState<File>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getLocalModels(controller.signal),
      recognize ? getSettings().then(settings => settings.active_model_set[0]).catch(() => undefined) : undefined,
    ]).then(([list, chat]) => {
      if (controller.signal.aborted) return;
      setRequestedName(list.find(row => row.id === requestedModel)?.name ?? requestedModel ?? "");
      const ready = list.filter(row => (!requestedModel || row.id === requestedModel) && row.runtime_ready && row.state === "installed" &&
        (recognize ? row.role === "chat" && row.projector : pixel ? isReadyPixelModel(row) : row.role === "text_to_image"));
      setModels(ready);
      const preferred = chat?.provider_id === "cove-local" && ready.find(row => row.id === chat.model_id);
      setModel((preferred || ready[0])?.id ?? "");
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load local models.");
    });
    return () => { controller.abort(); running.current?.abort(); };
  }, [recognize, pixel, requestedModel]);

  async function run() {
    if (!model || running.current || (recognize && !file && !supplied)) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true); setError(""); setResult(undefined);
    try {
      let value: Result;
      if (recognize && (file || supplied)) {
        const png = file ? await readFileBase64(file, controller.signal) : supplied!.slice(22);
        value = await browserApps.recognizeImage(app, model, request.prompt, png, controller.signal);
      } else {
        const {png_base64} = await browserApps.generateImage(app, model, request.prompt, controller.signal);
        const size = models?.find(row => row.id === model)?.sprite_size ?? 512;
        value = {mimeType: "image/png", dataUrl: "data:image/png;base64," + png_base64, width: size, height: size};
      }
      if (controller.signal.aborted) return;
      if (pixel && "dataUrl" in value) await onRemember(model, value, controller.signal);
      else setResult(value);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Local inference failed.");
    } finally {
      running.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="mt-4 grid gap-3 text-sm">
    {pixel && <p>{requestedName ? `Allow ${app.name} to use ${requestedName} on this Mac.` : `Choose a local pixel model for ${app.name}.`} Cove will remember your approval for this copy.</p>}
    <p className="whitespace-pre-wrap break-words">{request.prompt}</p>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!models && !error && <p role="status">Checking installed models…</p>}
    {models?.length === 0 && <>
      <p>{requestedName ? `${requestedName} is not ready. Install it in Discover to generate images.` : `No installed ${recognize ? "image recognition" : pixel ? "pixel" : "text-to-image"} model is ready on this Mac.`}</p>
      <Button variant="outline" onClick={() => {
        onCancel();
        navigateWorkspace(recognize ? "/#discover-vision" : "/#discover-image-generation");
      }}>Discover models</Button>
    </>}
    {!!models?.length && <>
      {!requestedModel && <FrontSelect label="Local model" ariaLabel="Local model" value={model} disabled={busy}
        options={models.map(row => ({value: row.id, label: row.name}))}
        onValueChange={value => { setModel(value); setResult(undefined); }} />}
      {recognize && <div className="grid gap-2">{supplied && !file
        ? <><p>Review the picture from {app.name} or choose another PNG.</p><img className="max-h-48 max-w-full object-contain" src={supplied} alt="Picture provided by the app" /></>
        : "Choose a PNG up to 4 MiB. You can review the answer before sharing it."}
        <FilePicker label="PNG for recognition" buttonLabel="Choose PNG" accept=".png,image/png" disabled={busy} onChange={event => {
          const selected = event.currentTarget.files?.[0];
          setResult(undefined); setError(""); setFile(undefined);
          if (!selected) return;
          if (!selected.size || selected.size > 4 * 1024 * 1024) {
            setError("Choose a PNG between 1 byte and 4 MiB."); return;
          }
          setFile(selected);
        }} />
        {file && <span className="break-all text-muted-foreground">{file.name}</span>}
      </div>}
      <Button variant="outline" disabled={busy || (recognize && !file && !supplied)} onClick={() => void run()}>
        {recognize ? "Recognize PNG" : pixel ? "Generate and remember" : "Generate preview"}
      </Button>
      {busy && <p role="status">{recognize ? "Recognizing the image on this Mac…" : "Generating the image on this Mac…"}</p>}
      {result && ("text" in result ? <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">{result.text}</p>
        : <img src={result.dataUrl} alt={request.prompt} width={result.width} height={result.height} className={`h-auto max-h-72 max-w-full rounded-lg object-contain ${result.width < 512 ? "w-72 [image-rendering:pixelated]" : ""}`} />)}
      {result && <Button onClick={() => onShare(result)}>{recognize ? "Share answer" : "Use this image"}</Button>}
    </>}
  </div>;
}
