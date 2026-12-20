import { expect, test } from "vitest";
import { createFaceTracker } from "./camera-face-tracker";
import { createFaceDetector } from "./camera-face-detect";

const pose = (x: number, angle = 0) => ({x, y: 100, angle, span: 45, yaw: 0, smile: .7});

test("orders two entrants by preview position and retains the second slot during occlusion", () => {
  const tracker = createFaceTracker();
  tracker.update([pose(235),pose(70)],0);
  tracker.update([pose(230),pose(74)],80);
  tracker.update([pose(220)],160);
  const faces = tracker.visible(240);
  expect(faces.find(t => t.slot === 1)).toMatchObject({fresh: true, opacity: 1});
  expect(faces.find(t => t.slot === 0)?.x).toBeLessThan(90);
  tracker.update([pose(210)],260);
  const fading = tracker.visible(295).find(t => t.slot === 0)!;
  expect(fading.opacity).toBeGreaterThan(0);
  expect(fading.opacity).toBeLessThan(1);
  expect(fading.fresh).toBe(false);
  tracker.update([pose(80),pose(204)],315);
  expect(tracker.visible(330).map(t => t.slot).sort()).toEqual([0,1]);
  expect(tracker.visible(705)).toHaveLength(0);
  tracker.update([pose(200)],750);
  expect(tracker.visible(760,true)[0]).toMatchObject({slot: 0, opacity: 1});
});

test("the remaining face uses the solo settings once the other track expires", () => {
  const tracker = createFaceTracker();
  tracker.update([pose(70), pose(235)], 0);
  tracker.update([pose(230)], 160);
  tracker.update([pose(230)], 320);
  expect(tracker.visible(320).find(t => t.fresh)?.slot).toBe(1);
  tracker.update([pose(230)], 400);
  expect(tracker.visible(400)).toEqual([expect.objectContaining({slot: 0, opacity: 1})]);
});

test("damps jitter and head roll while bounding follow-through", () => {
  const tracker = createFaceTracker();
  tracker.update([pose(100)],0);
  tracker.update([pose(104, .25)],80);
  const next = tracker.visible(80)[0];
  expect(next.x).toBeGreaterThan(100);
  expect(next.x).toBeLessThan(104);
  expect(next.angle).toBeGreaterThan(0);
  expect(next.angle).toBeLessThan(.25);
  expect(tracker.visible(220)[0].x).toEqual(tracker.visible(150)[0].x);
  expect(tracker.visible(315,true)[0].opacity).toBe(0);
});

test("inference reuses buffers and safely resizes when the camera changes orientation", () => {
  const detect = createFaceDetector();
  for (const [w,h] of [[96,64],[96,64],[64,96]]) {
    expect(detect(new Uint8ClampedArray(w*h*4),w,h)).toEqual([]);
  }
  expect(() => detect(new Uint8ClampedArray(0),96,64)).toThrow();
  expect(() => detect(new Uint8ClampedArray(64*64*4),16,256)).toThrow();
});
