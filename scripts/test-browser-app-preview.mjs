// Developer-preview acceptance uses temporary data and a separate headless
// Chrome profile. It never opens the user's browser or calls a real Provider.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { debugPort, debuggerSocket } from "./browser-test-transport.mjs";
import { answerModule, queryAnswer } from "./browser-app-wasm-fixture.mjs";
import { stopTestProcess } from "./test-process.mjs";

const temporary = await mkdtemp(path.join(os.tmpdir(), "cove-preview-review-"));
const appDirectory = path.join(temporary, "app");
await mkdir(appDirectory);
const binary = path.resolve(process.argv[2] ?? ".artifacts/coveapp-review");
const manifest = {
  format: "cove.browser-app/1", publisher: "preview-tests", app: "notes",
  name: "Preview Notes", version: "1.0.0", entry: "index.html",
  capabilities: ["chat.attach", "ai.generate", "files.open", "files.save", "speech.speak"],
  actions: [{ name: "notes.list", description: "Select saved notes", inputSchema: { type: "object", properties: {}, additionalProperties: false } }],
};
await writeFile(path.join(appDirectory, "manifest.json"), JSON.stringify(manifest));
await writeFile(path.join(appDirectory, "answer.wasm"), answerModule);
const html = `<!doctype html><html><head><script src="/cove-sdk.js"></script></head><body>
<h1>Preview v1</h1><p id="status">Loading</p><button id="ai">Generate</button><button id="local-ai">Generate local text</button><button id="attach">Attach</button>
<script>
window.loaded = (async () => {
  await cove.sql.migrate([[{sql:'CREATE TABLE notes(text TEXT)'}]]);
  ${queryAnswer}
  cove.actions.register('notes.list', async () => ({items:(await cove.sql.query('SELECT text FROM notes')).map(row=>({label:row.text,content:row.text}))}));
  document.getElementById('status').textContent='Ready';
})();
document.getElementById('attach').onclick=()=>cove.chat.addToDraft('App reference');
document.getElementById('ai').onclick=()=>cove.ai.generate('Test prompt').then(text=>document.getElementById('status').textContent=text).catch(error=>{
  window.modelErrorCode=error.code;
  document.getElementById('status').textContent=error.message;
});
document.getElementById('local-ai').onclick=async()=>{
  const status=document.getElementById('status');
  status.textContent='Waiting for local text';
  try { status.textContent=await cove.ai.generateLocal('Local preview prompt'); }
  catch(error) { window.modelErrorCode=error.code; status.textContent=error.message; }
};
</script></body></html>`;
await writeFile(path.join(appDirectory, "index.html"), html);
await writeFile(path.join(appDirectory, "second.html"), '<!doctype html><title>Second App page</title><script src="/cove-sdk.js"></script>');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(run, label) {
  const deadline = Date.now() + 20000;
  let last;
  while (Date.now() < deadline) {
    try { const value = await run(); if (value) return value; } catch (e) { last = e; }
    await pause(100);
  }
  throw new Error(label + ": " + (last?.message ?? "timed out"));
}
let chrome, service, socket, launch, seq = 0;
const pending = new Map(), checks = [];
function pass(name) { checks.push(name); console.log("PASS:", name); }
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(method + " timed out")); }, 12000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression, child) {
  const channel = child ?? socket;
  const run = child ? (method, params) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("App evaluation timed out")), 12000);
    child.addEventListener("message", ({data}) => {
      const result = JSON.parse(data); if (result.id !== 1) return;
      clearTimeout(timer); result.error ? reject(new Error(result.error.message)) : resolve(result.result);
    });
    channel.send(JSON.stringify({id:1,method,params}));
  }) : cdp;
  const value = await run("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text);
  return value.result.value;
}
let debugOrigin, chromePort;
async function app(expression) {
  const targets = await (await fetch(debugOrigin + "/json/list")).json();
  const target = targets.find(t => t.type === "iframe" && t.url.startsWith(launch.address + "/app-assets/"));
  if (!target) throw new Error("App not ready");
  const child = new WebSocket(debuggerSocket(target.webSocketDebuggerUrl, chromePort));
  await once(child, "open", { signal: AbortSignal.timeout(5000) });
  try { return await evaluate(expression, child); } finally { child.close(); }
}
async function start(simulate) {
  const descriptor = path.join(temporary, "launch.json");
  await rm(descriptor, {force:true});
  service = spawn(binary, ["dev", appDirectory, "--no-open", "--launch-file", descriptor, "--data-dir", path.join(temporary, "data"), ...(simulate ? ["--simulate"] : [])], { stdio: ["ignore", "pipe", "pipe"] });
  let output = "", errors = "";
  service.stdout.on("data", data => output += data);
  service.stderr.on("data", data => errors += data);
  launch = await until(async () => {
    if (service.exitCode !== null) throw new Error("Preview exited: " + errors);
    return JSON.parse(await readFile(descriptor, "utf8"));
  }, "private launch descriptor");
  await until(() => output.includes("Private launch descriptor:"), "preview diagnostics");
  assert.ok(!output.includes(new URLSearchParams(new URL(launch.url).hash.slice(1)).get("token")));
  await cdp("Page.navigate", {url:launch.url});
  await until(() => app("document.getElementById('status').textContent==='Ready'"), "App startup");
}
async function stop() {
  const forced = await stopTestProcess(service); service = undefined;
  if (forced) throw new Error("Developer preview exceeded its shutdown deadline");
}
try {
  const profile = path.join(temporary, "chrome");
  chrome = spawn(process.env.COVE_BROWSER_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], {stdio:"ignore"});
  chromePort = await until(async () => debugPort(await readFile(path.join(profile,"DevToolsActivePort"),"utf8")), "Chrome startup");
  debugOrigin = "http://127.0.0.1:" + chromePort;
  const target = (await (await fetch(debugOrigin + "/json/list")).json()).find(t => t.type === "page");
  socket = new WebSocket(debuggerSocket(target.webSocketDebuggerUrl, chromePort));
  await once(socket,"open",{signal:AbortSignal.timeout(5000)});
  socket.addEventListener("close", () => { for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error("Browser connection closed")); } pending.clear(); });
  socket.addEventListener("message",({data})=>{
    const message = JSON.parse(data), item = pending.get(message.id);
    if (!item) return; pending.delete(message.id); clearTimeout(item.timer);
    message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result);
  });
  await cdp("Page.enable");
  await start(false);
  pass("No-open launch descriptor starts preview without logging credentials");
  assert.equal(await app("window.wasmAnswer"), 42);
  pass("The packaged WebAssembly export round-trips through the SQLite SDK");
  for (const method of ["ai.generate", "ai.generateLocal"]) {
    assert.equal(await app(`cove.${method}('').catch(error => error.code)`), "invalid_arguments");
  }
  pass("Invalid prompts fail before the default preview checks model availability");
  await app("document.getElementById('local-ai').click()");
  await until(() => app("document.getElementById('status').textContent.includes('AI is disabled in this preview')"), "local generation disabled by default");
  assert.equal(await app("window.modelErrorCode"), "model_unavailable");
  assert.equal(await evaluate("document.getElementById('taskState').textContent"), "No model task in this session.");
  assert.equal(await evaluate("document.getElementById('review').open"), false);
  pass("Local generation refuses a preview without an endpoint or explicit simulation");
  await app("window.hostResult=undefined;cove.ui.confirm({title:'Host confirmation',message:'Confirm from preview'}).then(value=>window.hostResult=value);true");
  await until(()=>evaluate("[...document.querySelectorAll('dialog[open]')].some(dialog=>dialog.textContent.includes('Cove preview · Preview Notes'))"),"host confirmation");
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(button=>button.textContent==='Confirm').click()");
  await until(()=>app("window.hostResult?.confirmed===true"),"confirmation result");
  await app("window.hostResult=undefined;cove.files.open().then(value=>window.hostResult=value);true");
  await until(()=>evaluate("!!document.querySelector('dialog[open] input[type=file]')"),"preview text picker");
  const materialPath = path.join(temporary, "material.csv");
  const fileText = "\uFEFFid,note\r\n1,\u3053\u3093\u306b\u3061\u306f\r\n";
  const fileBytes = Buffer.from(fileText, "utf8");
  await writeFile(materialPath, fileBytes);
  const {root:fileRoot}=await cdp('DOM.getDocument');
  const {nodeId:fileInput}=await cdp('DOM.querySelector',{nodeId:fileRoot.nodeId,selector:'dialog[open] input[type=file]'});
  await cdp('DOM.setFileInputFiles',{nodeId:fileInput,files:[materialPath]});
  await until(() => app("window.hostResult?.name==='material.csv'"), "preview selected file");
  assert.equal(await app("window.hostResult.text"), fileText);
  await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:temporary});
  await app("cove.files.save({name:'exported.csv',text:window.hostResult.text}).then(value=>window.hostResult=value);true");
  await until(()=>evaluate("[...document.querySelectorAll('dialog[open] button')].some(button=>button.textContent==='Download file')"),"preview export review");
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(button=>button.textContent==='Download file').click()");
  await until(() => app("window.hostResult?.downloaded===true"), "preview download approval");
  await until(
    () => readFile(path.join(temporary, "exported.csv")).then(bytes => bytes.equals(fileBytes)).catch(() => false),
    "preview download matches imported CSV bytes",
  );
  await cdp('Browser.setDownloadBehavior',{behavior:'default'});
  pass("Host confirmation, explicit file selection and approved text download");
  await app("window.hostError='';cove.ui.confirm({title:'Cancelled request',message:'Cancel on page suspension'}).catch(error=>window.hostError=error.message);true");
  await until(()=>evaluate("!!document.querySelector('dialog[open]')"),"pending preview request");
  await evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));true");
  await until(()=>app("window.hostError.includes('cancelled')"),"preview suspension cancellation");
  assert.equal(await evaluate("!!document.querySelector('dialog[open]')"),false);
  await app("window.hostResult=undefined;cove.ui.confirm({title:'Restored request',message:'Only a new request should run'}).then(value=>window.hostResult=value);true");
  await until(()=>evaluate("!!document.querySelector('dialog[open]')"),"restored preview request");
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(button=>button.textContent==='Confirm').click()");
  await until(()=>app("window.hostResult?.confirmed===true"),"restored preview confirmation");
  pass("Cached-page lifecycle events cancel old preview requests and admit new requests");

  // Simulate delayed browser speech callbacks; this tests ownership and stop
  // controls, not voice availability, audible playback or language quality.
  await evaluate(`window.previewOriginalSpeech=Object.getOwnPropertyDescriptor(window,'speechSynthesis');
    window.previewPlaybacks=[];window.previewSpeechCancellations=0;
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
      getVoices:()=>[],speak:utterance=>window.previewPlaybacks.push({start:utterance.onstart,end:utterance.onend,error:utterance.onerror}),
      cancel:()=>window.previewSpeechCancellations++}});true`);
  // Native SpeechSynthesisUtterance.voice accepts only actual voice objects.
  // Use a test utterance alongside the simulated device voice.
  await evaluate(`window.previewOriginalUtterance=window.SpeechSynthesisUtterance;
    window.SpeechSynthesisUtterance=class {constructor(text){this.text=text}};
    speechSynthesis.getVoices=()=>[{localService:true,lang:'en-US'}];true`);
  try {
    async function startSpeech(index) {
      await app("window.hostResult=undefined;cove.speech.speak({text:'Simulated playback state test',language:'en-US'}).then(value=>window.hostResult=value);true");
      await until(()=>evaluate("[...document.querySelectorAll('dialog[open] button')].some(button=>button.textContent==='Start reading')"),"preview speech review");
      await evaluate("[...document.querySelectorAll('dialog[open] button')].find(button=>button.textContent==='Start reading').click()");
      await until(()=>evaluate(`window.previewPlaybacks.length===${index + 1}`),"queued preview speech");
      assert.equal(await app("window.hostResult===undefined"),true);
      await evaluate(`window.previewPlaybacks[${index}].start();true`);
      await until(()=>app("window.hostResult?.started===true"),"simulated preview playback");
    }
    await startSpeech(0);
    await app("cove.speech.stop()");
    await startSpeech(1);
    await evaluate("window.previewPlaybacks[0].error();window.previewPlaybacks[0].end();true");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent==='Stop App reading').hidden"),false);
    assert.equal(await evaluate("window.previewSpeechCancellations"),1);
    await evaluate("document.getElementById('status').textContent='SIMULATED speech lifecycle: late callbacks did not hide the current Stop control.'");
    await mkdir(".artifacts/browser-preview-review",{recursive:true});
    const speechScreen=await cdp("Page.captureScreenshot",{format:"png",captureBeyondViewport:true});
    await writeFile(".artifacts/browser-preview-review/simulated-speech-lifecycle.png",Buffer.from(speechScreen.data,"base64"));
    await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent==='Stop App reading').click()");
    assert.equal(await evaluate("window.previewSpeechCancellations"),2);
    pass("Simulated delayed speech callbacks preserve the new playback stop control");

    await startSpeech(2);
    await app("cove.ui.confirm({title:'Old document',message:'Cancel on navigation'}).catch(()=>{});true");
    await until(() => evaluate("document.querySelector('dialog[open]')?.textContent.includes('Old document')"), "old document confirmation");
    const appGeneration = await evaluate("generation");
    await app("setTimeout(()=>location.assign('second.html'),0);true");
    await until(() => app("location.pathname.endsWith('/second.html')&&document.readyState==='complete'"), "second App document");
    await until(() => evaluate("!document.querySelector('dialog[open]')&&window.previewSpeechCancellations===3"), "iframe navigation cleanup");
    assert.equal(await evaluate("generation"), appGeneration);
    await app("cove.ready.then(()=>cove.ui.confirm({title:'New document',message:'Confirm from the new page'})).then(value=>window.hostResult=value);true");
    await until(() => evaluate("document.querySelector('dialog[open]')?.textContent.includes('New document')"), "new document confirmation");
    await evaluate("[...document.querySelectorAll('dialog[open] button')].find(button=>button.textContent==='Confirm').click()");
    await until(() => app("window.hostResult?.confirmed===true"), "new document confirmation result");
    await app("setTimeout(()=>location.assign('index.html'),0);true");
    await until(() => app("document.getElementById('status')?.textContent==='Ready'"), "return to original App page");
    pass("App iframe navigation cancels pending review and playback and admits new requests");
  } finally {
    await evaluate(`if(window.previewOriginalSpeech)Object.defineProperty(window,'speechSynthesis',window.previewOriginalSpeech);else delete window.speechSynthesis;
      window.SpeechSynthesisUtterance=window.previewOriginalUtterance;
      delete window.previewOriginalSpeech;delete window.previewOriginalUtterance;delete window.previewPlaybacks;delete window.previewSpeechCancellations;true`);
  }
  await app("document.getElementById('ai').click()");
  await until(()=>app("document.getElementById('status').textContent.includes('AI is disabled')"), "disabled AI feedback");
  assert.equal(await evaluate("document.getElementById('review').open"),false);
  assert.equal(await app("window.modelErrorCode"), "model_unavailable");
  pass("Disabled AI fails before showing model review");
  await app("cove.sql.execute('INSERT INTO notes VALUES(?)',['Saved note'])");
  await app("document.getElementById('attach').click()");
  await until(()=>evaluate("document.getElementById('draft').value.includes('App reference')"),"simulated draft");
  await until(()=>evaluate("!document.getElementById('runAction').disabled"),"action registration");
  await evaluate("document.getElementById('runAction').click()");
  await until(()=>evaluate("document.getElementById('actionResult').textContent.includes('Saved note')"),"manual action result");
  await evaluate("document.querySelector('#actionResult [role=checkbox]').click();document.querySelector('#actionResult > button').click()");
  assert.ok(await evaluate("document.getElementById('draft').value.includes('Saved note')"));
  pass("Real action handlers, bounded results and simulated Chat references work");
  await evaluate("document.getElementById('theme').click();document.querySelector('[role=option][value=dark]').click()");
  await until(()=>app("document.documentElement.dataset.coveTheme==='dark'&&getComputedStyle(document.documentElement).getPropertyValue('--cove-surface')==='#252a28'"),"theme tokens");
  await evaluate("document.getElementById('width').click();document.querySelector('[role=option][value=narrow]').click()");
  assert.equal(await evaluate("document.getElementById('viewport').getBoundingClientRect().width"),390);
  pass("Theme tokens and 390-pixel preview control work");
  await evaluate("document.getElementById('recovery').click()");
  assert.equal(await evaluate("document.getElementById('taskState').hidden"), false);
  await evaluate("document.getElementById('recovery').click()");
  assert.equal(await evaluate("document.getElementById('taskState').hidden"), true);
  await evaluate("document.getElementById('restore').click()");
  assert.ok(await evaluate("document.querySelector('#restoreReview[open] button[value=cancel]') === document.activeElement"));
  await evaluate("document.activeElement.click()");
  await until(() => evaluate("!document.getElementById('restoreReview').open"), "cancel restore");
  pass("Task recovery uses the disclosure and restore defaults to cancellation");
  const before = await evaluate("generation");
  await writeFile(path.join(appDirectory,"index.html"),html.replace("Preview v1","Preview v2"));
  await until(()=>app("document.querySelector('h1').textContent==='Preview v2'&&document.getElementById('status').textContent==='Ready'"),"automatic source reload");
  assert.ok(await evaluate("generation") > before);
  assert.equal((await app("cove.sql.query('SELECT * FROM notes')"))[0].text,"Saved note");
  pass("Source edit reloads actual HTML and keeps SQLite data");
  await writeFile(path.join(appDirectory,"manifest.json"),"{");
  await until(()=>evaluate("document.getElementById('status').textContent.includes('Source reload failed')"),"invalid source feedback");
  assert.equal(await app("document.querySelector('h1').textContent"),"Preview v2");
  await writeFile(path.join(appDirectory,"manifest.json"),JSON.stringify(manifest));
  await until(()=>evaluate("document.getElementById('status').textContent==='Source is valid again. Preview data retained.'"),"source repair feedback");
  pass("Invalid intermediate edits preserve the last valid preview and clear after repair");
  await stop();
  await writeFile(path.join(appDirectory, "manifest.json"), JSON.stringify({...manifest, capabilities: []}));
  for (const simulate of [false, true]) {
    await start(simulate);
    for (const method of ["ai.generate", "ai.generateLocal", "chat.addToDraft"]) {
      assert.equal(await app(`cove.${method}('Test').catch(error => error.code)`), "permission_denied");
    }
    assert.equal(await evaluate("document.getElementById('review').open"), false);
    assert.equal(await evaluate("document.getElementById('taskState').textContent"), "No model task in this session.");
    await stop();
  }
  pass("Missing model and draft capabilities return permission errors before review or execution");
  await writeFile(path.join(appDirectory, "manifest.json"), JSON.stringify(manifest));
  await start(true);
  assert.equal(await app("cove.ai.generateLocal('').catch(error => error.code)"), "invalid_arguments");
  await app("document.getElementById('ai').click()");
  await until(()=>evaluate("document.getElementById('review').open"),"simulation review");
  await app("cove.ai.cancel()");
  await until(()=>evaluate("!document.getElementById('review').open"),"cancel pending review");
  await until(()=>app("document.getElementById('status').textContent.includes('cancelled before admission')"),"cancel outcome");
  assert.equal(await evaluate("document.getElementById('taskState').textContent"),"No model task in this session.");
  assert.equal(await app("window.modelErrorCode"), "cancelled");
  pass("SDK cancellation closes pending review without admitting AI work");
  await app("document.getElementById('ai').click()");
  await until(()=>evaluate("document.getElementById('review').open"),"second simulation review");
  const approvalPoint = await evaluate(`(() => {
    const button = document.querySelector("#review[open] button[value=approve]");
    const {x, y, width, height} = button.getBoundingClientRect();
    return {x: x + width / 2, y: y + height / 2};
  })()`);
  await cdp("Input.dispatchMouseEvent", {type: "mousePressed", ...approvalPoint, button: "left", clickCount: 1});
  await cdp("Input.dispatchMouseEvent", {type: "mouseReleased", ...approvalPoint, button: "left", clickCount: 1});
  await until(()=>evaluate("!review.open && review.returnValue === 'approve'"),"simulation approval");
  await until(async () => {
    const appStatus = await app("document.getElementById('status').textContent");
    if (appStatus.includes("SIMULATED RESPONSE")) return true;
    const taskStatus = await evaluate("document.getElementById('taskState').textContent");
    throw new Error(JSON.stringify({appStatus, taskStatus}));
  }, "simulation completion");
  pass("Explicit simulation still executes the model task lifecycle");
  assert.match(await evaluate("document.getElementById('model').textContent"), /SIMULATED OUTPUT/);
  await app("document.getElementById('local-ai').click()");
  await until(async () => {
    const appStatus = await app("document.getElementById('status').textContent");
    if (appStatus.includes("SIMULATED RESPONSE")) return true;
    const taskStatus = await evaluate("document.getElementById('taskState').textContent");
    throw new Error(JSON.stringify({appStatus, taskStatus}));
  }, "local simulation without prompt review");
  assert.equal(await evaluate("document.getElementById('review').open"), false);
  assert.equal(await evaluate("document.getElementById('taskState').textContent.startsWith('completed')"), true);
  pass("Local generation runs with explicitly labeled simulation and no prompt review");
  await mkdir(".artifacts/browser-preview-review",{recursive:true});
  const screenshot = await cdp("Page.captureScreenshot",{format:"png",captureBeyondViewport:true});
  await writeFile(".artifacts/browser-preview-review/developer-preview.png",Buffer.from(screenshot.data,"base64"));
  await writeFile(".artifacts/browser-preview-review/results.json",JSON.stringify({checks,model:"simulation only"},null,2));
  console.log(`${checks.length} preview checks passed.`);
} finally {
  socket?.close();
  const results = await Promise.allSettled([stopTestProcess(service), stopTestProcess(chrome)]);
  const failure = results.find(result => result.status === "rejected");
  if (failure) throw failure.reason;
  // Chrome helpers on Linux can finish writing the profile after the parent exits.
  await rm(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  if (results.some(result => result.value)) throw new Error("Preview cleanup required forced process termination");
}
