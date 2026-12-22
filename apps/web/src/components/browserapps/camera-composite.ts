// Draw only local pixels. Backdrops stay upright when a selfie is mirrored.
export function cameraBackdrop(pixels: Uint8ClampedArray) {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 640;
  const ctx = canvas.getContext("2d",{alpha:false});
  if (!ctx) throw new Error("Backdrop unavailable.");
  const data = ctx.createImageData(960,640);
  data.data.set(pixels);
  ctx.putImageData(data,0,0);
  return canvas;
}

export const travelScale = .735;
let framingBuffer: HTMLCanvasElement | undefined;

// Leave room for a landmark above the subjects. Cover the narrow gaps at
// the two lower corners by extending the outer edges of the camera frame.
function scenicFrame(output: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const {width:w,height:h} = output;
  const buffer = framingBuffer ??= document.createElement("canvas");
  if (buffer.width !== w || buffer.height !== h) {
    buffer.width = w;
    buffer.height = h;
  }
  const off = buffer.getContext("2d",{willReadFrequently:true});
  if (!off) return;
  off.clearRect(0,0,w,h);
  off.drawImage(output,0,0);
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0,0,w,h);
  const gutter = w*(1-travelScale)/2;
  const boundary = w*.115;
  const edge = Math.round(gutter+boundary*travelScale);
  const y = Math.round(h*(1-travelScale));
  ctx.drawImage(buffer,boundary,0,w-2*boundary,h,edge,y,w-2*edge,h-y);
  // A close-up can cut across a crown. Ease the first few rows into an
  // arc at each contact with the top border, leaving facial features fixed.
  const top = off.getImageData(0,0,w,1).data;
  const ratio = (w-2*boundary)/(w-2*edge);
  const band = Math.max(1,Math.round(.07*h));
  for (let x = edge; x < w-edge;) {
    const start = x;
    while (x < w-edge && top[4*Math.floor(boundary+(x-edge)*ratio)+3] > 140) x++;
    const length = x-start;
    if (length > .023*w && length < .39*w) {
      const lift = Math.min(.065*h,1.35*length*length/w);
      for (let i = 0; i < length; i++) {
        const d = lift * Math.sin(Math.PI*(i+.5)/length);
        ctx.drawImage(buffer,boundary+(start-edge+i)*ratio,0,ratio,band, start+i,y-d,1,band*travelScale+d);
      }
    }
    x++;
  }
  for (let n = 0; n < 14; n++) {
    const a = boundary*n/14, b = boundary*(n+1)/14;
    const left = Math.round(a*travelScale+gutter*(1-(1-n/14)**2));
    const right = Math.round(b*travelScale+gutter*(1-(1-(n+1)/14)**2));
    if (right <= left) continue;
    const drop = Math.min(.13*h,.65*gutter);
    const outer = drop*(1-n/14)**2, inner = drop*(1-(n+1)/14)**2;
    const slope = (outer-inner)/(right-left);
    ctx.setTransform(1,-slope,0,1,left,y+outer);
    ctx.drawImage(buffer,a,0,b-a,h,0,0,right-left,h-y);
    ctx.setTransform(1,slope,0,1,w-right,y+inner);
    ctx.drawImage(buffer,w-b,0,b-a,h,0,0,right-left,h-y);
  }
  ctx.resetTransform();
  off.clearRect(0,0,w,h);
}

export function compositePortrait(output: HTMLCanvasElement, mask: HTMLCanvasElement,
  scene: HTMLCanvasElement | HTMLImageElement, reflected = false, wide = false) {
  const ctx = output.getContext("2d");
  if (!ctx) return;
  const {width:w,height:h} = output;
  const sw = scene.width, sh = scene.height, scale = Math.max(w/sw,h/sh);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "medium";
  ctx.globalCompositeOperation = "destination-in";
  if (reflected) ctx.setTransform(-1,0,0,1,w,0);
  ctx.drawImage(mask,0,0,w,h);
  ctx.setTransform(1,0,0,1,0,0);
  if (wide) scenicFrame(output,ctx);
  ctx.globalCompositeOperation = "destination-over";
  // Preserve the skyline on wide video streams.
  ctx.drawImage(scene,(w-sw*scale)/2,(h-sh*scale)*.38,sw*scale,sh*scale);
  ctx.restore();
}
