import { createFaceDetector } from "./camera-face-detect";
import { createFaceTracker } from "./camera-face-tracker";
import { drawFaceArt } from "./camera-face-art";
import { createBeautyRenderer } from "./camera-beauty";
import { cameraBackdrop, compositePortrait, travelScale } from "./camera-composite";

export function createFaceSampler() {
  const detect = createFaceDetector(), canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", {willReadFrequently: true});
  return (source: CanvasImageSource, sx: number, sy: number, w: number, h: number, mirror = false) => {
    if (!context || !w || !h) return [];
    const step = 224 / Math.max(w,h);
    const cols = Math.max(32,Math.round(w*step/32)*32);
    const rows = Math.max(32,Math.round(h*step/32)*32);
    if (canvas.width !== cols || canvas.height !== rows) {
      canvas.width = cols;
      canvas.height = rows;
    }
    context.setTransform(mirror ? -1 : 1,0,0,1,mirror ? cols : 0,0);
    context.drawImage(source,sx,sy,w,h,0,0,cols,rows);
    const sample = context.getImageData(0,0,cols,rows);
    context.clearRect(0,0,cols,rows);
    return detect(sample.data,cols,rows).map(p => {
      const dx = Math.cos(p.angle)*w/cols, dy = Math.sin(p.angle)*h/rows;
      return {...p, x: p.x*w/cols, y: p.y*h/rows, span: p.span*Math.hypot(dx,dy), angle: Math.atan2(dy,dx)};
    });
  };
}

type PortraitOptions = {
  beauty?: number[][];
  backdrop?: Uint8ClampedArray;
  widePortrait?: boolean;
  segment?: (source: CanvasImageSource, x: number, y: number, width: number, height: number) => HTMLCanvasElement;
};

export function mountFaces(stage: HTMLElement, video: HTMLVideoElement, masks: number[],
  onCount: (n: number) => void, mirror = video.dataset.mirrored === "true", options: PortraitOptions = {}) {
  const overlay = document.createElement("canvas");
  overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;z-index:1";
  overlay.setAttribute("aria-hidden","true");
  overlay.className = "faceOverlay";
  const ctx = overlay.getContext("2d"), sample = createFaceSampler(), tracker = createFaceTracker();
  const backdrop = options.backdrop && cameraBackdrop(options.backdrop);
  const frame = document.createElement("canvas");
  const pixels = frame.getContext("2d", {willReadFrequently: true});
  const retouch = createBeautyRenderer();
  let levels = options.beauty, matte: HTMLCanvasElement | undefined;
  let lastFrame = -1, nextMatte = 0, dirty = true;
  const stickers = masks.some(Boolean);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let ticket = 0, next = 0, lastTime = -1, count = -1, stopped = false;
  let lastDraw = 0, previous: ReturnType<typeof tracker.visible> = [];
  stage.append(overlay);
  function draw(now: number) {
    if (stopped || !ctx) return;
    const w = video.videoWidth, h = video.videoHeight;
    if (w && h && video.readyState >= 2 && !document.hidden) {
      const beauty = levels?.some(row => row.some(Boolean));
      const process = Boolean(beauty || backdrop);
      const track = stickers || beauty;
      const faceDue = track && now >= next && lastTime !== video.currentTime;
      const segment = backdrop && options.segment && now >= nextMatte && lastFrame !== video.currentTime &&
        (!matte || !faceDue || nextMatte <= next);
      if (faceDue && (!segment || !matte || now-next > 80)) {
        const begin = performance.now();
        try {
          tracker.update(sample(video,0,0,w,h,mirror),now);
        } catch {
          // The stream can end between checking the dimensions and drawing.
          tracker.update([],now);
        }
        lastTime = video.currentTime;
        next = now + Math.min(160,Math.max(65, (performance.now()-begin)*3.5));
      }
      const size = Math.min(1,(process ? 864 : 1280)/Math.max(w,h));
      if (overlay.width !== Math.round(w*size) || overlay.height !== Math.round(h*size)) {
        overlay.width = Math.round(w*size);
        overlay.height = Math.round(h*size);
        frame.width = overlay.width;
        frame.height = overlay.height;
        dirty = true;
      }
      const faces = tracker.visible(now,reduce?.matches);
      // The display refreshes faster than inference. Smooth between samples
      // without carrying a pose across a new arrival or a camera resize.
      const blend = 1 - Math.exp(-(now-lastDraw)/21);
      if (!reduce?.matches) for (const pose of faces) {
        const before = previous.find(f => f.slot === pose.slot);
        if (!before || Math.hypot(before.x-pose.x,before.y-pose.y) > pose.span) continue;
        for (const key of ["x","y","angle","span","motion","yaw","smile"] as const)
          pose[key] = before[key] + blend*(pose[key]-before[key]);
      }
      previous = faces;
      lastDraw = now;
      const present = track ? faces.filter(f => f.fresh).length : -2;
      if (present !== count) onCount(count = present);
      if (process && pixels && (dirty || lastFrame !== video.currentTime)) {
        const begin = performance.now();
        try {
          if (segment) {
            matte = options.segment?.(video,0,0,w,h);
            nextMatte = now + Math.min(200, Math.max(80,(performance.now()-begin)*4));
          }
          pixels.save();
          if (mirror) pixels.setTransform(-1,0,0,1,frame.width,0);
          pixels.drawImage(video,0,0,frame.width,frame.height);
          pixels.restore();
          if (beauty && levels) retouch(frame,faces.map(f => ({
            ...f,x:f.x*size,y:f.y*size,span:f.span*size,
          })),levels);
          if (backdrop && matte) compositePortrait(frame,matte,backdrop,mirror,options.widePortrait);
          lastFrame = video.currentTime;
          dirty = false;
        } catch {
          frame.width = overlay.width;
          dirty = true;
          if (count !== -1) onCount(count = -1);
        }
      }
      ctx.clearRect(0,0,overlay.width,overlay.height);
      if (process && !dirty) ctx.drawImage(frame,0,0);
      ctx.save();
      ctx.scale(size,size);
      if (backdrop && matte && options.widePortrait) {
        ctx.translate(w*(1-travelScale)/2,h*(1-travelScale));
        ctx.scale(travelScale,travelScale);
      }
      const gap = faces.length === 2 ? Math.abs(faces[0].x-faces[1].x)/(faces[0].span+faces[1].span) : undefined;
      for (const pose of faces) {
        ctx.globalAlpha = pose.opacity;
        const decorated = {...pose, gap};
        drawFaceArt(ctx,decorated,masks[pose.slot],now/1000,pose.slot,reduce?.matches);
      }
      ctx.restore();
    } else ctx.clearRect(0,0,overlay.width,overlay.height);
    ticket = requestAnimationFrame(draw);
  }
  ticket = requestAnimationFrame(draw);
  return {
    setBeauty(value?: number[][]) {
      levels = value;
      dirty = true;
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(ticket);
      previous = [];
      overlay.width = 0;
      frame.width = 0;
      matte = undefined;
      overlay.remove();
    },
    snapshot() {
      if (stopped || !video.videoWidth || !video.videoHeight) return [];
      const now = performance.now();
      return tracker.visible(now).filter(f => f.fresh).map(f => ({
        ...f, mask: masks[f.slot], time: now/1000,
        x: f.x/video.videoWidth, y: f.y/video.videoHeight, span: f.span/video.videoWidth,
      }));
    },
  };
}
