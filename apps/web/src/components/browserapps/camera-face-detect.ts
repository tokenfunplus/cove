import { faceWeights } from "./camera-face-model";

// Fixed YuNet 2023mar graph. Operations use planar floats at three scales.
// Only the weights are shared. A detector owns and reuses its frame buffers.
export type FacePose = { x: number; y: number; span: number; angle: number; yaw: number; smile: number };
type Plane = { w: number; h: number; channels: number; data: Float32Array };
type Candidate = { x: number; y: number; w: number; h: number; score: number; pose: FacePose; tilt: number };
let decoded: Float32Array | undefined;
function weights() {
  if (!decoded) {
    const bytes = Uint8Array.from(atob(faceWeights), char => char.charCodeAt(0));
    decoded = new Float32Array(bytes.buffer);
  }
  return decoded;
}

function plane(w: number, h: number, channels: number): Plane {
  return {w, h, channels, data: new Float32Array(w * h * channels)};
}

// The initial strided convolution and all the depthwise convolutions use
// a 3x3 kernel with one pixel of zero padding.
function spatial(input: Plane, output: Plane, kernel: Float32Array, bias: Float32Array, stride: number, relu: boolean) {
  const {w, h, data: src} = input, {w: cols, h: rows, data: dst} = output;
  const n = cols * rows, groups = stride === 2 ? 3 : 1;
  for (let o = 0; o < output.channels; o++) {
    dst.fill(bias[o], o*n, (o+1)*n);
    for (let i = 0; i < groups; i++) {
      const k = (o * groups + i) * 9;
      const a = kernel[k], b = kernel[k+1], c = kernel[k+2];
      const d = kernel[k+3], e = kernel[k+4], f = kernel[k+5];
      const g = kernel[k+6], j = kernel[k+7], l = kernel[k+8];
      const base = (stride === 2 ? i : o) * w * h;
      let p = o * n;
      for (let y = 0; y < h; y += stride) {
        for (let x = 0, t = base + y*w; x < w; x += stride, t += stride) {
          const right = x+1 < w;
          let sum = src[t]*e + (x ? src[t-1]*d : 0) + (right ? src[t+1]*f : 0);
          if (y) sum += src[t-w]*b + (x ? src[t-w-1]*a : 0) + (right ? src[t-w+1]*c : 0);
          if (y+1 < h) sum += src[t+w]*j + (x ? src[t+w-1]*g : 0) + (right ? src[t+w+1]*l : 0);
          dst[p++] += sum;
        }
      }
    }
    if (relu) for (let p = o*n; p < (o+1)*n; p++) dst[p] = Math.max(0, dst[p]);
  }
}

function pointwise(input: Plane, output: Plane, kernel: Float32Array, bias: Float32Array) {
  const {data: src, channels, w, h} = input, {data: dst} = output, n = w * h;
  for (let o = 0; o < output.channels; o++) {
    const off = o*n;
    dst.fill(bias[o], off, off+n);
    // Input channel counts here are always multiples of four.
    for (let i = 0; i < channels; i += 4) {
      const k = o*channels + i, a = kernel[k], b = kernel[k+1], c = kernel[k+2], d = kernel[k+3];
      for (let p = off, t = i*n; p < off+n; p++, t++)
        dst[p] += a*src[t] + b*src[t+n] + c*src[t+2*n] + d*src[t+3*n];
    }
  }
}

function pool(input: Plane, output: Plane) {
  const {w, data} = input;
  let p = 0;
  for (let row = 0; row < data.length; row += 2*w)
    for (let t = row; t < row+w; t += 2)
      output.data[p++] = Math.max(data[t], data[t+1], data[t+w], data[t+w+1]);
}

function merge(fine: Plane, coarse: Plane) {
  let p = 0;
  for (let y = 0; y < fine.h * fine.channels; y++) {
    const row = (y >> 1) * coarse.w;
    for (let x = 0; x < fine.w; x++) fine.data[p++] += coarse.data[row + (x >> 1)];
  }
}

