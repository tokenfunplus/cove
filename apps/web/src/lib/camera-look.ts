// Keep these units and the numeric preview in sync with the trusted phone page.
// No script, stylesheet or shader is accepted from a Mini App.
const ranges = {
  saturation:[0,300,100], contrast:[-100,150,0], warmth:[-120,120,0],
  exposure:[-4,4,0], zoom:[1,5,1], grain:[0,160,0], vignette:[0,120,0], fade:[0,100,0],
} as const;
export type CameraLook = Record<keyof typeof ranges, number>;

export function cameraLook(value: unknown): CameraLook {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).some(key => !Object.hasOwn(ranges,key)))
    throw new Error("Choose supported camera look controls.");
  const input = value as Record<string,unknown>;
  const look = {} as CameraLook;
  for (const key of Object.keys(ranges) as (keyof CameraLook)[]) {
    const [min,max,neutral] = ranges[key];
    const level = Object.hasOwn(input,key) ? input[key] : neutral;
    if (typeof level !== "number" || !Number.isFinite(level) || level < min || level > max)
      throw new Error("Choose a supported camera look strength.");
    look[key] = level;
  }
  return look;
}

export function renderCameraLook(video: HTMLVideoElement,canvas: HTMLCanvasElement,look: CameraLook) {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h || video.readyState < 2) return;
  const { saturation, contrast, warmth, exposure, fade, zoom, grain, vignette } = look;
  const scale = Math.min(1, 680 / Math.max(w,h));
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d", {willReadFrequently:true,alpha:false});
  if (!ctx) return;
  ctx.drawImage(video,(w-w/zoom)/2,(h-h/zoom)/2,w/zoom,h/zoom,0,0,width,height);
  const pixels = ctx.getImageData(0,0,width,height), data = pixels.data;
  const table = Float32Array.from({length:256},(_,i) => {
    const linear = (i <= 10 ? i / 3294.6 : ((i / 255 + .055) / 1.055) ** 2.4) * 2 ** exposure;
    return 255 * (linear < .0031308 ? 12.92 * linear : 1.055 * linear ** (1/2.4) - .055);
  });
  let rng = 1937;
  for (let y = 0; y < height; y++) {
    const v = 2*y / height - 1;
    for (let x = 0; x < width; x++) {
      const p = 4 * (y*width + x), u = 2*x / width - 1;
      const r = table[data[p]], g = table[data[p+1]], b = table[data[p+2]];
      const light = .27*r + .62*g + .11*b;
      const gain = (1-vignette*(u*u + v*v)**2/345) * (1+contrast/100);
      const color = gain*saturation/100;
      rng = (1664525*rng + 1013904223) >>> 0;
      const tone = light*gain - 1.22*contrast + fade*Math.max(0,1-light/255) + (rng/4294967296-.5)*grain*1.68;
      data[p] = tone + color*(r-light) + warmth*.75;
      data[p+1] = tone + color*(g-light);
      data[p+2] = tone + color*(b-light) - warmth*.86;
    }
  }
  ctx.putImageData(pixels,0,0);
}
