import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { renderCameraLook, type CameraLook } from "@/lib/camera-look";

// Work on a small preview. The full frame for sharing never uses this canvas.
export function LiveLook({video, look, mirror}: {
  video: RefObject<HTMLVideoElement | null>; look: CameraLook; mirror: boolean;
}) {
  const preview = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const source = video.current, canvas = preview.current;
    if (!source || !canvas) return;
    let timer: number;
    function tick() {
      if (!source?.srcObject || !canvas) return;
      try {
        renderCameraLook(source,canvas,look);
      } catch {
        // Keep the live, unfiltered video visible when canvas is unavailable.
        canvas.hidden = true;
        return;
      }
      timer = window.setTimeout(tick,45);
    }
    tick();
    return () => window.clearTimeout(timer);
  },[video,look]);
  return <canvas ref={preview} aria-label="Live preview with the requested look"
    className={"pointer-events-none absolute inset-0 size-full object-contain " + (mirror ? "-scale-x-100" : "")} />;
}

const dials = [
  ["exposure","EV",-4,4,.3], ["warmth","WB",-120,120,5], ["zoom","Zoom",1,5,.25],
] as const;

export function CameraLookControls({look, onChange, onOriginal, video}: {
  look: CameraLook;
  onChange: (look: CameraLook) => void;
  onOriginal: (held: boolean) => void;
  video: RefObject<HTMLVideoElement | null>;
}) {
  const [light,setLight] = useState(false);
  const [pending,setPending] = useState(false);
  const [failed,setFailed] = useState(false);
  const track = (video.current?.srcObject as MediaStream | undefined)?.getTracks()[0];
  const supported = (track?.getCapabilities?.() as {torch?: boolean} | undefined)?.torch === true;
  async function toggle() {
    if (!track || pending) return;
    setPending(true);
    try {
      await track.applyConstraints({advanced:[{torch:!light} as MediaTrackConstraintSet]});
      setLight((track.getSettings() as {torch?: boolean}).torch ?? !light);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }
  return <div className="mt-3 grid gap-2 rounded-lg border border-[#ccc5b9] bg-[#faf6ed] p-3 text-[#292521]">
    <div className="grid grid-cols-3 gap-2">
      {dials.map(([key,title,min,max,step]) => <div key={key} className="grid grid-cols-2 gap-1">
        <span className="col-span-2 text-center font-mono text-xs font-semibold">
          {title} {+look[key].toFixed(2)}{key === "zoom" && "×"}
        </span>
        {[-step,step].map(delta => <Button key={delta} variant="ghost" className="h-9 border border-[#ccc5b9] text-lg"
          aria-label={(delta < 0 ? "Decrease " : "Increase ") + key} onClick={() => {
            const next = Math.max(min, Math.min(max,Math.round((look[key]+delta)*100)/100));
            onChange({...look,[key]:next});
          }}>{delta < 0 ? "−" : "+"}</Button>)}
      </div>)}
    </div>
    <div className="flex justify-center gap-2">
      <Button variant="ghost" className="touch-none select-none text-[#be3a23]"
        onPointerDown={e => {e.currentTarget.setPointerCapture(e.pointerId);onOriginal(true);}}
        onPointerUp={() => onOriginal(false)} onPointerCancel={() => onOriginal(false)}
        onLostPointerCapture={() => onOriginal(false)} onBlur={() => onOriginal(false)}
        onKeyDown={e => {if (e.key === " " || e.key === "Enter") onOriginal(true);}}
        onKeyUp={() => onOriginal(false)}>Hold original</Button>
      {supported && <Button variant="ghost" disabled={pending || failed} aria-pressed={light}
        onClick={() => void toggle()}>{failed ? "Light unavailable" : light ? "Light on" : "Light off"}</Button>}
    </div>
  </div>;
}
