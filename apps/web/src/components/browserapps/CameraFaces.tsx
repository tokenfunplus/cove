import { useEffect, useRef, useState } from "react";
import type { CameraCaptureRequest } from "@/lib/browser-app-host-tools";
import type { mountFaces } from "./camera-face-live";

type Props = Pick<CameraCaptureRequest, "faceMasks" | "mirror" | "beauty" | "backdrop" | "widePortrait">;
export function CameraFaces({faceMasks, mirror, beauty, backdrop, widePortrait}: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const session = useRef<ReturnType<typeof mountFaces> | undefined>(undefined);
  const levels = useRef(beauty);
  const [count,setCount] = useState(-2);
  useEffect(() => {
    levels.current = beauty;
    session.current?.setBeauty(beauty);
  }, [beauty]);
  useEffect(() => {
    const target = stage.current, video = target?.parentElement?.querySelector("video");
    if (!target || !video) return;
    let disposed = false;
    void Promise.all([
      import("./camera-face-live"),
      backdrop ? import("./camera-portrait-segment") : undefined,
    ]).then(([renderer, model]) => {
      if (!disposed) session.current = renderer.mountFaces(target,video,faceMasks ?? [0,0],setCount,mirror,{
        beauty: levels.current, backdrop, widePortrait, segment: model?.createPortraitSegmenter(),
      });
    }).catch(() => { if (!disposed) setCount(-1); });
    return () => { disposed = true; session.current?.stop(); session.current = undefined; };
  }, [faceMasks, mirror, backdrop, widePortrait]);
  return <div ref={stage} className="pointer-events-none absolute inset-0 isolate">
    {count !== -2 && <span className="absolute top-3 right-3 z-10 rounded-full bg-black/55 px-3 py-1 text-xs font-medium text-white">
      {count < 0 ? "Effects unavailable" : count === 2 ? "2 faces" : count === 1 ? "1 face" : "Face the camera"}
    </span>}
  </div>;
}
