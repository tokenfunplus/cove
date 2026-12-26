import { useEffect, useRef, useState } from "react";
import type { LocalToolInput, LocalToolPoint, LocalToolResult } from "@cove/api-contract";
import type { BrowserApp } from "@/api/browser-apps";
import { useLocalModels, useWordTimingLocales } from "@/api/hooks/useLocalModels";
import { runLocalTool } from "@/api/local-models";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { FilePicker } from "@/components/ui/file-input";
import { FrontSelect } from "@/components/ui/front-select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { localFileTools } from "@/lib/local-file-tools";
import { localTools, mediaInput, methods, parseLocalTool, tableCSV, type LocalToolMethod, type LocalToolRequest } from "@/lib/local-tools";
import { readFileBase64 } from "@/lib/read-file-base64";
import { LocalModelControl } from "./LocalModelControl";
import { AudioPreview, LocalToolResults } from "./LocalToolResults";

type Props = {
  initialMethod?: LocalToolMethod;
  onClose: () => void;
  onUseText?: (text: string) => boolean;
  app?: {copy: BrowserApp; request: LocalToolRequest; share: (value: LocalToolResult) => Promise<void>};
};

const isAudio = (method: LocalToolMethod) => method === "local.segments" || method === "local.denoise";
const choices = methods.map(value => ({value, label: localTools[value].title}));
function timingChoices(locales: string[]) {
  if (!locales.length) return [];
  const names = new Intl.DisplayNames("en", {type: "language"});
  return locales.map(tag => {
    const language = tag.replaceAll("_", "-");
    return {value: "word-timing-" + tag, language, label: (names.of(language) ?? language) + " · Word timing on this Mac"};
  });
}
// Only host-defined MIME types can appear in a picked file's preview URL.
const previewTypes = new Map([
  ["png", "image/png"], ["jpg", "image/jpeg"], ["jpeg", "image/jpeg"],
  ["wav", "audio/wav"], ["m4a", "audio/mp4"], ["mp3", "audio/mpeg"],
  ["aac", "audio/aac"], ["aiff", "audio/aiff"], ["caf", "audio/x-caf"], ["flac", "audio/flac"],
]);

export function LocalToolDialog(props: Props) {
  const [step, setStep] = useState({method: props.app?.request.method ?? props.initialMethod ?? methods[0], source: ""});
  return <Dialog open label={localTools[step.method].title} onClose={props.onClose} layer={props.app ? "confirmation" : undefined}
    className="fixed inset-0 z-80 flex items-center justify-center p-3">
    <DialogOverlay />
    <DialogContent className="grid max-h-full w-full max-w-xl gap-4 overflow-y-auto rounded-2xl p-5 text-sm">
      <ToolStep key={step.method} {...props} {...step} next={(method, source = "") => setStep({method,source})} />
    </DialogContent>
  </Dialog>;
}

