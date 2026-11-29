import { debugPort, debuggerSocket } from "./browser-test-transport.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const appDir = process.env.COVE_SPIKE_APP_DIR ?? path.resolve(root, "../coveweb/mini-apps/browser-examples/pocket-tarot");
const binary = path.join(root, ".artifacts/runtime-spike/coveapp-spike");
const endpoint = process.env.COVE_SPIKE_MODEL_ENDPOINT;
const evidence = path.join(root, ".artifacts/runtime-spike", endpoint ? "real-model" : "simulation");
await mkdir(evidence, { recursive: true });
const temporary = await mkdtemp(path.join(os.tmpdir(), "cove-browser-runtime-"));
let service, chrome, socket, diagnose;
const checks = [];
function check(name) { checks.push(name); console.log("PASS:", name); }
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let outbound = 0;
const outboundProbe = http.createServer((_, response) => { outbound++; response.end("probe"); });
await new Promise(resolve => outboundProbe.listen(0, "127.0.0.1", resolve));
const probeURL = "http://127.0.0.1:" + outboundProbe.address().port + "/outside";

async function until(run, label, milliseconds = 20000) {
  const deadline = Date.now() + milliseconds;
  let last;
  while (Date.now() < deadline) { try { const result = await run(); if (result) return result; } catch (error) { last = error; } await pause(100); }
  throw new Error(label + (last ? ": " + last.message : " timed out"));
}

async function startService(previousURL) {
  const launchFile = path.join(temporary, "launch.json");
  const args = ["--app-dir", appDir, "--data-dir", path.join(temporary, "data"), "--launch-file", launchFile, "--no-open"];
  if (endpoint) { args.push("--model-endpoint", endpoint); if (process.env.COVE_SPIKE_MODEL_ID) args.push("--model-id", process.env.COVE_SPIKE_MODEL_ID); }
  else args.push("--simulate");
  service = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
  let diagnostic = ""; service.stderr.on("data", chunk => { diagnostic += chunk; });
  return until(async () => {
    if (service.exitCode !== null) throw new Error("Preview exited: " + diagnostic);
    const descriptor = JSON.parse(await readFile(launchFile, "utf8"));
    return descriptor.url !== previousURL && descriptor;
  }, "preview startup");
}