function network(w: number, h: number) {
  const steps: (() => void)[] = [], params = weights();
  let cursor = 0;
  function read(count: number) {
    cursor += count;
    return params.subarray(cursor - count, cursor);
  }
  function layer(src: Plane, out: number, relu = true) {
    const hidden = plane(src.w, src.h, out), dst = plane(src.w, src.h, out);
    const mix = read(src.channels*out), offset = read(out), kernel = read(9*out), bias = read(out);
    steps.push(() => pointwise(src, hidden, mix, offset), () => spatial(hidden, dst, kernel, bias, 1, relu));
    return dst;
  }
  function down(src: Plane) {
    const dst = plane(src.w/2, src.h/2, src.channels);
    steps.push(() => pool(src, dst));
    return dst;
  }
  const pixels = plane(w, h, 3), start = plane(w/2, h/2, 16);
  const kernel = read(16*3*9), bias = read(16);
  steps.push(() => spatial(pixels, start, kernel, bias, 2, true));
  const a = layer(down(layer(start, 16)), 16);
  const b = layer(layer(layer(a, 32), 32), 64);
  const stage = (p: Plane) => layer(layer(down(p), 64), 64);
  const fine = stage(b), medium = stage(fine), top = layer(stage(medium), 64);
  steps.push(() => merge(medium, top));
  const mid = layer(medium, 64);
  steps.push(() => merge(fine, mid));
  const levels = [layer(fine, 64), mid, top];
  const head = (n: number) => levels.map(src => layer(src, n, false));
  const cls = head(1), boxes = head(4), obj = head(1), points = head(10);
  if (cursor !== params.length) throw new Error("Invalid camera model.");
  return (rgba: Uint8ClampedArray) => {
    const n = w*h;
    for (let i = 0; i < n; i++) {
      pixels.data[i] = rgba[4*i+2];
      pixels.data[i+n] = rgba[4*i+1];
      pixels.data[i+2*n] = rgba[4*i];
    }
    for (const step of steps) step();
    const candidates: Candidate[] = [];
    for (let i = 0; i < 3; i++) decode(candidates, 8 << i, cls[i], obj[i], boxes[i], points[i]);
    return select(candidates).map(face => alignEyes(face, rgba, w, h));
  };
}

function decode(found: Candidate[], stride: number, cls: Plane, obj: Plane, boxes: Plane, points: Plane) {
  const n = cls.w * cls.h;
  for (let i = 0; i < n; i++) {
    if (obj.data[i] < -1) continue;
    const score = 1 / Math.sqrt((1 + Math.exp(-cls.data[i])) * (1 + Math.exp(-obj.data[i])));
    if (score < .62) continue;
    const col = i % cls.w, row = Math.floor(i / cls.w);
    const px = (k: number) => (points.data[i+k*n]+col)*stride;
    const py = (k: number) => (points.data[i+k*n]+row)*stride;
    const x = (px(0)+px(2))/2, y = (py(1)+py(3))/2;
    const dx = px(2)-px(0), dy = py(3)-py(1);
    const span = Math.hypot(dx,dy);
    if (span < 5 || dx < .45*span) continue;
    const yaw = ((px(4)-x)*dx + (py(5)-y)*dy) / (span*span);
    const mouth = Math.hypot(px(8)-px(6), py(9)-py(7)) / span;
    const w = Math.exp(boxes.data[i+2*n])*stride, h = Math.exp(boxes.data[i+3*n])*stride;
    found.push({
      x: (col+boxes.data[i])*stride-w/2, y: (row+boxes.data[i+n])*stride-h/2, w, h, score,
      tilt: Math.atan2(2*x-px(6)-px(8), py(7)+py(9)-2*y),
      pose: {x, y, span, angle: Math.atan2(dy,dx), yaw: Math.max(-.45, Math.min(.45, yaw)),
        smile: Math.max(0, Math.min(1, (mouth-.67)*4))},
    });
  }
}

