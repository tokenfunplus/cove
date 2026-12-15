import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const assets = new URL("../services/local-service/internal/appruntime/assets/", import.meta.url);
const flush = () => new Promise(resolve => setImmediate(resolve));

async function fixture() {
  const elements = new Map(), listeners = new Map(), timers = new Map(), utterances = [];
  let nextTimer = 0, cancellations = 0, admissions = 0;
  let voices = [{ localService: true, lang: "en-US" }];
  const voiceEvents = new EventTarget();
  function element(tag = "div") {
    return {
      tag, children: [], hidden: false, value: "", dataset: {},
      contentWindow: { postMessage() {} },
      setAttribute() {}, addEventListener() {}, focus() {},
      append(...children) { this.children.push(...children); },
      replaceChildren() { this.children = []; },
      replaceWith(next) { elements.set(next.id, next); },
      showModal() { this.open = true; }, close() { this.open = false; },
      remove() { this.removed = true; },
    };
  }
  const body = element("body");
  const document = {
    body, documentElement: { dataset: {}, style: { setProperty() {} } },
    createElement: element,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
  };
  const config = { generation: 1, entry: "/app/index.html", model: "Test model", manifest: { name: "Test App", capabilities: ["speech.speak"] } };
  const speechSynthesis = {
    getVoices: () => voices,
    addEventListener: voiceEvents.addEventListener.bind(voiceEvents),
    removeEventListener: voiceEvents.removeEventListener.bind(voiceEvents),
    speak: utterance => utterances.push(utterance),
    cancel: () => { cancellations++; },
  };
  const context = vm.createContext({
    document, speechSynthesis, TextEncoder, URLSearchParams, performance,
    SpeechSynthesisUtterance: function(text) { this.text = text; },
    setTimeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearInterval(id) { timers.delete(id); },
    addEventListener(name, fn) {
      const handlers = listeners.get(name) ?? [];
      handlers.push(fn); listeners.set(name, handlers);
    },
    sessionStorage: { getItem: key => key === "cove.browser-preview" ? JSON.stringify({ token: "test-token", csrf: "test-csrf" }) : null },
    location: { hash: "" }, history: { replaceState() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async () => ({ ok: true, text: async () => JSON.stringify(config) }),
  });
  context.window = context;
  vm.runInContext(await readFile(new URL("host-tools.js", assets), "utf8"), context);
  const factory = context.createCovePreviewTools;
  const create = (onPlayback = () => {}, admit = async () => ({ok: true})) => factory({
    onPlayback,
    api: async (_path, request) => { admissions++; return admit(request); }, getConfig: () => config,
  });
  return {
    context, body, document, create, timers, utterances,
    cancellations: () => cancellations, admissions: () => admissions,
    emit: (name, event) => { for (const handler of listeners.get(name) ?? []) handler(event); },
    dialog: () => body.children.findLast(node => node.tag === "dialog" && !node.removed),
    stop: () => body.children.findLast(node => node.tag === "button" && !node.removed),
    setVoices(next) { voices = next; voiceEvents.dispatchEvent(new Event("voiceschanged")); },
  };
}

function requestSpeech(f, tools, options = {}) {
  const result = tools.handle("speech.speak", {text: "Test speech", language: "en-US", ...options});
  return {
    result,
    async approve() {
      await flush();
      f.dialog().children.find(node => node.textContent === "Start reading").onclick();
      await flush();
    },
  };
}

async function startSpeech(f, tools) {
  const {result, approve} = requestSpeech(f, tools);
  await approve();
  f.utterances.at(-1).onstart();
  assert.equal((await result).started, true);
}

test("preview acknowledges speech only after the device starts", async () => {
  const f = await fixture(), tools = f.create();
  try {
    const first = requestSpeech(f, tools);
    const rejected = assert.rejects(first.result, /could not start/);
    await first.approve();
    assert.equal(f.dialog().open, true);
    assert.equal(f.stop().hidden, true);
    f.utterances[0].onerror();
    await rejected;
    assert.equal(f.dialog().open, false);
    assert.equal(f.timers.size, 0);

    await startSpeech(f, tools);
    assert.equal(f.stop().hidden, false);
    f.utterances[1].onend();
    assert.equal(f.stop().hidden, true);
  } finally { tools.dispose(); }
});

test("preview stops an utterance that times out before native start", async () => {
  const f = await fixture(), tools = f.create();
  try {
    const first = requestSpeech(f, tools);
    const rejected = assert.rejects(first.result, /did not start/);
    await first.approve();
    const obsoleteStart = f.utterances[0].onstart;
    [...f.timers.values()].find(timer => timer.ms === 10000).fn();
    await rejected;
    assert.equal(tools.speechPlayback, "failed");
    assert.equal(f.cancellations(), 1);

    const second = requestSpeech(f, tools);
    await second.approve();
    obsoleteStart();
    assert.equal(f.dialog().open, true);
    assert.equal(f.stop().hidden, true);
    f.utterances[1].onstart();
    assert.equal((await second.result).started, true);
  } finally { tools.dispose(); }
});

test("preview rejects a queued utterance when the App stops it", async () => {
  const f = await fixture(), tools = f.create();
  try {
    const {result, approve} = requestSpeech(f, tools);
    const rejected = assert.rejects(result, /stopped before playback started/);
    await approve();
    assert.equal((await tools.handle("speech.stop")).stopped, true);
    await rejected;
    assert.equal(f.cancellations(), 1);
    assert.equal(f.timers.size, 0);
  } finally { tools.dispose(); }
});

test("preview stops approved speech while waiting for device voices", async () => {
  const f = await fixture(), tools = f.create();
  try {
    f.setVoices([]);
    const {result, approve} = requestSpeech(f, tools);
    const rejected = assert.rejects(result, /stopped before playback started/);
    await approve();
    assert.equal((await tools.handle("speech.stop")).stopped, true);
    await rejected;
    f.setVoices([{localService: true, lang: "en-US"}]);
    await flush();
    assert.equal(f.utterances.length, 0);
    assert.equal(f.timers.size, 0);
  } finally { tools.dispose(); }
});

test("preview cancels queued speech on disposal", async () => {
  const f = await fixture(), tools = f.create();
  const {result, approve} = requestSpeech(f, tools);
  const rejected = assert.rejects(result, /cancelled/);
  await approve();
  const obsoleteStart = f.utterances[0].onstart;
  tools.dispose();
  await rejected;
  obsoleteStart();
  assert.equal(f.cancellations(), 1);
  assert.equal(f.timers.size, 0);
});

test("preview cancels voice discovery when the App closes", async () => {
  const f = await fixture(), tools = f.create();
  f.setVoices([]);
  const {result, approve} = requestSpeech(f, tools);
  const rejected = assert.rejects(result, /cancelled/);
  await approve();
  assert.ok([...f.timers.values()].some(timer => timer.ms === 3000));
  tools.dispose();
  await rejected;
  f.setVoices([{localService: true, lang: "en-US"}]);
  await flush();
  assert.equal(f.utterances.length, 0);
  assert.equal(f.timers.size, 0);
});

test("preview ignores cancelled playback callbacks and preserves the new stop control and timer", async () => {
  const f = await fixture(), tools = f.create();
  try {
    await startSpeech(f, tools);
    const old = f.utterances[0], oldEnd = old.onend, oldError = old.onerror;
    const oldTimeout = [...f.timers.values()].find(timer => timer.ms === 180000).fn;
    await tools.handle("speech.stop");
    assert.equal(old.onend, null);
    assert.equal(old.onerror, null);
    await startSpeech(f, tools);
    oldError(); oldEnd(); oldTimeout();
    assert.equal(f.stop().hidden, false);
    assert.equal(f.cancellations(), 1);
    assert.equal([...f.timers.values()].filter(timer => timer.ms === 180000).length, 1);
    await tools.handle("speech.stop");
    assert.equal(f.cancellations(), 2);
    assert.equal(f.stop().hidden, true);
  } finally { tools.dispose(); }
});

test("preview disposal stops only its active playback and detaches callbacks", async () => {
  const f = await fixture(), tools = f.create();
  await startSpeech(f, tools);
  tools.dispose();
  assert.equal(f.cancellations(), 1);
  assert.equal(f.utterances[0].onerror, null);
  assert.equal(f.timers.size, 0);
  tools.dispose();
  assert.equal(f.cancellations(), 1);
});

test("preview initializes device voices from the host button before starting speech", async () => {
  const f = await fixture(), tools = f.create();
  f.setVoices([]);
  try {
    const {result, approve} = requestSpeech(f, tools);
    await approve();
    assert.equal(f.utterances.length, 0);
    f.setVoices([{localService: true, lang: "en-US"}]);
    await flush();
    f.utterances[0].onstart();
    assert.equal((await result).started, true);
    assert.equal([...f.timers.values()].some(timer => timer.ms === 100 || timer.ms === 3000), false);
  } finally { tools.dispose(); }
});

test("preview page restoration recreates host tools without replaying a cancelled operation", async () => {
  const f = await fixture(), instances = [];
  f.context.createCovePreviewTools = () => {
    const tools = f.create(); instances.push(tools); return tools;
  };
  vm.runInContext(await readFile(new URL("host.js", assets), "utf8"), f.context);
  await flush();
  assert.equal(instances.length, 1, f.document.getElementById("status").textContent);
  const cancelled = instances[0].handle("ui.confirm", {title: "Old", message: "Old request"});
  const rejection = assert.rejects(cancelled, /cancelled/);
  await flush();
  f.emit("pagehide", {persisted: true});
  await rejection;
  f.emit("pageshow", {persisted: true});
  assert.equal(instances.length, 2);
  assert.equal(f.admissions(), 1);
  assert.equal(f.dialog().open, undefined);
  const result = instances[1].handle("ui.confirm", {title: "New", message: "Restored request"});
  await flush();
  f.dialog().children.find(node => node.textContent === "Confirm").onclick();
  assert.equal((await result).confirmed, true);
  instances[1].dispose();
});

test("an App-owned playback button receives native start and end without a second Stop button", async () => {
  const f = await fixture(), states = [], tools = f.create(state => states.push(state));
  try {
    const {result, approve} = requestSpeech(f, tools, {controls: "app"});
    await approve();
    f.utterances[0].onstart();
    assert.equal((await result).started, true);
    assert.equal(f.stop().hidden, true);
    f.utterances[0].onend();
    assert.deepEqual(states, ["playing", "idle"]);
  } finally { tools.dispose(); }
});

test("the preview reports playback timeout as failure and cancels the utterance", async () => {
  const f = await fixture(), states = [], tools = f.create(state => states.push(state));
  try {
    const {result, approve} = requestSpeech(f, tools, {controls: "app"});
    await approve();
    f.utterances[0].onstart();
    assert.equal((await result).started, true);
    [...f.timers.values()].find(timer => timer.ms === 180000).fn();
    assert.deepEqual(states, ["playing", "failed"]);
    assert.equal(f.cancellations(), 1);
    assert.equal(f.timers.size, 0);
  } finally { tools.dispose(); }
});

test("the preview reports a missing voice before playback starts", async () => {
  const f = await fixture(), tools = f.create();
  try {
    f.setVoices([]);
    const {result, approve} = requestSpeech(f, tools, {controls: "app"});
    const rejected = assert.rejects(result, /No local voice/);
    await approve();
    [...f.timers.values()].find(timer => timer.ms === 3000).fn();
    await rejected;
    assert.equal(tools.speechPlayback, "failed");
    assert.equal(f.utterances.length, 0);
  } finally { tools.dispose(); }
});

test("preview stops locally while authorization is pending and preserves replacement speech", async () => {
  const f = await fixture();
  let approveStop;
  const authorization = new Promise(resolve => { approveStop = resolve; });
  const tools = f.create(undefined, async ({method}) => {
    if (method === "speech.stop") await authorization;
    return {ok: true};
  });
  try {
    await startSpeech(f, tools);
    const stopped = tools.handle("speech.stop");
    assert.equal(f.cancellations(), 1);
    await startSpeech(f, tools);
    approveStop();
    assert.equal((await stopped).stopped, true);
    assert.equal(f.cancellations(), 1);
    assert.equal(tools.speechPlayback, "playing");
  } finally { tools.dispose(); }
});

test("developer preview advertises exactly its SDK subset", async () => {
  const { sdkMethods } = await import("../apps/web/src/lib/browser-app-contract.ts");
  const f = await fixture();
  vm.runInContext(await readFile(new URL("host.js", assets), "utf8"), f.context);
  await flush();
  const source = f.document.getElementById("app").contentWindow;
  const sent = [];
  source.postMessage = message => sent.push(message);
  f.emit("message", { source, data: { namespace: "cove-spike", type: "sdk-ready", documentId: "test" } });
  const context = sent.find(message => message.type === "host-context");
  assert.deepEqual([...context.value.methods].sort(), Object.keys(sdkMethods).filter(name => sdkMethods[name].preview).sort());
});
