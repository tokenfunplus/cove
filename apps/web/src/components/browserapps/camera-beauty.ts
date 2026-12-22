type BeautyFace = {
  x: number; y: number; span: number; angle: number; yaw: number; slot: number; opacity?: number;
};

// Coordinates are in eye spacings, with the origin halfway between the eyes.
// Keep a narrow strip of unmodified pixels beside the other participant.
export function createBeautyRenderer() {
  let source = new Uint8ClampedArray(0), sums = new Int32Array(0);
  const unit = (x: number) => Math.max(0, Math.min(1, x));
  function feather(x: number) {
    const t = unit(x);
    return t*t*(3-2*t);
  }

  // Only luma is smoothed. A summed area table keeps the cost independent
  // of the radius as a face approaches the lens or a photo is printed.
  function lumaTable(pixels: Uint8ClampedArray, w: number, h: number) {
    const size = (w+1)*(h+1);
    if (sums.length < size) sums = new Int32Array(Math.ceil(size/16384)*16384);
    sums.fill(0,0,w+1);
    let p = 0;
    for (let y = 1; y <= h; y++) {
      let row = 0, i = y*(w+1);
      sums[i] = 0;
      for (let x = 0; x < w; x++, p += 4) {
        row += pixels[p] + pixels[p+1]*2 + pixels[p+2];
        sums[i+1] = sums[i-w] + row;
        i++;
      }
    }
  }

  function process(ctx: CanvasRenderingContext2D, face: BeautyFace, other: BeautyFace | undefined, values: number[]) {
    const gain = unit(face.opacity ?? 1);
    const {span,angle,yaw} = face;
    const profile = feather((Math.abs(yaw)-.22)/.24);
    const smooth = gain*unit(values[0]/100), light = gain*unit(values[1]/100)*(1-.33*profile);
    const slim = gain*unit(values[2]/100)*(1-.58*profile), eyes = gain*unit(values[3]/100)*(1-.36*profile);
    if (!(smooth || light || slim || eyes) || !(span >= 4)) return;
    const cos = Math.cos(angle), sin = Math.sin(angle), inv = 1/span;
    const cx = face.x - .28*span*sin, cy = face.y + .28*span*cos;
    const radius = Math.ceil((slim ? 1.84 : 1.55)*span)+2;
    const left = Math.max(0,Math.floor(cx-radius)), top = Math.max(0,Math.floor(cy-radius));
    const w = Math.min(ctx.canvas.width,Math.ceil(cx+radius))-left;
    const h = Math.min(ctx.canvas.height,Math.ceil(cy+radius))-top;
    if (w < 3 || h < 3) return;
    const ox = face.x-left, oy = face.y-top;
    const second = other && other.span > 0;
    const bx = second ? other.x - left - .28*other.span*Math.sin(other.angle) : 0;
    const by = second ? other.y - top + .28*other.span*Math.cos(other.angle) : 0;
    const rival = second ? 1/(other.span*other.span) : 0;
    // Reduce the inward cheek pull when two participants lean together.
    const nearRight = (bx-ox)*cos + (by-oy)*sin > 0;
    const clearance = second ? Math.hypot(other.x-face.x,other.y-face.y)/(span+other.span) : 2;
    const inside = feather((clearance-.75)/.4);
    const image = ctx.getImageData(left,top,w,h), pixels = image.data;
    const warp = eyes || slim;
    if (warp) {
      if (source.length < pixels.length) source = new Uint8ClampedArray(Math.ceil(pixels.length/65536)*65536);
      source.set(pixels);
    }
    if (smooth) lumaTable(pixels,w,h);
    const range = Math.max(2,Math.round(span*.055)), row = w+1;
    // Adapt to both cheeks under the current light. Chroma and shadow
    // differences taper the adjustment across hair, makeup and highlights.
    let red = 0, blue = 0, luma = 0, samples = 0;
    if (smooth || light) {
      for (const side of [-1,1]) {
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
          const u = .54*side + .055*i, v = .43 + .045*j;
          const x = Math.round(ox+span*(u*cos-v*sin)), y = Math.round(oy+span*(u*sin+v*cos));
          if (x < 0 || x >= w || y < 0 || y >= h) continue;
          const p = (y*w+x)*4;
          red += pixels[p]-pixels[p+1];
          blue += pixels[p+2]-pixels[p+1];
          luma += (pixels[p]+2*pixels[p+1]+pixels[p+2])*.25;
          samples++;
        }
      }
      if (samples) { red /= samples; blue /= samples; luma /= samples; }
    }
    for (let y = 0; y < h; y++) {
      const dy = (y-oy)*inv, dy2 = (y-by)*(y-by);
      for (let x = 0, p = y*w*4; x < w; x++, p += 4) {
        const dx = (x-ox)*inv, u = dx*cos+dy*sin, v = dy*cos-dx*sin;
        const ax = Math.abs(u), edge = v-.28;
        if (ax > 1.6 || v < -1.13 || v > 1.68) continue;
        const skinRadius = (u+.23*yaw)*(u+.23*yaw)*.82 + edge*edge*.53;
        if (skinRadius > 1 && !(slim && v > .04 && v < 1.53)) continue;
        const otherDistance = (x-bx)*(x-bx) + dy2;
        const weight = rival ? feather(2.5*(otherDistance*rival-u*u-edge*edge)) : 1;
        if (!weight) continue;

        // Inverse-map eyes and jaw into the same original pixels. The
        // displacement and its slope approach zero at the outer boundary.
        const eyeX = ax-.5;
        const eyeDist = eyeX*eyeX*5.6+v*v*9;
        let sx = x, sy = y;
        if (eyes && eyeDist < 1) {
          const pull = -.221*eyes*weight*span*(1-eyeDist)*(1-eyeDist);
          const ex = u < 0 ? -eyeX : eyeX;
          sx += pull*(ex*cos-v*sin);
          sy += pull*(ex*sin+v*cos);
        } else if (slim && v > .04 && v < 1.53) {
          const jawX = u+.23*yaw;
          const side = Math.abs(jawX) - (.99 - .23*v);
          const jaw = 1 - side*side*2.42 - (v-.78)*(v-.78)*1.85;
          if (jaw > 0) {
            const room = nearRight === (jawX > 0) ? inside : 1;
            const pull = (jawX < 0 ? -1 : 1)*.077*span*slim*weight*room*jaw*jaw;
            sx += pull*cos;
            sy += pull*sin;
          }
        }
        if (sx !== x || sy !== y) {
          sx = Math.max(0, Math.min(w-1.0001,sx));
          sy = Math.max(0, Math.min(h-1.0001,sy));
          const ix = sx|0, iy = sy|0, q = (iy*w+ix)*4, r = q+w*4;
          const fx = sx-ix, fy = sy-iy;
          for (let k = 0; k < 4; k++) {
            const a = source[q+k] + fx*(source[q+4+k]-source[q+k]);
            const b = source[r+k] + fx*(source[r+4+k]-source[r+k]);
            pixels[p+k] = a+fy*(b-a);
          }
        }

        if (!(smooth || light) || skinRadius >= 1) continue;
        const eye = eyeX*eyeX*5.8 + (v+.065)*(v+.065)*11;
        const lip = (u-.26*yaw)*(u-.26*yaw)*3.8 + (v-.94)*(v-.94)*18;
        const shape = Math.min((1-skinRadius)*1.85, (eye-.19)*1.85, (lip-.25)*1.55);
        if (shape <= 0) continue;
        const r = pixels[p], g = pixels[p+1], b = pixels[p+2], lum = (r+2*g+b)*.25;
        const dr = r-g-red, db = b-g-blue, dl = lum-luma;
        const tone = unit(1 - (dr*dr + db*db)/3100 - dl*dl/18600);
        const mask = weight*feather(shape)*tone;
        if (!mask) continue;
        let lift = light*.38*lum*(1-lum/255);
        if (smooth) {
          const ix = Math.round(sx), iy = Math.round(sy);
          const a = Math.max(0,ix-range), b = Math.min(w,ix+range+1);
          const c = Math.max(0,iy-range), d = Math.min(h,iy+range+1);
          const sum = (sums[d*row+b]-sums[c*row+b]-sums[d*row+a]+sums[c*row+a])|0;
          const detail = sum/(4*(b-a)*(d-c)) - lum;
          lift += .82*smooth*detail/(1+detail*detail/380);
        }
        lift *= mask;
        pixels[p] = r+lift;
        pixels[p+1] = g+lift;
        pixels[p+2] = b+lift;
      }
    }
    ctx.putImageData(image,left,top);
  }

  return (target: HTMLCanvasElement, faces: BeautyFace[], strengths: number[][]) => {
    if (!faces.length || !strengths.some(s => s.some(Boolean))) return;
    const ctx = target.getContext("2d",{willReadFrequently:true});
    if (!ctx) return;
    for (let i = 0; i < Math.min(2,faces.length); i++) {
      const face = faces[i], values = strengths[face.slot];
      if (values) process(ctx, face, faces[1-i], values);
    }
  };
}
