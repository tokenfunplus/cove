import { expect, test } from "vitest";
import { createPortraitNetwork } from "./camera-portrait-network";

test("portrait inference rejects truncated frames and reuses only its own session buffers", () => {
  const pixels = new Uint8ClampedArray(256*192*4);
  const segment = createPortraitNetwork();
  expect(() => segment(pixels.subarray(4))).toThrow("Invalid portrait sample size");
  const first = segment(pixels);
  expect(first.length).toBe(256*192);
  expect(first.every(a => a >= 0 && a < .01)).toBe(true);
  const reference = first.slice();
  const second = createPortraitNetwork()(pixels.fill(255));
  expect(second).not.toBe(first);
  expect(first.every((a,i) => reference[i] === a)).toBe(true);
  expect(segment(pixels)).toBe(first);
  expect(segment(pixels.fill(0)).every((a,i) => reference[i] === a)).toBe(true);
});
