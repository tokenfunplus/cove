import { portraitWeights } from "./camera-portrait-model";

// MediaPipe Selfie Segmentation general. Planar tensors allow contiguous
// inner loops without a runtime compiler or access to an external model.
type Tensor = { w: number; h: number; channels: number; data: Float32Array };
type Activation = "linear" | "relu" | "swish" | "sigmoid";

let portraitParams: Float32Array | undefined;
function decodePortraitWeights() {
  if (portraitParams) return portraitParams;
  const bytes = Uint8Array.from(atob(portraitWeights), v => v.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const values = new Float32Array(bytes.length / 2);
  for (let i = 0; i < values.length; i++) {
    const bits = view.getUint16(i*2, true);
    const exponent = (bits >> 10) & 31, fraction = bits & 1023;
    const magnitude = exponent ? (1024+fraction)*2**(exponent-25) : fraction*2**-24;
    values[i] = bits & 32768 ? -magnitude : magnitude;
  }
  return portraitParams = values;
}

function activate(data: Float32Array, kind: Activation) {
  if (kind === "swish") {
    for (let i = 0; i < data.length; i++) {
      const x = data[i];
      data[i] = x * Math.min(6, Math.max(0,x+3)) / 6;
    }
  } else if (kind === "relu") {
    for (let i = 0; i < data.length; i++) data[i] = Math.max(0, data[i]);
  } else if (kind === "sigmoid") {
    for (let i = 0; i < data.length; i++) data[i] = 1 / (1 + Math.exp(-data[i]));
  }
}

function mixChannels(src: Tensor, dst: Tensor, weights: Float32Array, bias: Float32Array) {
  const {w,h,channels,data:input} = src, n = w*h, out = dst.data;
  for (let o = 0; o < dst.channels; o++) {
    const start = o*n, end = start+n;
    out.fill(bias[o], start, end);
    // All of this graph's pointwise inputs have a multiple of eight channels.
    for (let k = 0; k < channels; k += 8) {
      const t = o*channels+k;
      const a = weights[t], b = weights[t+1], c = weights[t+2], d = weights[t+3];
      const e = weights[t+4], f = weights[t+5], g = weights[t+6], j = weights[t+7];
      for (let p = start, i = k*n; p < end; p++, i++) {
        out[p] += a*input[i]+b*input[i+n]+c*input[i+2*n]+d*input[i+3*n]
          +e*input[i+4*n]+f*input[i+5*n]+g*input[i+6*n]+j*input[i+7*n];
      }
    }
  }
}

// Zero padding follows TFLite SAME, including the asymmetric bottom/right
// pixel on the stride-two stages. Filters are stored in OHWI order.
function convolve(src: Tensor, dst: Tensor, weights: Float32Array, bias: Float32Array,
  size: number, stride: number, padded: Float32Array) {
  const {w,h,channels,data:input} = src, {w:cols,h:rows,data:out} = dst;
  const rgb = channels === 3, pitch = w+size-1, pad = (size-stride) >> 1;
  padded.fill(0,0,pitch*(h+size-1));
  for (let o = 0; o < dst.channels; o++) out.fill(bias[o],o*rows*cols,(o+1)*rows*cols);
  for (let ch = 0; ch < channels; ch++) {
    for (let y = 0, offset = ch*w*h; y < h; y++, offset += w) {
      const row = (y+pad)*pitch+pad;
      for (let x = 0; x < w; x++) padded[row+x] = input[offset+x];
    }
    for (let o = rgb ? 0 : ch; o < (rgb ? dst.channels : ch+1); o++) {
      const base = rgb ? o*27+ch : ch;
      const n = rows*cols;
      if (size === 3) {
        const a = weights[base], b = weights[base+channels], c = weights[base+2*channels];
        const d = weights[base+3*channels], e = weights[base+4*channels], f = weights[base+5*channels];
        const g = weights[base+6*channels], j = weights[base+7*channels], l = weights[base+8*channels];
        for (let y = 0, p = o*n; y < rows; y++) {
          for (let i = y*stride*pitch, end = p+cols; p < end; p++, i += stride) {
            out[p] += a*padded[i]+b*padded[i+1]+c*padded[i+2]
              +d*padded[i+pitch]+e*padded[i+pitch+1]+f*padded[i+pitch+2]
              +g*padded[i+2*pitch]+j*padded[i+2*pitch+1]+l*padded[i+2*pitch+2];
          }
        }
      } else {
        for (let row = 0; row < 5; row++) {
          const t = base+row*5*channels;
          const a = weights[t], b = weights[t+channels], c = weights[t+2*channels];
          const d = weights[t+3*channels], e = weights[t+4*channels];
          for (let y = 0, p = o*n; y < rows; y++) {
            for (let i = (y*stride+row)*pitch, end = p+cols; p < end; p++, i += stride)
              out[p] += a*padded[i]+b*padded[i+1]+c*padded[i+2]+d*padded[i+3]+e*padded[i+4];
          }
        }
      }
    }
  }
}

// Bilinear upsampling with half-pixel centers and edge replication.
function expand(src: Tensor, dst: Tensor) {
  const {w,h,data:input} = src, out = dst.data;
  let p = 0;
  for (let ch = 0; ch < src.channels; ch++) {
    for (let y = 0; y < h; y++) {
      const row = ch*w*h+y*w;
      for (let k = -1; k <= 1; k += 2) {
        const neighbor = y+k < 0 || y+k >= h ? row : row+k*w;
        for (let x = 0; x < w; x++) {
          const left = x ? x-1 : x, right = x+1 < w ? x+1 : x;
          const center = 9*input[row+x]+3*input[neighbor+x];
          out[p++] = (center+3*input[row+left]+input[neighbor+left])/16;
          out[p++] = (center+3*input[row+right]+input[neighbor+right])/16;
        }
      }
    }
  }
}

export function createPortraitNetwork() {
  const params = decodePortraitWeights(), padded = new Float32Array(258*194);
  let cursor = 0;
  function read(n: number) {
    cursor += n;
    return params.subarray(cursor-n,cursor);
  }
  // Build the graph once. Recycle planes only after their last consumer.
  const steps: (() => void)[] = [];
  const buffers = new Map<number, Float32Array[]>();
  function tensor(w: number, h: number, channels: number): Tensor {
    const size = w*h*channels;
    const data = buffers.get(size)?.pop() ?? new Float32Array(size);
    return {w,h,channels,data};
  }
  function release(...tensors: Tensor[]) {
    for (const {data} of tensors) {
      const pool = buffers.get(data.length) ?? [];
      pool.push(data);
      buffers.set(data.length,pool);
    }
  }
  function point(src: Tensor, channels: number, kind: Activation = "linear") {
    const dst = tensor(src.w,src.h,channels);
    const weights = read(src.channels*channels), bias = read(channels);
    steps.push(() => {
      mixChannels(src,dst,weights,bias);
      activate(dst.data,kind);
    });
    return dst;
  }
  function spatialLayer(src: Tensor, size: number, stride: number, kind: Activation) {
    const rgb = src.channels === 3, channels = rgb ? 16 : src.channels;
    const dst = tensor(src.w/stride,src.h/stride,channels);
    const weights = read(channels*size*size*(rgb ? 3 : 1)), bias = read(channels);
    steps.push(() => {
      convolve(src,dst,weights,bias,size,stride,padded);
      activate(dst.data,kind);
    });
    return dst;
  }
  function sum(a: Tensor, b: Tensor) {
    const dst = tensor(a.w,a.h,a.channels);
    steps.push(() => {
      for (let i = 0; i < dst.data.length; i++) dst.data[i] = a.data[i]+b.data[i];
    });
    return dst;
  }
  // A global average conditions each set of channel multipliers.
  function gate(src: Tensor, hidden: number, context = src, shortcut = false) {
    const n = src.w*src.h;
    const pooled = tensor(1,1,context.channels);
    steps.push(() => {
      for (let i = 0; i < context.channels; i++) {
        let total = 0;
        for (let j = i*n; j < (i+1)*n; j++) total += context.data[j];
        pooled.data[i] = total/n;
      }
    });
    const reduced = shortcut ? pooled : point(pooled,hidden,"relu");
    const scale = point(reduced,src.channels,"sigmoid");
    const dst = tensor(src.w,src.h,src.channels);
    steps.push(() => {
      for (let i = 0; i < src.channels; i++) {
        const gain = scale.data[i];
        for (let j = i*n; j < (i+1)*n; j++) dst.data[j] = src.data[j]*gain;
      }
    });
    release(pooled,scale);
    if (!shortcut) release(reduced);
    return dst;
  }
  function block(src: Tensor, width: number, out: number, stride: number, size: number, squeeze: number) {
    const kind = size === 3 ? "relu" : "swish";
    const input = point(src,width,kind);
    const filtered = spatialLayer(input,size,stride,kind);
    release(input);
    const features = squeeze ? gate(filtered,squeeze) : filtered;
    const projected = point(features,out);
    release(features);
    if (squeeze) release(filtered);
    if (stride !== 1 || src.channels !== out) return projected;
    const merged = sum(src,projected);
    release(projected);
    return merged;
  }
  function decode(src: Tensor, skip: Tensor) {
    const up = tensor(src.w*2,src.h*2,src.channels);
    steps.push(() => expand(src,up));
    release(src);
    const projected = point(up,skip.channels);
    release(up);
    const context = sum(skip,projected);
    const detail = gate(skip,skip.channels,context);
    release(context,skip);
    const merged = sum(detail,projected);
    release(detail,projected);
    const base = point(merged,skip.channels,"relu");
    release(merged);
    const refined = spatialLayer(base,3,1,"relu");
    const result = sum(base,refined);
    release(base,refined);
    return result;
  }

  const input = tensor(256,192,3);
  const fine = spatialLayer(input,3,2,"swish");
  const first = point(fine,16,"relu");
  const second = spatialLayer(first,3,2,"relu");
  const attention = gate(second,8);
  const mid = point(attention,16);
  release(first,second,attention);
  const reduced = block(mid,72,24,2,3,0);
  const wide = block(reduced,88,24,1,3,0);
  release(reduced);
  let deep = block(wide,96,32,2,5,24);
  for (const channels of [128,128,96,96]) {
    const next = block(deep,channels,32,1,5,channels/4);
    release(deep);
    deep = next;
  }
  const expanded = point(deep,128,"relu");
  const bridge = gate(expanded,0,deep,true);
  release(deep,expanded);
  const decoded = decode(decode(decode(bridge,wide),mid),fine);
  const filter = read(64), bias = read(1)[0];
  if (cursor !== params.length) throw new Error("Invalid portrait model.");
  const scores = new Float32Array(256*192);
  return (rgba: Uint8ClampedArray) => {
    if (rgba.length !== 256*192*4) throw new Error("Invalid portrait sample size.");
    const n = 256*192;
    for (let i = 0; i < n; i++) {
      input.data[i] = rgba[i*4]/255;
      input.data[i+n] = rgba[i*4+1]/255;
      input.data[i+2*n] = rgba[i*4+2]/255;
    }
    for (const step of steps) step();
    // A two-by-two transposed convolution writes four independent logits.
    const features = decoded.data, m = 128*96;
    scores.fill(bias);
    for (let k = 0; k < 16; k++) {
      const a = filter[k], b = filter[16+k], c = filter[32+k], d = filter[48+k];
      for (let i = 0, p = 0; i < m; i++, p += 2) {
        if (i && !(i & 127)) p += 256;
        const v = features[i+k*m];
        scores[p] += a*v;
        scores[p+1] += b*v;
        scores[p+256] += c*v;
        scores[p+257] += d*v;
      }
    }
    activate(scores,"sigmoid");
    return scores;
  };
}
