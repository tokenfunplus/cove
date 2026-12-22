import { expect, test } from "vitest";
import { createBeautyRenderer } from "./camera-beauty";

const left = {x: 72, y: 48, span: 40, yaw: 0, angle: 0, slot: 0};
const right = {...left, x: 136, slot: 1};
const off = [0,0,0,0], full = [100,100,100,100];

// Supply only the rectangular pixel reads and writes used by the renderer.
function frame(tone: (x: number, y: number) => number) {
  const width = 210, height = 120;
  const data = new Uint8ClampedArray(width*height*4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const v = tone(x,y);
    data.set([v+20,v,v-10,255],4*(x+y*width));
  }
  const index = (x: number, y: number) => (x+y*width)*4;
  const context = {
    canvas: {width,height},
    getImageData(x: number, y: number, w: number, h: number) {
      const copy = new Uint8ClampedArray(w*h*4);
      for (let row = 0; row < h; row++)
        copy.set(data.subarray(index(x,y+row), index(x+w,y+row)),row*w*4);
      return {data: copy, width: w, height: h};
    },
    putImageData(image: ImageData, x: number, y: number) {
      const bytes = image.width*4;
      for (let row = 0; row < image.height; row++)
        data.set(image.data.subarray(row*bytes,(row+1)*bytes),index(x,y+row));
    },
  };
  const canvas = {getContext: () => context} as unknown as HTMLCanvasElement;
  return {canvas, data, pixel: (x: number, y: number) => data[index(x,y)+1]};
}

test("disabled adjustments, missing faces and fully faded tracks leave the frame intact", () => {
  const render = createBeautyRenderer();
  const {canvas,data} = frame((x,y) => x+y);
  const original = data.slice();
  render(canvas,[left,right],[off,off]);
  render(canvas,[],[full,full]);
  render(canvas,[{...left,opacity: 0}],[full,off]);
  expect(data.every((v,i) => v === original[i])).toBe(true);
});

test("tone lifts adapt to both cheeks while protecting the eyes, mouth and the other slot", () => {
  const render = createBeautyRenderer();
  for (const tone of [54,132,212]) {
    const {canvas,pixel} = frame(() => tone);
    render(canvas,[right,left],[[0,70,0,0],off]);
    expect(pixel(52,65)).toBeGreaterThan(tone);
    expect(pixel(52,48)).toBe(tone);
    expect(pixel(72,86)).toBe(tone);
    expect(pixel(116,65)).toBe(tone);
    expect(pixel(0,0)).toBe(tone);
  }
});

test("smoothing preserves some texture, and keeps the eye line crisp", () => {
  const render = createBeautyRenderer();
  const {canvas,pixel} = frame(x => x%2 ? 121 : 139);
  render(canvas,[left],[[100,0,0,0]]);
  const residual = pixel(52,65)-pixel(53,65);
  expect(residual).toBeGreaterThan(0);
  expect(residual).toBeLessThan(12);
  expect(pixel(52,48)-pixel(53,48)).toBe(18);
});

test("inverse mapping magnifies eyes locally and pulls the outer cheek inward", () => {
  const render = createBeautyRenderer();
  const {canvas,pixel} = frame(x => x);
  render(canvas,[left,right],[[0,0,100,100],off]);
  expect(pixel(52,48)).toBe(52);
  expect(pixel(59,48)).toBeLessThan(59);
  expect(pixel(39,79)).toBeLessThan(39);
  expect(pixel(105,79)).toBe(105);
  expect(pixel(116,48)).toBe(116);
  expect(pixel(72,48)).toBe(72);
});

test("a rotated face can be clipped by the frame without moving the rest of the scene", () => {
  const render = createBeautyRenderer();
  const {canvas,pixel} = frame((_,y) => 40+y);
  render(canvas,[{...right,x: 4,angle: Math.PI/2}],[off, [0,0,0,100]]);
  expect(pixel(4,75)).toBeLessThan(115);
  expect(pixel(190,75)).toBe(115);
});
