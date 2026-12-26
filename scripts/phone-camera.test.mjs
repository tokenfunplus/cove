import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

const { JSDOM } = createRequire(new URL("../apps/web/package.json", import.meta.url))("jsdom");
const assets = new URL("../services/local-service/internal/phoneweb/assets/", import.meta.url);
const flush = () => new Promise(resolve => setImmediate(resolve));

async function camera(t, withLook) {
  const dom = new JSDOM(await readFile(new URL("index.html", assets), "utf8"), {
    runScripts: "outside-only", pretendToBeVisual: true,
  });
  const { window } = dom;
  const { document } = window;
  t.after(() => window.close());
  const timers = new Map(), encoders = [], taps = new Map(), replies = [];
  const node = name => document.getElementById("camera" + name);
  const track = { readyState: "live", addEventListener() {}, getSettings: () => ({}), stop() {} };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  Object.defineProperty(window.navigator, "mediaDevices", { value: { getUserMedia: async () => stream } });
  document.hasFocus = () => true;
  Object.defineProperties(node("Live"), {
    videoWidth: { value: 2 }, videoHeight: { value: 2 }, readyState: { value: 3 },
  });
  node("Live").play = async () => {};
  window.HTMLCanvasElement.prototype.getContext = () => ({
    drawImage() {}, save() {}, restore() {}, putImageData() {},
    createImageData: () => ({data: new Uint8ClampedArray(4)}),
    getImageData: () => ({data: new Uint8ClampedArray(16)}),
  });
  node("Still").toBlob = done => encoders.push(() => done({size: 1, type: "image/jpeg"}));
  window.createImageBitmap = async () => ({width: 2, height: 2, close() {}});
  window.FileReader = class {
    readAsDataURL() { this.result = "data:image/jpeg;base64,AA=="; this.onload(); }
  };
  window.setTimeout = (fn, delay) => { timers.set(fn, delay); return fn; };
  window.clearTimeout = fn => timers.delete(fn);
  window.phoneReviewConnected = () => true;
  for (const name of ["Open", "Take", "Share"]) {
    node(name).addEventListener = (type, handler) => {
      if (type === "click") taps.set(name, () => handler({isTrusted: true}));
    };
  }
  // Exercise the private camera session with a foreground App in this VM only.
  const source = await readFile(new URL("apps.js", assets), "utf8");
  const context = dom.getInternalVMContext();
  context.replies = replies;
  context.withLook = withLook;
  vm.runInContext(source.replace("return {open,close,receive,", "return {capture(view,request) { current=view; cameraDialog(view,request); },open,close,receive,") + `
    phoneApps.capture({
      frame: {isConnected: true, clientWidth: 320, clientHeight: 400, addEventListener() {}, focus() {}},
      port: {postMessage: message => replies.push(message)}, documentId: "test", pressed: performance.now(),
      grants: {camera: true, cameraReference: true, cameraLooks: true, name: "Test"},
    }, {documentId: "test", params: {count: 3, ...(withLook ? {look: {}} : {}),
      reference: {width: 1, height: 1, pixels: new Uint8ClampedArray(4), opacity: 40}}});
  `, context);
  async function tap(name) { taps.get(name)(); await flush(); }
  async function tick(delay) {
    const task = [...timers].find(([,ms]) => ms === delay);
    assert.ok(task, "Expected timer for " + delay);
    timers.delete(task[0]);
    task[0]();
    await flush();
  }
  await tap("Open");
  await tap("Take");
  assert.equal(encoders.length, 1);
  node("Film").getContext = () => null;
  await tick(45);
  delete node("Film").getContext;
  return {node, tap, tick, replies, encoders};
}

test("a reference-only preview can fail during a burst without losing the review", async t => {
  const {node, tap, tick, replies, encoders} = await camera(t, false);
  assert.equal(node("Film").hidden, true);
  assert.equal(node("Live").classList.contains("preview-source"), false);
  for (let i = 0; i < 3; i++) {
    if (i) await tick(850);
    encoders.shift()();
    await flush();
  }
  assert.equal(node("Strip").children.length, 3);
  assert.equal(replies.length, 0);
  await tap("Share");
  assert.equal(replies[0].value.photos.length, 3);
});

test("a discarded burst cannot supply a late JPEG to a new attempt", async t => {
  const {node, tap, encoders, replies} = await camera(t, true);
  assert.equal(node("Sources").hidden, false);
  await tap("Open");
  await tap("Take");
  assert.equal(encoders.length, 2);
  encoders.shift()();
  await flush();
  assert.equal(node("Strip").children.length, 0);
  encoders.shift()();
  await flush();
  assert.equal(node("Strip").children.length, 1);
  assert.equal(replies.length, 0);
});
