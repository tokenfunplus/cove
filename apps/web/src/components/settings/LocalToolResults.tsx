import { useEffect, useState, type RefObject } from "react";
import type { LocalToolResult } from "@cove/api-contract";
import { AudioPlayer } from "@/components/ui/audio-player";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TextLink } from "@/components/ui/text-link";
import { tableCSV } from "@/lib/local-tools";

export function AudioPreview({ source, player }: { source: string; player?: RefObject<HTMLAudioElement | null> }) {
  const [url, setURL] = useState("");
  useEffect(() => {
    const [header, bytes] = source.split(",", 2);
    const blob = new Blob([Uint8Array.from(atob(bytes!), c => c.charCodeAt(0))], { type: header!.slice(5).split(";")[0] });
    const objectURL = URL.createObjectURL(blob);
    setURL(objectURL);
    return () => URL.revokeObjectURL(objectURL);
  }, [source]);
  return url ? <AudioPlayer key={url} audioRef={player} src={url} label={player ? "Input audio" : "Cleaned audio"} volume={1} playbackRate={1} preview /> : null;
}

function Download({ name, url, children }: { name: string; url: string; children: string }) {
  return <TextLink className="w-fit text-sm font-medium text-primary underline" download={name} href={url}>{children}</TextLink>;
}

export function LocalToolResults({ result, update, seek, passages, match, busy, timed }: {
  result: LocalToolResult;
  update: (result: LocalToolResult) => void;
  seek: (seconds: number) => void;
  passages: string[];
  match?: number;
  busy: boolean;
  timed?: boolean;
}) {
  const { cells, regions, vector, segments, dataUrl, ranking, angle } = result;
  const audio = dataUrl?.startsWith("data:audio/");
  return <section aria-label="Local result" className="grid min-w-0 gap-3 border-t border-border pt-3">
    {angle !== undefined && <p>{angle === 0 ? "No rotation needed" : `Rotated ${angle} degrees counterclockwise`}</p>}
    {dataUrl && <>
      {audio ? <AudioPreview source={dataUrl}/> :
        <img alt="Processed result" className="mx-auto max-h-72 max-w-full rounded-lg bg-muted object-contain" src={dataUrl} />}
      <Download url={dataUrl} name={audio ? "processed.wav" : "processed.png"}>{audio ? "Save WAV" : "Save PNG"}</Download>
    </>}
    {vector && <>
      {match !== undefined && <p className="font-medium">Image and text similarity · {match.toFixed(4)}</p>}
      <p>Normalized vector · {vector.length} values</p>
      <Textarea readOnly aria-label="Embedding values" value={JSON.stringify(vector)} />
    </>}
    {cells && <>
      <p>{cells.length} cells · Check values before export.</p>
      <div className="grid max-h-72 min-w-0 gap-1 overflow-auto p-1">
        {cells.map((cell, index) => {
          const {row, column, rowSpan, columnSpan} = cell;
          return <Input key={index} className="h-full min-h-9 min-w-32" disabled={busy}
            style={{gridColumn: `${column + 1} / span ${columnSpan}`, gridRow: `${row + 1} / span ${rowSpan}`}}
            aria-label={`Row ${row + 1}, column ${column + 1}`} value={cell.text}
            onChange={event => update({...result, cells: cells.map((c,i) => i === index ? {...c, text:event.target.value} : c)})} />;
        })}
      </div>
      {cells.length > 0 && <Download name="table.csv" url={"data:text/csv;charset=utf-8," + encodeURIComponent(tableCSV(cells))}>Save CSV</Download>}
    </>}
    {regions && <div className="grid max-h-80 gap-2 overflow-y-auto">
      <p>{regions.length} page regions</p>
      {regions.map((region,index) => <div key={index}>
        <p>{region.label} · {Math.round(region.score * 100)}% · {region.box.map(v => v.toFixed(2)).join(", ")}</p>
        {region.text !== undefined && <Textarea aria-label={`Region ${index + 1}`} disabled={busy} value={region.text}
          onChange={event => update({...result, regions: regions.map((r,i) => i === index ? {...r,text:event.target.value} : r)})} />}
      </div>)}
    </div>}
    {segments && timed && <TimedWords words={segments} busy={busy} seek={seek} change={words=>update({...result,segments:words})}/>}
    {segments && !timed && <div className="grid max-h-80 gap-2 overflow-y-auto">
      <p>{segments.length} speech segments</p>
      {segments.map((segment,index) => <div key={index} className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => seek(segment.start)}>{segment.start.toFixed(2)} – {segment.end.toFixed(2)} s</Button>
        {segment.text !== undefined && <Textarea aria-label={`Segment ${index + 1}`} disabled={busy} value={segment.text}
          onChange={event => update({...result, segments: segments.map((s,i) => i === index ? {...s,text:event.target.value} : s)})} />}
      </div>)}
    </div>}
    {ranking && <ol className="grid max-h-80 list-decimal gap-2 overflow-y-auto pl-5">
      {ranking.map(({index,score}) => <li key={index} className="whitespace-pre-wrap break-words">
        <span className="text-muted-foreground">Passage {index+1} · {score.toFixed(4)} </span>{passages[index]}
      </li>)}
    </ol>}
    {!dataUrl && <Download name="result.json" url={"data:application/json," + encodeURIComponent(JSON.stringify(result))}>Save JSON</Download>}
  </section>;
}

