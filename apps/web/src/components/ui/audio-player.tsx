import { useRef, useState, type RefObject } from "react";
import { Download, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { Button } from "./button";
import { Slider } from "./slider";
import { FrontSelect } from "./front-select";
import { TextLink } from "./text-link";

function timeLabel(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

export function AudioPlayer({ src, label, volume, playbackRate, audioRef, preview = false }: {
  audioRef?: RefObject<HTMLAudioElement | null>;
  preview?: boolean;
  src: string;
  label: string;
  volume: number;
  playbackRate: number;
}) {
  const ownAudio = useRef<HTMLAudioElement>(null);
  const audio = audioRef ?? ownAudio;
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [level, setLevel] = useState(Math.max(0, Math.min(1, volume)));
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(playbackRate);
  const [error, setError] = useState("");
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2 rounded-xl border border-border px-2 py-1.5 text-xs">
      <audio ref={audio} src={src} preload="metadata"
        onLoadedMetadata={({ currentTarget }) => {
          setDuration(Number.isFinite(currentTarget.duration) ? currentTarget.duration : 0);
          currentTarget.volume = level;
          currentTarget.playbackRate = rate;
        }}
        onTimeUpdate={({ currentTarget }) => setPosition(currentTarget.currentTime)}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onError={() => setError("Could not load audio.")} />
      <Button type="button" variant="ghost" size="icon-sm" aria-label={preview ? (playing ? "Pause audio" : "Play audio") : (playing ? "Pause reading" : "Play reading")} onClick={() => {
        if (!audio.current) return;
        if (playing) audio.current.pause();
        else { setError(""); void audio.current.play().catch(() => setError("Could not play audio.")); }
      }}>{playing ? <Pause /> : <Play />}</Button>
      <Slider aria-label="Playback position" aria-valuetext={timeLabel(position)} className="min-w-20 flex-1"
        disabled={!duration} min={0} max={duration || 1} step={0.1} value={position}
        onValueChange={seconds => { if (audio.current) audio.current.currentTime = seconds; setPosition(seconds); }} />
      <span className="tabular-nums">{timeLabel(position)} / {timeLabel(duration)}</span>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={muted ? "Unmute" : "Mute"}
        onClick={() => { if (audio.current) audio.current.muted = !muted; setMuted(!muted); }}>
        {muted ? <VolumeX /> : <Volume2 />}
      </Button>
      <Slider aria-label="Volume" className="w-16" min={0} max={1} step={0.05} value={muted ? 0 : level}
        onValueChange={next => { if (audio.current) { audio.current.muted = false; audio.current.volume = next; } setMuted(false); setLevel(next); }} />
      <FrontSelect ariaLabel="Playback speed" value={String(rate)} className="h-7 w-fit"
        options={[...new Set([0.5, 0.75, 1, 1.25, 1.5, 2, playbackRate])].sort((a, b) => a - b).map(n => ({ value: String(n), label: n + "×" }))}
        onValueChange={next => { if (audio.current) audio.current.playbackRate = Number(next); setRate(Number(next)); }} />
      {!preview && <Button asChild variant="ghost" size="icon-sm"><TextLink href={src} download="reading.wav" aria-label="Download audio"><Download /></TextLink></Button>}
      {error && <span role="alert" className="text-destructive">{error}</span>}
    </div>
  );
}