function overlaps(a: Candidate, b: Candidate) {
  const width = Math.min(a.x+a.w, b.x+b.w) - Math.max(a.x,b.x);
  const height = Math.min(a.y+a.h, b.y+b.h) - Math.max(a.y,b.y);
  const area = Math.max(0, width)*Math.max(0, height);
  return area > .3*(a.w*a.h + b.w*b.h - area);
}

function select(candidates: Candidate[]) {
  const kept: Candidate[] = [];
  for (const hit of candidates.sort((a,b) => b.score-a.score)) {
    if (!kept.some(other => overlaps(hit, other))) kept.push(hit);
  }
  return kept.sort((a,b) => b.score*b.w-a.score*a.w).slice(0,2).sort((a,b) => a.pose.x-b.pose.x);
}

// At small scales the two regressed eye heights tend toward a horizontal
// line. Refine only the selected faces by looking for a pair of dark bands
// around the eyes. The eye-to-mouth axis constrains the search on head tilt.
function alignEyes({pose, tilt}: Candidate, rgba: Uint8ClampedArray, w: number, h: number): FacePose {
  const {x,y,span} = pose;
  if (span < 9) return pose;
  const prior = Math.max(-.65, Math.min(.65, tilt*1.55 + pose.angle*.6));
  const scores = new Float32Array(31*11);
  let peak = -Infinity, index = 0;
  for (let i = -15; i <= 15; i++) {
    const angle = .05*i, dx = span*Math.cos(angle), dy = span*Math.sin(angle);
    const band = (u: number, v: number, step: number) => {
      const sx = x + u*dx - v*dy, sy = y + u*dy + v*dx;
      let total = 0;
      for (let k = -2; k <= 2; k++) {
        const col = Math.min(w-1, Math.max(0, Math.round(sx+k*dx*step)));
        const row = Math.min(h-1, Math.max(0, Math.round(sy+k*dy*step)));
        const offset = (row*w+col)*4;
        total += rgba[offset]+2*rgba[offset+1]+rgba[offset+2];
      }
      return total/20;
    };
    const contrast = (u: number, v: number) => {
      const middle = .6*band(u,v,.064) + .2*band(u,v+.045,.06) + .2*band(u,v-.045,.06);
      return .46*band(u,v-.125,.062) + .54*band(u,v+.15,.07) - middle;
    };
    for (let j = -5; j <= 5; j++) {
      const v = j*.05, left = contrast(-.48,v), right = contrast(.48,v);
      const pair = .5*Math.min(left,right) + .25*(left+right);
      const score = pair - 38*(angle-prior)**2 - 5*angle*angle - 225*v*v;
      peak = Math.max(peak, score);
      scores[index++] = score;
    }
  }
  // Blend adjacent hypotheses instead of jumping between individual pixels.
  let sum = 0, roll = 0, offset = 0;
  for (let i = 0; i < scores.length; i++) {
    const weight = Math.max(0,scores[i]-peak+18)**2;
    sum += weight;
    roll += weight*(Math.floor(i/11)-15)*.05;
    offset += weight*(i%11-5)*.05;
  }
  const confidence = Math.min(1, Math.max(0, (peak-6)/23), (span-9)/5);
  const angle = pose.angle + confidence*(roll/sum-pose.angle);
  const shift = span*confidence*offset/sum;
  return {...pose, angle, x: x-shift*Math.sin(angle), y: y+shift*Math.cos(angle)};
}

export function createFaceDetector() {
  let lastWidth = 0, lastHeight = 0, run: ReturnType<typeof network>;
  return (rgba: Uint8ClampedArray, w: number, h: number) => {
    if (!w || !h || w%32 || h%32 || w > 320 || h > 320 || rgba.length !== w*h*4)
      throw new Error("Invalid camera sample size.");
    if (w !== lastWidth || h !== lastHeight) {
      run = network(w,h);
      lastWidth = w;
      lastHeight = h;
    }
    return run(rgba);
  };
}