function ToolStep({method, app, source, next, onClose, onUseText}: Props & {
  method: LocalToolMethod; source: string; next: (method: LocalToolMethod, source?: string) => void;
}) {
  const request = app?.request;
  const config = localTools[method];
  const models = useLocalModels();
  const installed = (id: string) => models.data?.some(item => item.id === id && item.state === "installed" && item.runtime_ready);
  const model = models.data?.find(item => item.id === config.id);
  const audio = isAudio(method);
  const rank = method === "local.rerank";
  const embed = method === "local.embed";
  const select = method === "local.cutout";
  const document = ["local.table","local.layout","local.unwarp","local.orient"].includes(method);
  const picker = audio ? localFileTools.transcription : document ? localFileTools.ocr : localFileTools.background_removal;
  const supplied = request?.image ?? request?.audio;
  const [preview, setPreview] = useState(supplied ?? source);
  const [file, setFile] = useState<LocalToolInput["file"]>();
  const [page, setPage] = useState("1");
  const [pageReady, setPageReady] = useState(false);
  const [points,setPoints] = useState<LocalToolPoint[]>(request?.points ?? []);
  const [exclude,setExclude] = useState(false);
  const [query,setQuery] = useState(request?.query ?? "");
  const [text,setText] = useState("");
  const [readText,setReadText] = useState(request?.readText ?? false);
  const [transcribe,setTranscribe] = useState(request?.transcribe ?? false);
  const [asr,setAsr] = useState("");
  const [error,setError] = useState("");
  const [result,setResult] = useState<LocalToolResult>();
  const [match,setMatch] = useState<number>();
  const [running,setRunning] = useState(false);
  const [sharing,setSharing] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  const busy = running || sharing;
  const pdf = file?.name === "input.pdf";
  const validPage = Number.isInteger(+page) && +page >= 1 && +page <= 50;
  useEffect(() => {
    if (!pdf || !validPage) return;
    const job = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await runLocalTool(method, {file, page: +page, previewPage: true}, job.signal, app?.copy);
        if (job.signal.aborted) return;
        if (!result.dataUrl?.startsWith("data:image/png;base64,")) throw new Error("Invalid preview.");
        setPreview(result.dataUrl);
      } catch {
        if (!job.signal.aborted) setError("Could not preview this PDF page. Check the page number and file.");
      }
    }, 200);
    return () => { clearTimeout(timer); job.abort(); };
  }, [pdf, file, page, validPage, method, app?.copy]);
  const passages = request?.passages ?? text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const asrs = models.data?.filter(m => m.role === "transcription") ?? [];
  const mayTranscribe = method === "local.segments" && (!app || !!request?.transcribe);
  const locales = useWordTimingLocales(mayTranscribe);
  const timing = timingChoices(mayTranscribe ? locales.data ?? [] : []);
  const preferred = timing.find(item => item.language === navigator.language) ??
    timing.find(item => item.language.split("-")[0] === navigator.language.split("-")[0]);
  const managed = asrs.find(m => installed(m.id))?.id;
  const transcriber = asr || (installed(config.id) && managed) || preferred?.value || timing[0]?.value ||
    managed || localFileTools.transcription.defaultModel;
  const timed = transcribe && timing.some(item=>item.value===transcriber);
  const companion = timed ? "" : readText ? localFileTools.ocr.defaultModel : transcribe ? transcriber : "";
  const hasInput = rank ? !!(query.trim() && passages.length) : (!!file || !!preview || (embed && !!query.trim()));
  const checking = mayTranscribe && locales.isLoading;
  const ready = hasInput && !checking && (timed || installed(config.id)) && (!pdf || (validPage && pageReady)) &&
    (!select || points.length > 0) && (!companion || installed(companion));

  function clear() {
    setResult(undefined);
    setMatch(undefined);
    setError("");
  }

  async function perform(operation: (signal: AbortSignal) => Promise<void>) {
    if (active.current || sharing) return;
    clear();
    const job = new AbortController();
    active.current = job;
    setRunning(true);
    try {
      await operation(job.signal);
    } catch (cause) {
      if (!job.signal.aborted) setError(cause instanceof Error ? cause.message : "Local processing failed.");
    } finally {
      active.current = null;
      setRunning(false);
    }
  }

  function choose(input: File) {
    void perform(async signal => {
      setFile(undefined);
      setPreview("");
      setPageReady(false);
      setPage("1");
      const ext = input.name.split(".").pop()?.toLowerCase();
      if (!ext || !picker.accept.split(",").includes("." + ext) || !input.size || input.size > picker.limit)
        throw new Error(picker.hint);
      const data = await readFileBase64(input,signal);
      if (signal.aborted) return;
      setFile({name:"input." + ext, data});
      setPoints(request?.points ?? []);
      setExclude(false);
      const mime = previewTypes.get(ext);
      if (mime) setPreview(`data:${mime};base64,${data}`);
    });
  }

  function run() {
    void perform(async signal => {
      const input: LocalToolInput = {};
      if (rank) {
        parseLocalTool(method,{query, passages});
        Object.assign(input,{query,passages});
      } else if (embed && !preview) {
        input.query = parseLocalTool(method,{query}).query;
      } else {
        input.file = file ?? mediaInput(preview,audio);
        if (pdf) {
          if (!validPage || !pageReady) throw new Error("Preview a page from 1 to 50 first.");
          input.page = +page;
        }
        if (select) input.points = points;
        if (readText) input.readText = true;
        if (transcribe) {
          // Keep this result bound to the selected recognizer if model inventory changes.
          setAsr(transcriber);
          input.transcriber = transcriber;
        }
      }
      const value = await runLocalTool(method,input,signal,app?.copy);
      if (signal.aborted) return;
      if (!app && embed && value.vector && preview && query.trim()) {
        const description = await runLocalTool(method,{query:parseLocalTool(method,{query}).query},signal);
        if (signal.aborted) return;
        if (description.vector) setMatch(value.vector.reduce((total,x,i) => total + x * description.vector![i],0));
      }
      setResult(value);
    });
  }

  async function share() {
    if (!app || !result || busy) return;
    setSharing(true);
    try { await app.share(result); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not share the result."); }
    finally { setSharing(false); }
  }

  function changePoints(value: LocalToolPoint[]) {
    clear();
    setPoints(value);
    if (!value.length) setExclude(false);
  }

  const draft = result?.cells ? tableCSV(result.cells) :
    result?.ranking?.map(item => passages[item.index]).join("\n\n") ??
    (result?.segments ?? result?.regions)?.map(item => item.text).filter(Boolean).join(timed ? "" : "\n").trim();
  const missingWords = timed && !result?.segments?.every(segment => segment.text?.trim());
  const nextSteps = methods.filter(m => m !== method && m !== "local.rerank" && isAudio(m) === audio);
  return <>
    <header className="flex items-start justify-between gap-3">
      <div>
        <h3 className="text-lg font-semibold">{app ? config.title : "Local tools"}</h3>
        <p className="text-muted-foreground">{app ? `${app.copy.name} requested this tool. Only the result you share goes back to the App.` : "On this Mac · Run one step at a time"}</p>
      </div>
      <Button variant="ghost" onClick={onClose}>Close</Button>
    </header>
    {!app && <FrontSelect ariaLabel="Local tool" value={method} options={choices} disabled={busy} onValueChange={m => next(m as LocalToolMethod)}/>}
    <p className="text-muted-foreground">{timed ? "macOS Speech" : model?.name ?? config.id} · {config.hint}</p>
    {checking ? <p role="status">Checking languages on this Mac…</p> :
      !timing.length && !installed(config.id) ? <LocalModelControl id={config.id} compact/> : <>
      {!rank && !request?.query && <>
        {!supplied && <>
          <div className="flex flex-wrap items-center gap-2">
            <FilePicker label="Local input" buttonLabel={audio ? "Choose audio" : document ? "Choose image or PDF" : "Choose image"}
              disabled={busy} accept={picker.accept} onChange={e => {
                const item = e.target.files?.[0];
                e.target.value = "";
                if (item) choose(item);
              }}/>
            {(preview || pdf) && <Button variant="ghost" disabled={busy} onClick={() => {
              setFile(undefined); setPreview(""); changePoints(request?.points ?? []);
            }}>Clear input</Button>}
          </div>
          <p className="text-xs text-muted-foreground">{audio ? "Up to 16 MiB and five minutes." : "PNG or JPEG up to 4 MiB."} {document && "Or one page of a PDF up to 4 MiB."}</p>
        </>}
        {pdf && <>
          <label>PDF page<Input value={page} type="number" min={1} max={50} disabled={busy} onChange={e => {
            setPage(e.target.value); setPageReady(false); setPreview(""); clear();
          }}/></label>
          {!validPage ? <p role="alert">Choose a page from 1 to 50.</p> :
            !preview && !error && <p role="status">Preparing page preview…</p>}
        </>}
        {preview && (audio ? <AudioPreview source={preview} player={player}/> :
          <div className="relative mx-auto w-fit max-w-full">
            <img className={`block max-h-64 max-w-full rounded-lg ${select ? "cursor-crosshair" : ""}`} src={preview}
              alt={pdf ? `PDF page ${page} preview` : "Input preview"} draggable={false}
              onLoad={() => { if (pdf) setPageReady(true); }}
              onError={() => { if (pdf) { setPageReady(false); setError("Could not display this PDF page."); } }}
              onClick={e => {
                if (!select || busy || points.length >= 16) return;
                const bounds = e.currentTarget.getBoundingClientRect();
                changePoints([...points,{x:(e.clientX-bounds.left)/bounds.width,y:(e.clientY-bounds.top)/bounds.height,exclude}]);
              }}/>
            {points.map((point,i) => <span key={i} aria-hidden className={`pointer-events-none absolute size-3 -translate-1/2 rounded-full border-2 border-white shadow ${point.exclude ? "bg-red-500" : "bg-blue-500"}`}
              style={{left:point.x*100+"%",top:point.y*100+"%"}}/>)}
          </div>)}
        {select && preview && <div className="flex flex-wrap items-center gap-3">
          <span>Click the subject or enter a point · {points.length}/16</span>
          <label className="flex items-center gap-2"><Checkbox disabled={busy || !points.length} checked={exclude}
            onCheckedChange={v => setExclude(v === true)}/>Exclude</label>
          <Button variant="outline" size="sm" disabled={busy || !points.length} onClick={() => changePoints(points.slice(0,-1))}>Undo point</Button>
          <PointControls disabled={busy || points.length >= 16} add={(x,y) => changePoints([...points,{x,y,exclude}])}/>
        </div>}
      </>}
      {(rank || (embed && (!app || request?.query))) &&
        <label>{rank ? "Query" : "Description"}<Textarea value={query} readOnly={!!app} disabled={busy}
          placeholder={embed ? "Enter text alone or compare it with an image" : "What are you looking for?"}
          onChange={e => {setQuery(e.target.value); clear();}}/></label>}
      {rank && (app ? <ol className="grid max-h-40 list-decimal gap-2 overflow-y-auto pl-5">
        {passages.map((p,i) => <li className="whitespace-pre-wrap break-words" key={i}>{p}</li>)}
      </ol> : <label>Passages · Separate up to 20 with blank lines
        <Textarea value={text} disabled={busy} rows={6} onChange={e => {setText(e.target.value);clear();}}/></label>)}
      {(method === "local.table" || method === "local.layout") && (!app || request?.readText) &&
        <label className="flex items-center gap-2"><Checkbox checked={readText} disabled={busy} onCheckedChange={v => {setReadText(v===true);clear();}}/>Include recognized text with PP-OCRv6 Small</label>}
      {mayTranscribe && <>
        <label className="flex items-center gap-2"><Checkbox checked={transcribe} disabled={busy} onCheckedChange={v => {setTranscribe(v===true);clear();}}/>Include a transcript for each segment</label>
        {transcribe && <FrontSelect label="Transcription model" value={transcriber} disabled={busy}
          options={[...timing,...asrs.map(m => ({value:m.id,label:m.name}))]} onValueChange={v => {setAsr(v); clear();}}/>}
      </>}
      {!timed && timing.length>0 && !installed(config.id) && <LocalModelControl id={config.id} compact/>}
      {companion && !installed(companion) && <LocalModelControl id={companion} compact/>}
      {running ? <Button variant="outline" onClick={() => active.current?.abort()}>Stop processing</Button> :
        <Button onClick={run} disabled={!ready || busy}>{result ? "Run again" : "Run locally"}</Button>}
      {result && <>
        <LocalToolResults result={result} update={setResult} passages={passages} match={match} busy={busy} timed={timed}
          seek={time => {
            if (player.current) {
              player.current.currentTime = time;
              void player.current.play().catch(() => setError("Could not play this audio."));
            }
          }}/>
        {missingWords && !!result.segments?.length &&
          <p role="alert">Fill in the missing word before sharing the transcript.</p>}
        {app ? <Button disabled={busy || (timed && (!result.segments?.length || missingWords))} onClick={share}>Share result with {app.copy.name}</Button> : <>
          {result.dataUrl && <FrontSelect label="Use result in" placeholder="Choose the next step" value=""
            options={nextSteps.map(value => ({value,label:localTools[value].title}))}
            onValueChange={m => next(m as LocalToolMethod,result.dataUrl)} />}
          {draft && onUseText && <Button variant="outline" onClick={() => {if (onUseText(draft)) onClose();}}>Add to draft</Button>}
        </>}
      </>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </>}
  </>;
}

function PointControls({disabled, add}: {disabled: boolean; add: (x: number, y: number) => void}) {
  const [x, setX] = useState("50");
  const [y, setY] = useState("50");
  const valid = [x,y].every(v => v !== "" && +v >= 0 && +v <= 100);
  return <div className="flex w-full flex-wrap items-end gap-2">
    <label>From left (%)<Input type="number" min={0} max={100} step="any" value={x} disabled={disabled}
      className="w-24" onChange={e => setX(e.target.value)}/></label>
    <label>From top (%)<Input type="number" min={0} max={100} step="any" value={y} disabled={disabled}
      className="w-24" onChange={e => setY(e.target.value)}/></label>
    <Button variant="outline" disabled={disabled || !valid} onClick={() => add(+x/100,+y/100)}>Add point</Button>
  </div>;
}
