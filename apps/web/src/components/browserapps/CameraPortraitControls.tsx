import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import type { CameraBeauty } from "@/lib/browser-app-host-tools";

export function CameraPortraitControls({levels, onChange}: {
  levels: CameraBeauty; onChange: (next: CameraBeauty) => void;
}) {
  const [side, setSide] = useState(0);
  const displayed = levels[side === 2 ? 1 : 0];
  function adjust(i: number, value: number) {
    const next: CameraBeauty = [[...levels[0]], [...levels[1]]];
    if (side !== 2) next[0][i] = value;
    if (side !== 1) next[1][i] = value;
    onChange(next);
  }
  return <div className="mt-3 space-y-3">
    <div className="flex gap-1 rounded-lg bg-muted p-1">
      {["Together", "Left", "Right"].map((name, i) =>
        <Button key={name} type="button" size="xs" variant="ghost" aria-pressed={side === i} onClick={() => setSide(i)}
          className="grow rounded-md py-1 text-xs font-medium aria-pressed:bg-background aria-pressed:shadow-sm">
          {name}
        </Button>)}
    </div>
    <div className="grid grid-cols-2 gap-x-6 gap-y-2">
      {["Smoothing", "Brightening", "Face slimming", "Eye size"].map((label,i) =>
        <div className="grid gap-1 text-xs" key={label}>
          <span className="flex justify-between gap-1">{label}
            <span className="text-muted-foreground tabular-nums">{side === 0 && levels[0][i] !== levels[1][i]
              ? levels[0][i] + " / " + levels[1][i] : displayed[i]}</span>
          </span>
          <Slider aria-label={label} min={0} max={100} step={1} value={displayed[i]}
            onValueChange={value => adjust(i, value)} />
        </div>)}
    </div>
    <p className="text-xs text-muted-foreground">Start shares your adjustments with the app along with the original photos.</p>
  </div>;
}