try {
  let launch = await startService();
  const profile = path.join(temporary, "chrome");
  await mkdir(profile);
  chrome = spawn(process.env.COVE_BROWSER_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-background-networking", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
  const port = await until(async () => debugPort(await readFile(path.join(profile, "DevToolsActivePort"), "utf8")), "Chrome startup");
  const targets = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  const target = targets.find(value => value.type === "page");
  socket = new WebSocket(debuggerSocket(target.webSocketDebuggerUrl, port)); await once(socket, "open", { signal: AbortSignal.timeout(5000) });
  let sequence = 0; const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) { const request = pending.get(message.id); pending.delete(message.id); if (request) { clearTimeout(request.timer); message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result); } }
    if (message.method === "Page.javascriptDialogOpening") void cdp("Page.handleJavaScriptDialog", { accept: true });
  });
  function cdp(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => { const id = ++sequence; const timer = setTimeout(() => { pending.delete(id); reject(new Error("Browser command timed out: " + method)); }, 12000); pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params, sessionId })); });
  }
  async function evaluate(expression, context) {
    const result = await cdp("Runtime.evaluate", { expression, contextId: context?.id, returnByValue: true, awaitPromise: true }, context?.sessionId);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  async function app(expression) {
    const targets = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    const target = targets.find(value => value.type === "iframe" && value.url.startsWith(launch.address + "/app-assets/"));
    if (!target) throw new Error("App target not ready");
    const child = new WebSocket(debuggerSocket(target.webSocketDebuggerUrl, port));
    try {
      await once(child, "open", { signal: AbortSignal.timeout(5000) });
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { child.close(); reject(new Error("App browser command timed out")); }, 12000);
        child.addEventListener("message", ({ data }) => {
          const message = JSON.parse(data); if (message.id !== 1) return;
          clearTimeout(timer);
          if (message.error) reject(new Error(message.error.message));
          else if (message.result.exceptionDetails) reject(new Error(message.result.exceptionDetails.exception?.description ?? message.result.exceptionDetails.text));
          else resolve(message.result.result.value);
        });
        child.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }));
      });
    } finally { child.close(); }
  }
  async function ready() { await until(() => app("document.getElementById('status')?.textContent === 'Your journal is ready.'"), "App migration/module loading"); }
  diagnose = async () => {
    console.error("Host:", JSON.stringify(await evaluate("document.getElementById('status')?.textContent").catch(error => error.message)));
    console.error("App:", JSON.stringify(await app("document.getElementById('status')?.textContent").catch(error => error.message)));
  };
  async function snapshot(name) { const metrics = await cdp("Page.getLayoutMetrics"); const shot = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: metrics.cssContentSize.width, height: metrics.cssContentSize.height, scale: 1 } }); await writeFile(path.join(evidence, name + ".png"), Buffer.from(shot.data, "base64")); }
  await cdp("Page.enable"); await cdp("Runtime.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false });
  await cdp("Page.navigate", { url: launch.url }); await ready();
  check("Packaged module, SDK and atomic startup migration");
  const isolation = await app(`(() => { let parentDenied=false,storageDenied=false,domDenied=false; try{void parent.sessionStorage.length}catch{parentDenied=true} try{void sessionStorage.length}catch{storageDenied=true} try{void parent.document.body}catch{domDenied=true} return {parentDenied,storageDenied,domDenied}; })()`);
  assert.equal(isolation.parentDenied, true); assert.equal(isolation.storageDenied, true); assert.equal(isolation.domDenied, true);
  check("Opaque-origin parent/sessionStorage isolation");
  assert.equal(await app(`(()=>{const button=document.createElement('button');button.setAttribute('onclick','window.__inlineProbe=true');button.setAttribute('style','color:rgb(1,2,3)');document.body.append(button);button.click();const valid=window.__inlineProbe&&getComputedStyle(button).color==='rgb(1, 2, 3)';button.remove();return valid})()`), true);
  check("Inline event handlers and styles work under the response CSP");
  await app("document.getElementById('question').value='What should I focus on for a new creative project?'; document.getElementById('question').dispatchEvent(new Event('input')); document.getElementById('draw').click()");
  const draws = await app("(()=>{const original=Math.random;let calls=0;Math.random=()=>{calls++;return original()};document.getElementById('draw').click();const first=calls;document.getElementById('draw').click();Math.random=original;return {first,second:calls-first}})()");
  assert.ok(draws.first>0 && draws.second>0);
  check("Each new draw uses fresh application-side randomness");
  const spread = await app("[...document.querySelectorAll('.card-front img')].map(image=>image.getAttribute('src'))");
  assert.equal(new Set(spread).size, 3);
  await app("document.querySelector('.card').click()");
  assert.deepEqual(await app("[...document.querySelectorAll('.card')].map(card=>card.getAttribute('aria-pressed'))"), ["true", "false", "false"]);
  await app("document.querySelectorAll('.card')[1].click();document.querySelectorAll('.card')[2].click()");
  await until(() => app("[...document.querySelectorAll('.card-front img')].every(image=>image.complete&&image.naturalWidth>0)"), "card image loading");
  const layout = await app("[...document.querySelectorAll('.card')].map(card=>({x:card.getBoundingClientRect().x,y:card.getBoundingClientRect().y}))");
  assert.equal(new Set(layout.map(card => Math.round(card.y))).size, 1);
  await pause(700); await snapshot("01-cards");
  check("Three distinct cards, horizontal layout and independent flips");
  await app("document.getElementById('interpret').click()");
  await until(() => evaluate("document.getElementById('review').open"), "trusted model review");
  await evaluate("document.querySelector('#review button[value=approve]').click()");
  await until(() => app("!document.getElementById('save').disabled"), "model completion", 180000);
  const reading = await app("document.getElementById('interpretationText').textContent");
  const taskID = await evaluate("sessionStorage.getItem('cove.preview-last-task')");
  assert.ok(reading.length > 10);
  assert.equal(reading.includes("SIMULATED RESPONSE"), !endpoint);
  await app("document.getElementById('save').click()");
  await until(() => app("document.querySelectorAll('.history-item').length===1"), "journal save");
  const appHeight = await app("document.documentElement.scrollHeight");
  await evaluate(`document.getElementById('app').style.height=${JSON.stringify(String(appHeight) + "px")}`);
  await snapshot("02-reading-saved");
  check(endpoint ? "Real local model through Chat task lifecycle and trusted per-call review" : "Labelled simulation through Chat task lifecycle");
  await evaluate("document.getElementById('reload').click()"); await ready();
  await app("document.querySelector('.history-item').click()");
  assert.equal(await app("document.getElementById('interpretationText').textContent"), reading);
  assert.deepEqual(await app("[...document.querySelectorAll('.card-front img')].map(image=>image.getAttribute('src'))"), spread);
  check("Frame replacement retains exact saved card order and interpretation");
  await evaluate("window.postMessage({namespace:'cove-spike',type:'request',id:'forged-parent-message',method:'sql.execute',params:{statement:{sql:'DELETE FROM readings'}}},'*')");
  await pause(100);
  assert.equal((await app("cove.sql.query('SELECT id FROM readings')")).length, 1);
  check("Forged parent-window bridge message is ignored");
  await evaluate("document.getElementById('backup').click()");
  await until(() => evaluate("document.getElementById('status').textContent==='Backup saved.'"), "consistent backup");
  await app("document.getElementById('interpret').click()");
  await until(() => evaluate("document.getElementById('review').open"), "second trusted model review");
  await evaluate("document.querySelector('#review button[value=approve]').click()");
  const survivingTaskID = await until(async () => { const id = await evaluate("sessionStorage.getItem('cove.preview-last-task')"); return id && id !== taskID && id; }, "task admission before restore");
  await app("cove.sql.execute('DELETE FROM readings')");
  await evaluate("document.getElementById('restore').click()");
  await until(() => evaluate("document.getElementById('status').textContent==='Backup restored.' && !document.getElementById('restore').disabled"), "restore completion");
  await ready();
  assert.equal(await app("document.querySelectorAll('.history-item').length"), 1);
  const stale = await evaluate(`(async()=>{const s=JSON.parse(sessionStorage.getItem('cove.browser-preview'));const r=await fetch('/api/rpc',{method:'POST',headers:{'Content-Type':'application/json','X-Cove-Session-Token':s.token,'X-Cove-CSRF-Token':s.csrf},body:JSON.stringify({generation:1,method:'sql.query',statement:{sql:'SELECT 1'}})});return r.status})()`);
  assert.equal(stale, 409); check("Backup/restore and stale-generation rejection");
  const survivingTask = await until(async () => { const task = await evaluate(`api('/api/task?id='+${JSON.stringify(survivingTaskID)})`); return task.state !== 'running' && task; }, "model completion after restore", 180000);
  assert.equal(survivingTask.state, 'completed', 'Restore discarded admitted model work');
  assert.ok(survivingTask.result.length > 0);
  check("Database restore keeps independently admitted model results");

  assert.equal(await app(`fetch(${JSON.stringify(probeURL)}).then(()=>false,()=>true)`), true);
  assert.equal(await app(`new Promise(resolve=>{const image=new Image();image.onload=()=>resolve(false);image.onerror=()=>resolve(true);image.src=${JSON.stringify(probeURL)};})`), true);
  await pause(100); assert.equal(outbound, 0);
  check("CSP blocks Fetch and external image egress");
  await app(`location.href=${JSON.stringify(probeURL)}`).catch(() => {});
  await pause(500); assert.equal(outbound, 0); check("Parent frame-src blocks external frame navigation");
  await evaluate("document.getElementById('reload').click()"); await ready();
  await cdp("Emulation.setDeviceMetricsOverride", { width: 480, height: 1100, deviceScaleFactor: 1, mobile: true });
  assert.equal(await app("document.documentElement.scrollWidth<=document.documentElement.clientWidth"), true);
  await snapshot("03-mobile"); check("Narrow viewport has no horizontal overflow");
  service.kill("SIGTERM"); await once(service, "exit");
  launch = await startService(launch.url);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false });
  await cdp("Page.navigate", { url: launch.url }); await ready();
  assert.equal(await app("document.querySelectorAll('.history-item').length"), 1);
  await app("document.querySelector('.history-item').click()");
  assert.equal(await app("document.getElementById('interpretationText').textContent"), reading);
  check("Process restart preserves instance SQLite and saved reading");
  const retained = await evaluate(`api('/api/task?id='+${JSON.stringify(taskID)})`);
  assert.equal(retained.result, reading);
  check("Host-owned model result survives frame closure and process restart");
  const entry = await evaluate("document.getElementById('app').getAttribute('src')");
  await cdp("Page.navigate", { url: launch.address + entry });
  await until(() => evaluate("(()=>{try{void sessionStorage.length;return false}catch{return window.top===window}})()"), "direct document sandbox");
  check("Direct top-level App document cannot access origin sessionStorage");
  const report = { model: endpoint ? "real local compatible endpoint" : "simulation only", checks, screenshots: ["01-cards.png", "02-reading-saved.png", "03-mobile.png"] };
  await writeFile(path.join(evidence, "results.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  if (diagnose) await diagnose();
  throw error;
} finally {
  socket?.close(); service?.kill("SIGTERM"); chrome?.kill("SIGTERM");
  outboundProbe.close();
  await pause(400);
  await rm(temporary, { recursive: true, force: true });
}