type Words = NonNullable<LocalToolResult["segments"]>;

function TimedWords({words, busy, seek, change}: {
  words: Words;
  busy: boolean;
  seek: (seconds: number) => void;
  change: (words: Words) => void;
}) {
  const [index, setIndex] = useState(0);
  // Keep the exact separators so reviewers can restore them even after retyping a word.
  const [separators, setSeparators] = useState(() => words.map(({text = ""}) => ({
    before: text.slice(0, text.length - text.trimStart().length),
    after: text.slice(text.trimEnd().length),
    keepBefore: true,
    keepAfter: true,
  })));
  const size = 72;
  const selected = Math.min(index,words.length-1);
  const word = words[selected];
  if (!word) return <p role="status">No words detected. Check the recording and language.</p>;
  const spacing = separators[selected]!;
  const text = word.text ?? "";
  const value = text.slice(spacing.keepBefore ? spacing.before.length : 0,
    spacing.keepAfter ? text.length - spacing.after.length : text.length);
  function edit(content: string, next = spacing) {
    const text = (next.keepBefore ? next.before : "") + content + (next.keepAfter ? next.after : "");
    change(words.map((word,i) => i === selected ? {...word,text} : word));
    if (next !== spacing) setSeparators(separators.map((item,i) => i === selected ? next : item));
  }
  const first = Math.floor(selected / size)*size;
  const end = Math.min(first+size,words.length);
  return <div className="grid min-w-0 gap-2">
    <p>Select a word to listen from there or correct its text. Times are approximate.</p>
    {words.length>size && <div className="flex items-center justify-between gap-2">
      <Button variant="ghost" size="sm" disabled={busy||!first} onClick={()=>setIndex(first-size)}>Previous</Button>
      <span role="status">{first+1}–{end} of {words.length}</span>
      <Button variant="ghost" size="sm" disabled={busy||end===words.length} onClick={()=>setIndex(end)}>Next</Button>
    </div>}
    <div className="flex max-h-48 flex-wrap gap-y-1 overflow-y-auto p-1">
      {words.slice(first,end).map(({start,text},offset)=>{
        const i=first+offset;
        return <Button key={i} variant="ghost" size="none" aria-pressed={i===selected} disabled={busy}
          className="min-h-8 min-w-6 max-w-full px-1 font-normal break-all whitespace-normal aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          onClick={()=>{setIndex(i);seek(start)}}>{text?.trim()||"…"}</Button>;
      })}
    </div>
    <label className="flex items-center gap-3">
      <span className="shrink-0 tabular-nums">{word.start.toFixed(2)} – {word.end.toFixed(2)} s</span>
      <Input aria-label="Selected word" value={value} disabled={busy} onChange={event=>edit(event.target.value)}/>
    </label>
    {(spacing.before || spacing.after) && <div className="flex flex-wrap gap-x-4 gap-y-2">
      {spacing.before && <label className="flex items-center gap-2">
        <Checkbox disabled={busy} checked={spacing.keepBefore}
          onCheckedChange={checked=>edit(value,{...spacing,keepBefore:checked===true})}/>Keep spacing before
      </label>}
      {spacing.after && <label className="flex items-center gap-2">
        <Checkbox disabled={busy} checked={spacing.keepAfter}
          onCheckedChange={checked=>edit(value,{...spacing,keepAfter:checked===true})}/>Keep spacing after
      </label>}
    </div>}
  </div>;
}
