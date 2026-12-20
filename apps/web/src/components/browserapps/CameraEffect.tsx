import { useEffect, useRef } from "react";
import type { CameraCaptureRequest } from "@/lib/browser-app-host-tools";
import { animateCameraEffect } from "./camera-effect-art";

export function CameraEffect({effect, shot}: Pick<CameraCaptureRequest, "effect"> & {shot: number}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = canvas.current;
    if (!target || !effect || effect === "none") return;
    const video = target.parentElement?.querySelector("video");
    return animateCameraEffect(target, effect, shot, video);
  }, [effect, shot]);
  if (!effect || effect === "none") return null;
  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full object-contain" />;
}
