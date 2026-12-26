import { useEffect, useRef, useState } from "react";
import type { LocalProcessingResult } from "@cove/api-contract";
import { useLocalModels } from "@/api/hooks/useLocalModels";
import { processLocalFile } from "@/api/local-models";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { FileInput } from "@/components/ui/file-input";
import { FrontSelect } from "@/components/ui/front-select";
import { Textarea } from "@/components/ui/textarea";
import { TextLink } from "@/components/ui/text-link";
import { localFileTools, rememberFileTool, type LocalFileTool } from "@/lib/local-file-tools";
import { readFileBase64 } from "@/lib/read-file-base64";
import { canRecordMicrophone, recordMicrophone } from "@/lib/microphone-recording";
import { LocalModelControl } from "./LocalModelControl";

const languages = [
  { value: "", label: "Detect automatically" },
  { value: "en", label: "English" },
  { value: "zh", label: "Chinese" },
  { value: "ja", label: "Japanese" },
];

type Run = (file: { name: string; data: string }, signal: AbortSignal, language: string, model: string) => Promise<LocalProcessingResult>;
type Recording = {controller: AbortController; stop?: () => void};

export function LocalFileToolsDialog({ tool, initialModel, initialFile, useLabel="Add to draft", onClose, onUseText, onSavePNG, app }: {
  tool: LocalFileTool;
  initialModel?: string;
  useLabel?:string;
  initialFile?: File;
  onClose: () => void;
  onUseText?: (text: string) => boolean;
  onSavePNG?: (data: string) => void;
  app?: { name: string; run: Run; share: (result: LocalProcessingResult) => Promise<void> };
}) {
  const config = localFileTools[tool];
  const models = useLocalModels();
  const [selection, setSelection] = useState(initialModel);
  const candidates = models.data?.filter(item => item.role === tool) ?? [];
  const preferred = candidates.find(item => item.id === config.defaultModel && item.state === "installed")
    ?? candidates.find(item => item.state === "installed");
  const modelId = selection ?? preferred?.id ?? config.defaultModel;
  const model = candidates.find(item => item.id === modelId);
  const [file, setFile] = useState(initialFile);
  const [language, setLanguage] = useState("");
  const [result, setResult] = useState<LocalProcessingResult>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sharing, setSharing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const record = useRef<Recording | null>(null);
  const ready = model?.state === "installed" && model.runtime_ready;
  const audio = tool === "transcription";
  const canRecord = audio && canRecordMicrophone();
  const png = result?.png_base64 ? `data:image/png;base64,${result.png_base64}` : undefined;

  useEffect(() => () => {
    active.current?.abort();
    record.current?.controller.abort();
    record.current = null;
  }, []);

  function choose(next: File | undefined) {
    setFile(next);
    setResult(undefined);
    setText("");
    setError("");
    setNotice("");
  }

  async function startRecording() {
    const operation: Recording = {controller: new AbortController()};
    record.current = operation;
    choose(undefined);
    setRecording(true);
    try {
      const capture = await recordMicrophone(operation.controller.signal);
      operation.stop = capture.stop;
      const file = await capture.file;
      if (record.current !== operation) return;
      if (file) choose(file);
      else setError("No sound was recorded. Check the selected microphone and try again.");
    } catch {
      if (record.current === operation)
        setError("Microphone access is unavailable. Check browser permissions or choose a recording.");
    } finally {
      if (record.current === operation) {
        record.current = null;
        setRecording(false);
      }
    }
  }

  function stopRecording() {
    if (record.current?.stop) record.current.stop();
    else if (record.current) {
      record.current.controller.abort();
      record.current = null;
      setRecording(false);
    }
  }

  async function run() {
    if (!file || active.current || !ready) return;
    if (file.size < 1 || file.size > config.limit) {
      setError(config.hint);
      return;
    }
    const controller = new AbortController();
    setSelection(modelId);
    active.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    setResult(undefined);
    setText("");
    try {
      const data = await readFileBase64(file, controller.signal);
      const attachment = { name: file.name, data };
      const output = await (app ? app.run(attachment, controller.signal, language, modelId) : processLocalFile(modelId, attachment, controller.signal, language));
      if (!controller.signal.aborted) {
        if (!app) rememberFileTool(tool);
        setResult(output);
        setText(output.text ?? "");
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Local processing failed.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Text copied.");
    } catch {
      setError("Select the text and copy it from the preview.");
    }
  }

  async function share() {
    if (!app || !result || sharing) return;
    setSharing(true);
    try {
      await app.share(png ? { png_base64: result.png_base64 } : { text });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The result could not be shared.");
    } finally {
      setSharing(false);
    }
  }

  return <Dialog open label={config.title} onClose={onClose} layer={app ? "confirmation" : undefined} className="fixed inset-0 z-80 flex items-center justify-center p-3">
    <DialogOverlay />
    <DialogContent className="grid max-h-full w-full max-w-lg gap-4 overflow-y-auto rounded-2xl p-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{config.title}</h3>
          <p className="text-sm text-muted-foreground">{app ? `${app.name} requested this local tool.` : `${model?.name ?? "Local model"} · On this Mac`}</p>
        </div>
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </header>
      <p className="text-sm text-muted-foreground">{config.hint}</p>
      {audio && candidates.length > 1 && <FrontSelect label="Transcription model" value={modelId}
        options={candidates.map(item => ({ value: item.id, label: item.name }))}
        disabled={busy || recording || sharing} onValueChange={id => { setSelection(id); choose(file); }} />}
      {!ready ? <LocalModelControl id={modelId} /> : <>
        <FileInput ref={input} aria-label={audio ? "Choose an audio file" : "Choose a file"} accept={config.accept}
          className="sr-only" tabIndex={-1} disabled={busy || recording}
          onChange={event => { choose(event.target.files?.[0]); event.target.value = ""; }} />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" disabled={busy || recording} onClick={() => input.current?.click()}>Choose file</Button>
          {canRecord && <Button variant="outline" disabled={busy} onClick={() => recording ? stopRecording() : void startRecording()}>
            {recording ? "Stop recording" : "Record audio"}
          </Button>}
          {file && <span className="min-w-0 break-all text-sm text-muted-foreground">{file.name}</span>}
        </div>
        {audio && <FrontSelect label="Spoken language" value={language} onValueChange={setLanguage} options={languages} disabled={busy} />}
        <div className="flex items-center gap-2">
          <Button disabled={!file || busy || recording} onClick={() => void run()}>{config.title}</Button>
          {busy && <Button variant="outline" onClick={() => active.current?.abort()}>Stop</Button>}
        </div>
      </>}
      {busy && <p role="status" className="text-sm text-muted-foreground">Processing on this Mac…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && (png ? <figure className="grid gap-2">
        <img src={png} alt="Image with its background removed" className="max-h-80 w-full rounded-lg border border-border bg-muted object-contain" />
        {!app && <figcaption>{onSavePNG && result.png_base64
          ? <Button variant="outline" onClick={() => onSavePNG(result.png_base64!)}>Save PNG</Button>
          : <TextLink href={png} download="foreground.png">Save PNG</TextLink>}</figcaption>}
      </figure> : <label className="grid gap-2 text-sm">
        {audio ? "Transcript" : "Recognized text"}
        <Textarea rows={7} value={text} placeholder="No text was recognized." maxLength={60_000} onChange={event => setText(event.target.value)} />
      </label>)}
      {result && (app ? <Button disabled={sharing || (!png && !text.trim())} onClick={() => void share()}>Share with {app.name}</Button> :
        !png && <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!text.trim()} onClick={() => void copyText()}>Copy text</Button>
          {onUseText && <Button disabled={!text.trim()} onClick={() => {
            if (onUseText(text.trim())) onClose();
            else setNotice("Wait until the current chat is ready, then try adding the text again.");
          }}>{useLabel}</Button>}
        </div>)}
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    </DialogContent>
  </Dialog>;
}
