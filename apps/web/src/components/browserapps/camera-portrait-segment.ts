import { createPortraitNetwork } from "./camera-portrait-network";

const maskWidth = 256, maskHeight = 192;

// Suppress low-confidence color spill connected to the background. The
// two scans stop at sharp color boundaries or fully confident foreground.
function reduceSpill(alpha: Float32Array, rgb: Uint8ClampedArray, scores: Float32Array) {
  function cost(p: number, q: number) {
    const index = p*4, neighbor = q*4;
    const r = rgb[index]-rgb[neighbor], g = rgb[index+1]-rgb[neighbor+1], b = rgb[index+2]-rgb[neighbor+2];
    const light = (r+2*g+b)*.25;
    const chroma = Math.abs(r-g)+Math.abs(b-g);
    return scores[q] + .009 + .0011*light*light + .0026*chroma*chroma;
  }
  const w = maskWidth;
  for (let i = 0; i < scores.length; i++) {
    if (alpha[i] < .045) scores[i] = 0;
    else if (alpha[i] > .98) scores[i] = 1;
    else scores[i] = Math.min(i%w ? cost(i,i-1) : 1, i >= w ? cost(i,i-w) : 1, 1);
  }
  for (let i = scores.length-1; i >= 0; i--) {
    if (alpha[i] > .98 || alpha[i] < .045) continue;
    scores[i] = Math.min(scores[i], (i+1)%w ? cost(i,i+1) : 1, i+w < scores.length ? cost(i,i+w) : 1);
    alpha[i] *= Math.min(1, scores[i]*scores[i]*1.5);
  }
}


// Weight the coarse mask by both spatial distance and the colors in the
// original frame. This keeps strong hair and shoulder edges in the matte.
function refinePortrait(alpha: Float32Array, sample: Uint8ClampedArray, guide: Uint8ClampedArray, mask: Uint8ClampedArray) {
  const w = maskWidth, h = maskHeight;
  for (let y = 0, index = 0; y < h*2; y++) {
    const row = y >> 1, cy = .5*y-.25;
    for (let x = 0; x < w*2; x++, index += 4) {
      const col = x >> 1, cx = .5*x-.25, p = row*w+col;
      const center = alpha[p];
      if (col > 1 && col < w-2 && row > 1 && row < h-2 && (center < .01 || center > .99)
        && Math.abs(alpha[p-2]-center) < .04 && Math.abs(alpha[p+2]-center) < .04
        && Math.abs(alpha[p-2*w]-center) < .04 && Math.abs(alpha[p+2*w]-center) < .04) {
        mask[index+3] = center > .5 ? 255 : 0;
        continue;
      }
      let total = 0, weighted = 0;
      for (let j = Math.max(0,row-2); j <= Math.min(h-1,row+2); j++) {
        const sy = (j-cy)*(j-cy);
        for (let i = Math.max(0,col-2); i <= Math.min(w-1,col+2); i++) {
          const q = j*w+i, t = q*4;
          const dr = guide[index]-sample[t], dg = guide[index+1]-sample[t+1], db = guide[index+2]-sample[t+2];
          const similarity = 1/(1+(dr*dr+dg*dg+db*db)/1800);
          const spatial = 1/(1+sy+(i-cx)*(i-cx));
          const weight = similarity*similarity*spatial*spatial;
          total += weight;
          weighted += weight*alpha[q];
        }
      }
      const value = Math.min(1,Math.max(0,(weighted/total-.23)/.54));
      mask[index+3] = 255*value*value*(3-2*value);
    }
  }
}

function portraitCanvas(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d",{willReadFrequently: true});
  if (!context) throw new Error("Camera background effects unavailable.");
  return context;
}

// The mask belongs to this session. Copy it before the next sample if an
// editor needs an independent matte for a captured still.
export function createPortraitSegmenter() {
  const infer = createPortraitNetwork();
  const w = maskWidth, h = maskHeight;
  const sample = portraitCanvas(w,h), guide = portraitCanvas(w*2,h*2), output = portraitCanvas(w*2,h*2);
  const mask = output.createImageData(w*2,h*2);
  mask.data.fill(255);
  const scores = new Float32Array(w*h);
  return (source: CanvasImageSource, sx: number, sy: number, width: number, height: number) => {
    if (!(width > 0 && height > 0)) throw new Error("Camera frame unavailable.");
    guide.clearRect(0,0,w*2,h*2);
    guide.drawImage(source,sx,sy,width,height,0,0,w*2,h*2);
    const detail = guide.getImageData(0,0,w*2,h*2).data;
    sample.clearRect(0,0,w,h);
    sample.drawImage(guide.canvas,0,0,w,h);
    const rgb = sample.getImageData(0,0,w,h).data;
    sample.clearRect(0,0,w,h);
    guide.clearRect(0,0,w*2,h*2);
    const alpha = infer(rgb);
    reduceSpill(alpha,rgb,scores);
    refinePortrait(alpha,rgb,detail,mask.data);
    output.putImageData(mask,0,0);
    return output.canvas;
  };
}
