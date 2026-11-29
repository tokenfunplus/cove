// Acceptance for an independently authored public-kit App. Build the normal
// service first; supply the author outputs under .artifacts/browser-author/author.
import { fileURLToPath } from "node:url";
import http from "node:http";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFile, writeFile, mkdtemp, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const artifact = path.join(root, ".artifacts/browser-author");
const webOrigin = new URL(
  process.env.COVEWEB_APP_AUTHOR_URL ?? "http://127.0.0.1:54678",
).origin;
await mkdir(artifact, { recursive: true });
const temporary = await mkdtemp(path.join(os.tmpdir(), "cove-author-chrome-"));
const chrome = spawn(
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  [
    "--headless=new",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    "--user-data-dir=" + temporary,
    "about:blank",
  ],
  { stdio: "ignore" },
);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, milliseconds = 20000) {
  const deadline = Date.now() + milliseconds;
  let last;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await pause(100);
  }
  throw new Error(label + ": " + last?.message);
}

const port = await until(
  async () =>
    (await readFile(path.join(temporary, "DevToolsActivePort"), "utf8")).split(
      "\n",
    )[0],
  "Chrome",
);
const targets = async () =>
  (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
const target = (await targets()).find((t) => t.type === "page");
const socket = new WebSocket(target.webSocketDebuggerUrl);
await once(socket, "open");
let seq = 0;
const pending = new Map();
let appRPCs = 0,
  dialogCount = 0;
socket.addEventListener("message", ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) {
    const item = pending.get(message.id);
    if (item) {
      pending.delete(message.id);
      message.error
        ? item.reject(new Error(message.error.message))
        : item.resolve(message.result);
    }
  }
  if (
    message.method === "Network.requestWillBeSent" &&
    message.params.request.url.includes("/rpc")
  )
    appRPCs++;
  if (message.method === "Page.javascriptDialogOpening") dialogCount++;
  if (message.method === "Page.javascriptDialogOpening")
    void cdp("Page.handleJavaScriptDialog", { accept: true });
});
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const value = await cdp("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  });
  if (value.exceptionDetails)
    throw new Error(
      value.exceptionDetails.exception?.description ??
        value.exceptionDetails.text,
    );
  return value.result.value;
}
async function app(expression) {
  const container = await evaluate(
    "document.querySelector('.browser-app-frame>iframe')?.getAttribute('src')",
  );
  const release = container?.split("/")[2];
  const target = (await targets()).find(
    (t) =>
      t.type === "iframe" &&
      release &&
      t.url.includes("/browser-app-assets/" + release + "/"),
  );
  if (!target) throw new Error("App not ready");
  const child = new WebSocket(target.webSocketDebuggerUrl);
  await once(child, "open");
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("App timeout")), 12000);
      child.addEventListener("message", ({ data }) => {
        const value = JSON.parse(data);
        if (value.id !== 1) return;
        clearTimeout(timer);
        if (value.result?.exceptionDetails)
          reject(
            new Error(
              value.result.exceptionDetails.exception?.description ??
                "App error",
            ),
          );
        else if (value.error) reject(new Error(value.error.message));
        else resolve(value.result.result.value);
      });
      child.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: { expression, returnByValue: true, awaitPromise: true },
        }),
      );
    });
  } finally {
    child.close();
  }
}
async function screenshot(name) {
  const image = await cdp("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  await writeFile(
    path.join(artifact, name + ".png"),
    Buffer.from(image.data, "base64"),
  );
}
async function click(text) {
  return evaluate(
    `(()=>{const target=[...document.querySelectorAll('button')].find(button=>button.textContent.trim()===${JSON.stringify(text)});if(!target)throw new Error('Button missing: '+${JSON.stringify(text)});target.click();return true})()`,
  );
}
async function upload(file) {
  const doc = await cdp("DOM.getDocument");
  const node = await cdp("DOM.querySelector", {
    nodeId: doc.root.nodeId,
    selector: "input[type=file][accept]",
  });
  await cdp("DOM.setFileInputFiles", { nodeId: node.nodeId, files: [file] });
}
const model = http.createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/v1/models") {
    res.end(
      JSON.stringify({ data: [{ id: "ui-test-model", object: "model" }] }),
    );
  } else {
    res.statusCode = 404;
    res.end("{}");
  }
});
await new Promise((resolve) => model.listen(0, "127.0.0.1", resolve));
const checks = [];
const modelQualityNotes = [];
function pass(name) {
  checks.push(name);
  console.log("PASS", name);
}
let service;
try {
  await cdp("Page.enable");
  await cdp("Network.enable");
  await cdp("Browser.grantPermissions", {
    origin: webOrigin,
    permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
  });
  await cdp("Page.navigate", { url: webOrigin + "/build" });
  await until(
    () =>
      evaluate(
        `document.getElementById('build-app-prompt')?.textContent.includes(${JSON.stringify(webOrigin)})`,
      ),
    "preview-origin prompt",
  );
  await cdp("Page.bringToFront");
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await click("Copy prompt");
  await until(
    () => evaluate(`document.body.innerText.includes('Prompt copied')`),
    "clipboard write",
  );
  const copied = await evaluate("navigator.clipboard.readText()");
  assert.ok(
    copied.includes(webOrigin + "/docs/prompts/build-your-first-app.md"),
  );
  const guideHref = await evaluate(
    "[...document.querySelectorAll('a')].find(link=>link.textContent.includes('Read the prompt guide')).href",
  );
  assert.equal(guideHref, webOrigin + "/docs/prompts/build-your-first-app.md");
  await screenshot("00-coveweb-copy-prompt");
  pass("CoveWeb Copy prompt uses the current deployment origin");
  service = spawn(
    process.env.COVE_APP_BINARY ?? path.join(artifact, "cove-local-service"),
    [
      "--port",
      "51921",
      "--control-token",
      crypto.randomUUID(),
      "--data-dir",
      path.join(temporary, "data"),
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  let readyText = "";
  service.stdout.on("data", (data) => (readyText += data));
  const fresh = await until(() => {
    try {
      return JSON.parse(readyText);
    } catch {
      return null;
    }
  }, "Service startup");
  await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const ready = fresh;
  const response = await fetch(
    ready.url +
      "/launch?token=" +
      encodeURIComponent(ready.launch_token) +
      "&intent=apps",
    { redirect: "manual" },
  );
  const location = response.headers.get("location");
  assert.equal(response.status, 303);
  const sessionToken = new URLSearchParams(location.split("#")[1]).get(
    "cove-session",
  );
  const headers = { "X-Cove-Session-Token": sessionToken };
  const session = await (
    await fetch(ready.url + "/api/session", { headers })
  ).json();
  const mutation = {
    ...headers,
    "X-Cove-CSRF-Token": session.csrf_token,
    Origin: ready.url,
    "Content-Type": "application/json",
  };
  const modelEndpoint =
    process.env.COVE_TEST_MODEL_ENDPOINT ??
    "http://127.0.0.1:" + model.address().port + "/v1";
  if (new URL(modelEndpoint).hostname !== "127.0.0.1")
    throw new Error("Use a numeric loopback acceptance model endpoint");
  const modelCatalog = await (await fetch(modelEndpoint + "/models")).json();
  const modelID = modelCatalog.data[0].id;
  const profileResponse = await fetch(ready.url + "/api/models", {
    method: "POST",
    headers: mutation,
    body: JSON.stringify({
      kind: "openai_compatible",
      name: process.env.COVE_TEST_MODEL_ENDPOINT
        ? "Local compatible acceptance"
        : "UI fixture (no inference)",
      endpoint: modelEndpoint,
      auth_method: "none",
    }),
  });
  assert.equal(profileResponse.status, 201);
  const profile = await profileResponse.json();
  await fetch(ready.url + "/api/settings", {
    method: "PATCH",
    headers: mutation,
    body: JSON.stringify({
      theme: "system",
      locale: "en",
      system_prompt: "",
      active_model_set: [{ provider_id: profile.id, model_id: modelID }],
    }),
  });
  await cdp("Page.navigate", { url: ready.url + location });
  await until(
    () =>
      evaluate(
        `document.body.textContent.includes('Tools that work your way.')`,
      ),
    "My apps",
  );
  pass("Normal Cove authenticated My apps surface");
  await screenshot("01-my-apps");
  const author = path.join(artifact, "author");
  await upload(author + "/focus-desk-1.0.0.coveapp");
  await until(
    () => evaluate(`document.body.textContent.includes('Optional access')`),
    "install review",
  );
  assert.equal(
    await evaluate(`document.querySelector('input[type=checkbox]').checked`),
    false,
  );
  await screenshot("02-review-install");
  pass("Package import and default-denied optional permissions");
  await evaluate(`document.querySelector('input[type=checkbox]').click()`);
  await click("Install app");
  await until(
    () => app(`document.getElementById('title')?.disabled===false`),
    "Focus Desk startup",
  );
  pass("Independent app installed in normal Cove");
  const beforeRPCs = appRPCs,
    beforeDialogs = dialogCount;
  for (const attack of [
    "{method:'sql.query',params:{method:'ai.generate',approved:true,generation:99}}",
    "{method:new String('ai.generate'),params:{approved:true,prompt:'blocked',id:'blocked-request'}}",
    "{method:'sql.query',params:{Generation:99,statement:{sql:'SELECT 1'}}}",
  ]) {
    const error = await app(
      `new Promise(resolve=>{const id=crypto.randomUUID();const listener=event=>{if(event.data?.namespace==='cove-spike'&&event.data.id===id){removeEventListener('message',listener);resolve(event.data.error)}};addEventListener('message',listener);parent.postMessage({namespace:'cove-spike',type:'request',id,...${attack}},'*')})`,
    );
    assert.match(error, /Unexpected|Unsupported/);
  }
  assert.equal(appRPCs, beforeRPCs);
  assert.equal(dialogCount, beforeDialogs);
  assert.equal(
    await app("cove.sql.query('SELECT 1 AS value').then(rows=>rows[0].value)"),
    1,
  );
  pass(
    "Reserved fields and boxed AI operation are rejected before HTTP or inference",
  );

  await app(
    `document.getElementById('title').value='Ship my first personal app';document.getElementById('add').click()`,
  );
  await until(
    () =>
      app(`document.body.textContent.includes('Ship my first personal app')`),
    "create task",
  );
  await app(
    `document.getElementById('note').value='Built with the public CoveWeb prompt.';document.getElementById('save-note').click()`,
  );
  await until(
    () =>
      app(
        `document.getElementById('notes').textContent.includes('Built with the public')`,
      ),
    "note",
  );
  await app(`document.getElementById('toggle').click()`);
  await until(
    () => app(`!document.getElementById('finish').disabled`),
    "timer elapsed",
  );
  await app(`document.getElementById('finish').click()`);
  await until(
    () =>
      app(
        `document.getElementById('weekly-summary').textContent.includes('1')`,
      ),
    "focus session",
  );
  await screenshot("03-app-in-use");
  pass("Task, reflection note and focus session saved");
  assert.equal(
    await app(
      `(()=>{try{void parent.sessionStorage.length;return false}catch{return true}})()`,
    ),
    true,
  );
  const isolation = await app(
    `(()=>{try{void sessionStorage.length;return false}catch{return true}})()`,
  );
  assert.equal(isolation, true);
  pass("Opaque App cannot read parent/session credentials");
  await click("← My apps");
  await until(
    () => evaluate(`!!document.querySelector('.browser-app-card')`),
    "installed card",
  );
  await screenshot("04-installed-app");
  await evaluate(`document.querySelector('.browser-app-card').click()`);
  await until(
    () =>
      app(`document.body.textContent.includes('Ship my first personal app')`),
    "reopen",
  );
  pass("Reopening preserves task and notes");
  await upload(author + "/focus-desk-1.1.0.coveapp");
  await until(
    () => evaluate(`document.body.textContent.includes('Back up & update')`),
    "update review",
  );
  assert.match(
    await evaluate(
      `document.querySelector('.browser-import-dialog select').selectedOptions[0].textContent`,
    ),
    /1.0.0.*1.1.0/,
  );
  await screenshot("05-review-update");
  await click("Back up & update");
  await until(
    () =>
      evaluate(
        "!document.querySelector('.browser-import-dialog') && document.querySelector('.browser-app-title small')?.textContent.includes('v1.1.0')",
      ),
    "host update activated",
  );
  await until(
    () =>
      app(
        `document.getElementById('title')?.disabled===false&&document.getElementById('label-filter')?.disabled===false&&document.body.textContent.includes('Ship my first personal app')`,
      ),
    "updated app",
  );
  await screenshot("06-updated-app");
  pass("1.1 update retains original task, note and session with new labels UI");

  await app(`document.getElementById('share').click()`);
  await until(
    () =>
      evaluate(
        `!!document.querySelector('textarea')&&document.querySelector('textarea').value.includes('Ship my first personal app')`,
      ),
    "App to Chat draft",
  );
  await screenshot("07-app-to-chat");
  pass("App-to-Chat reference is added to an unsent draft");
  await evaluate(
    `document.querySelector('button[aria-label="Tools"]').click()`,
  );
  await until(
    () => evaluate(`document.body.textContent.includes('Mini Apps')`),
    "Chat tools",
  );
  await click("Mini Apps");
  await until(
    () =>
      evaluate(`!!document.querySelector('.browser-picker .browser-app-card')`),
    "App picker",
  );
  await evaluate(
    `document.querySelector('.browser-picker .browser-app-card').click()`,
  );
  await until(
    () =>
      evaluate(
        `[...document.querySelectorAll('button')].some(button=>button.textContent==='Run action'&&!button.disabled)`,
      ),
    "registered actions",
  );
  await click("Run action");
  await until(
    () => evaluate(`!!document.querySelector('.browser-result')`),
    "read action results",
  );
  await evaluate(`document.querySelector('.browser-result input').click()`);
  await click("Add selected to draft");
  await until(
    () => evaluate(`!document.querySelector('.browser-picker')`),
    "attached read result",
  );
  pass("Manual Chat read action and selected result attachment");
  await evaluate(
    `document.querySelector('button[aria-label="Tools"]').click()`,
  );
  await click("Mini Apps");
  await until(
    () =>
      evaluate(`!!document.querySelector('.browser-picker .browser-app-card')`),
    "second picker",
  );
  await evaluate(
    `document.querySelector('.browser-picker .browser-app-card').click()`,
  );
  await until(
    () => evaluate(`!!document.querySelector('.browser-app-actions select')`),
    "actions form",
  );
  await evaluate(
    `(()=>{const select=document.querySelector('.browser-app-actions select');const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(select,'tasks.add');select.dispatchEvent(new Event('change',{bubbles:true}))})()`,
  );
  await until(
    () =>
      evaluate(
        `!!document.querySelector('.browser-app-actions input[aria-label=title]')`,
      ),
    "write form",
  );
  await evaluate(
    `(()=>{const input=document.querySelector('.browser-app-actions input[aria-label=title]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Added from Chat action');input.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
  await until(
    () =>
      evaluate(
        `[...document.querySelectorAll('button')].some(button=>button.textContent==='Run action'&&!button.disabled)`,
      ),
    "write action ready",
  );
  await click("Run action");
  await until(
    () => app(`document.body.textContent.includes('Added from Chat action')`),
    "write result visible",
  );
  await screenshot("08-chat-manual-action");
  pass(
    "Manual Chat write action updates the visible app without action chaining",
  );

  await click("Done");
  await cdp("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: temporary,
  });
  await evaluate(
    `history.pushState(null,"","/apps");window.dispatchEvent(new PopStateEvent("popstate"))`,
  );
  await until(
    () => evaluate(`!!document.querySelector('.browser-app-card')`),
    "return to apps",
  );
  await evaluate(`document.querySelector('.browser-app-card').click()`);
  await click("App settings");
  await click("Export database");
  await until(async () => {
    try {
      return (
        (await readFile(path.join(temporary, "focus-desk.sqlite"))).length > 100
      );
    } catch {
      return false;
    }
  }, "database export");
  pass("Consistent database export from App settings");
  await click("← My apps");
  const doc = await cdp("DOM.getDocument");
  const folderInput = await cdp("DOM.querySelector", {
    nodeId: doc.root.nodeId,
    selector: "input[webkitdirectory]",
  });
  await cdp("DOM.setFileInputFiles", {
    nodeId: folderInput.nodeId,
    files: [author + "/focus-desk-v2"],
  });
  await until(
    () => evaluate(`document.body.textContent.includes('Optional access')`),
    "folder import preview",
  );
  await evaluate(
    `(()=>{const select=document.querySelector('.browser-import-dialog select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'');select.dispatchEvent(new Event('change',{bubbles:true}))})()`,
  );
  await until(
    () =>
      evaluate(
        `!!document.querySelector('.browser-import-dialog input:not([type=checkbox])')`,
      ),
    "new copy name",
  );
  await evaluate(
    `(()=>{const input=document.querySelector('.browser-import-dialog input:not([type=checkbox])');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Focus Desk restored copy');input.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
  await click("Install app");
  await until(
    () => app(`document.getElementById('title')?.disabled===false`),
    "folder app startup",
  );
  assert.equal(
    await app(
      `document.body.textContent.includes('Ship my first personal app')`,
    ),
    false,
  );
  pass("Folder import creates an independent empty copy");
  await click("App settings");
  const restoreDoc = await cdp("DOM.getDocument");
  const restoreInput = await cdp("DOM.querySelector", {
    nodeId: restoreDoc.root.nodeId,
    selector: 'input[type=file][accept=".sqlite,.sqlite3,.db"]',
  });
  await cdp("DOM.setFileInputFiles", {
    nodeId: restoreInput.nodeId,
    files: [path.join(temporary, "focus-desk.sqlite")],
  });
  await until(
    () => evaluate(`!!document.querySelector('.browser-app-card')`),
    "database restore reload",
  );
  await evaluate(
    `(()=>{const card=[...document.querySelectorAll('.browser-app-card')].find(card=>card.textContent.includes('restored copy'));card.click()})()`,
  );
  await until(
    () => app(`document.body.textContent.includes('Added from Chat action')`),
    "restored data",
  );
  await screenshot("09-folder-and-database-restore");
  pass(
    "Database import retains exported content and reopens through a new generation",
  );
  await click("App settings");
  await click("Delete app copy");
  await until(
    () => evaluate(`document.querySelectorAll('.browser-app-card').length===1`),
    "delete restored copy",
  );
  pass("Deleting one copy preserves the original installed app");

  if (process.env.COVE_APP_REVIEW_BOOK_DIR) {
    const archive = path.join(temporary, "review-book.coveapp");
    const packed = spawnSync(
      process.env.COVE_APP_CLI ?? path.join(artifact, "coveapp"),
      ["pack", process.env.COVE_APP_REVIEW_BOOK_DIR, archive],
      { encoding: "utf8" },
    );
    assert.equal(packed.status, 0, packed.stderr);
    await upload(archive);
    await until(
      () => evaluate("document.body.textContent.includes('Optional access')"),
      "book install review",
    );
    await evaluate(
      "document.querySelectorAll('.browser-import-dialog input[type=checkbox]').forEach(input=>input.click())",
    );
    await click("Install app");
    await until(
      () =>
        app(
          "document.getElementById('status')?.textContent==='Your book is ready.'",
        ),
      "review book startup",
    );
    await app(
      "document.getElementById('tab-create').click();document.getElementById('question').value='What does neko mean?';document.getElementById('answer').value='Cat';document.getElementById('add').click()",
    );
    await until(
      () =>
        app(
          "document.getElementById('status').textContent==='Question saved.'",
        ),
      "manual study question",
    );
    await click("App settings");
    await evaluate(
      `(()=>{const select=document.querySelector('.browser-app-settings select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,${JSON.stringify(profile.id)});select.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelectorAll('.browser-app-settings select')[1]?.textContent.includes(${JSON.stringify(modelID)})`,
        ),
      "book model catalog",
    );
    await evaluate(
      `(()=>{const select=document.querySelectorAll('.browser-app-settings select')[1];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,${JSON.stringify(modelID)});select.dispatchEvent(new Event('change',{bubbles:true}));const label=[...document.querySelectorAll('.browser-app-settings label')].find(label=>label.textContent.includes('Allow external'));label.querySelector('input').click()})()`,
    );
    await click("Save settings");
    await until(
      () =>
        app(
          "document.getElementById('status')?.textContent==='Your book is ready.'",
        ),
      "configured book",
    );
    if (process.env.COVE_TEST_MODEL_ENDPOINT) {
      await app(
        "document.getElementById('tab-create').click();document.getElementById('material').value='neko means cat. inu means dog. mizu means water.';document.getElementById('generate').click()",
      );
      const generated = await until(
        () =>
          app(
            `(()=>{const count=document.querySelectorAll('#candidates article').length;const status=document.getElementById('status');return count ? {count} : status.classList.contains('error') ? {error:status.textContent} : null})()`,
          ),
        "real model candidates",
        150000,
      );
      assert.equal(
        generated.count,
        3,
        generated.error ?? "Expected three generated candidates",
      );
      assert.ok(dialogCount > beforeDialogs);
      console.log(
        "Real candidate preview:",
        await app(
          "[...document.querySelectorAll('#candidates article')].map(card=>({question:card.querySelectorAll('textarea')[0].value,answer:card.querySelectorAll('textarea')[1].value}))",
        ),
      );
      await screenshot("10-japanese-ai-candidates");
      // Explicit user edits provide known ground truth; model transport success
      // does not establish that every generated answer is correct.
      await app(
        "(()=>{const card=document.querySelector('#candidates article');card.querySelectorAll('textarea')[0].value='What does inu mean?';card.querySelectorAll('textarea')[1].value='Dog';card.querySelector('button').click()})()",
      );
      await until(
        () =>
          app("document.querySelectorAll('#candidates article').length===2"),
        "save edited candidate",
      );
      pass("Real local compatible AI candidates can be edited and saved");
    } else {
      await app(
        "document.getElementById('question').value='What does inu mean?';document.getElementById('answer').value='Dog';document.getElementById('add').click()",
      );
      await until(
        () =>
          app(
            "document.getElementById('status').textContent==='Question saved.'",
          ),
        "manual candidate without inference",
      );
    }
    await app("document.getElementById('tab-library').click()");
    await until(
      () => app("document.querySelectorAll('#questions article').length>0"),
      "question library",
    );
    await app(
      "(()=>{const card=[...document.querySelectorAll('#questions article')].find(card=>card.querySelector('textarea').value.includes('neko'));card.querySelector('textarea').value='What does neko mean? (edited)';card.querySelector('button').click()})()",
    );
    await until(
      () =>
        app("document.getElementById('status').textContent==='Edits saved.'"),
      "edit persisted",
    );
    await app(
      "document.getElementById('tab-review').click();document.querySelector('#practice button').click()",
    );
    await screenshot("11-japanese-review");
    await app(
      "[...document.querySelectorAll('#practice button')].find(button=>button.textContent==='Remembered').click()",
    );
    await until(
      () =>
        app(
          "document.getElementById('status').textContent.startsWith('Progress saved.')",
        ),
      "schedule progress",
    );
    const saved = await app(
      "cove.sql.query('SELECT question,due,reviews FROM questions WHERE reviews=1')",
    );
    assert.equal(saved.length, 1);
    assert.match(saved[0].question, /edited/);
    pass("Japanese questions support editing and App-owned review scheduling");
    // Return to a loaded book, then use its reference handoff with the existing
    // unsent global draft: no additional conversation or discard confirmation.
    await click("← My apps");
    await evaluate(
      "[...document.querySelectorAll('.browser-app-card')].find(card=>card.textContent.includes('Japanese Review Book')).click()",
    );
    await until(
      () =>
        app(
          "document.getElementById('status')?.textContent==='Your book is ready.'",
        ),
      "reopened book",
    );
    assert.equal(
      await app(
        "cove.sql.query('SELECT reviews FROM questions WHERE reviews=1').then(rows=>rows.length)",
      ),
      1,
    );
    await app(
      "document.getElementById('tab-create').click();document.getElementById('question').value='What does mizu mean?';document.getElementById('answer').value='Water';document.getElementById('add').click()",
    );
    await until(
      () =>
        app(
          "document.getElementById('status').textContent==='Question saved.'",
        ),
      "second due question",
    );
    await app(
      "document.getElementById('tab-review').click();document.querySelector('#practice button').click()",
    );
    const draftBefore = await evaluate(
      "document.querySelector('textarea')?.value",
    );
    assert.ok(
      draftBefore?.includes("Ship my first personal app"),
      "The preexisting Chat draft must still be mounted",
    );
    const dialogsBeforeHandoff = dialogCount;
    await app(
      "[...document.querySelectorAll('#practice button')].find(button=>button.textContent==='Add this question to Chat').click()",
    );
    await until(
      () =>
        evaluate(
          "!document.querySelector('.browser-apps-page')&&document.querySelector('textarea')?.value.includes('Answer:')",
        ),
      "book-to-existing-draft",
    );
    assert.equal(dialogCount, dialogsBeforeHandoff);
    assert.ok(
      (await evaluate("document.querySelector('textarea').value")).startsWith(
        draftBefore,
      ),
    );
    await screenshot("12-japanese-preserved-chat-draft");
    pass(
      "Standalone reference appends to the existing unsent global draft without discarding it",
    );
    await evaluate(
      "document.querySelector('button[aria-label=Tools]').click()",
    );
    await click("Mini Apps");
    await until(
      () =>
        evaluate(
          "!!document.querySelector('.browser-picker .browser-app-card')",
        ),
      "book Chat picker",
    );
    await evaluate(
      "[...document.querySelectorAll('.browser-picker .browser-app-card')].find(card=>card.textContent.includes('Japanese Review Book')).click()",
    );
    await until(
      () => evaluate("!!document.querySelector('.browser-app-actions select')"),
      "book actions",
    );
    await evaluate(
      "(()=>{const select=document.querySelector('.browser-app-actions select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'review.addQuestion');select.dispatchEvent(new Event('change',{bubbles:true}))})()",
    );
    await until(
      () =>
        evaluate(
          "!!document.querySelector('.browser-app-actions input[aria-label=question]')",
        ),
      "book write form",
    );
    await evaluate(
      "(()=>{for(const [name,value] of [['question','A question from Chat'],['answer','A saved answer']]){const input=document.querySelector('.browser-app-actions input[aria-label='+name+']');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}))}})()",
    );
    await until(
      () =>
        evaluate(
          "[...document.querySelectorAll('button')].some(button=>button.textContent==='Run action'&&!button.disabled)",
        ),
      "book write registered",
    );
    await click("Run action");
    await until(
      () =>
        app(
          "cove.sql.query('SELECT id FROM questions WHERE question=?',['A question from Chat']).then(rows=>rows.length===1)",
        ),
      "book Chat write saved",
    );
    await evaluate(
      "(()=>{const select=document.querySelector('.browser-app-actions select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'review.listDue');select.dispatchEvent(new Event('change',{bubbles:true}))})()",
    );
    await until(
      () =>
        evaluate(
          "[...document.querySelectorAll('.browser-app-actions button')].some(button=>button.textContent==='Run action'&&!button.disabled)",
        ),
      "due action ready after selection",
    );
    await click("Run action");
    await until(
      () => evaluate("document.querySelectorAll('.browser-result').length===3"),
      "three due questions",
    );
    await evaluate(
      "document.querySelectorAll('.browser-result input').forEach(input=>input.click())",
    );
    await screenshot("12-japanese-manual-actions");
    await click("Add selected to draft");
    await until(
      () => evaluate("!document.querySelector('.browser-picker')"),
      "due questions attached",
    );
    await screenshot("13-japanese-chat-read-write");
    pass(
      "Japanese Chat read selects three due questions; independent write persists a new question",
    );
  }
  if (process.env.COVE_APP_TAROT_DIR) {
    if (!process.env.COVE_TEST_MODEL_ENDPOINT)
      throw new Error("Tarot acceptance requires a real local model endpoint");
    await evaluate(
      `history.pushState(null,"","/apps");window.dispatchEvent(new PopStateEvent("popstate"))`,
    );
    await until(
      () => evaluate("!!document.querySelector('.browser-apps-page')"),
      "Tarot workspace",
    );
    const archive = path.join(temporary, "pocket-tarot.coveapp");
    const packed = spawnSync(
      process.env.COVE_APP_CLI ?? path.join(artifact, "coveapp"),
      ["pack", process.env.COVE_APP_TAROT_DIR, archive],
      { encoding: "utf8" },
    );
    assert.equal(packed.status, 0, packed.stderr);
    await upload(archive);
    await until(
      () => evaluate("!!document.querySelector('.browser-import-dialog')"),
      "Tarot review",
    );
    await evaluate(
      "document.querySelector('.browser-import-dialog input[type=checkbox]').click()",
    );
    await screenshot("14-tarot-install-review");
    await click("Install app");
    await until(
      () =>
        app(
          "document.getElementById('status')?.textContent==='Your journal is ready.'",
        ),
      "Tarot installed startup",
    );
    pass(
      "Tarot installs as an ordinary packaged browser App without host changes",
    );
    await click("App settings");
    await evaluate(
      `(()=>{const select=document.querySelector('.browser-app-settings select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,${JSON.stringify(profile.id)});select.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelectorAll('.browser-app-settings select')[1]?.textContent.includes(${JSON.stringify(modelID)})`,
        ),
      "Tarot model catalog",
    );
    await evaluate(
      `(()=>{const select=document.querySelectorAll('.browser-app-settings select')[1];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,${JSON.stringify(modelID)});select.dispatchEvent(new Event('change',{bubbles:true}));const label=[...document.querySelectorAll('.browser-app-settings label')].find(label=>label.textContent.includes('Allow external'));label.querySelector('input').click()})()`,
    );
    await click("Save settings");
    await until(
      () =>
        app(
          "document.getElementById('status')?.textContent==='Your journal is ready.'",
        ),
      "Tarot configured startup",
    );
    await app("document.getElementById('draw').click()");
    assert.equal(
      await app("document.querySelectorAll('.card.is-flipped').length"),
      0,
    );
    await app(
      "document.getElementById('question').value='\u5982\u4f55\u5f00\u59cb\u6211\u7684\u65b0\u521b\u4f5c\u9879\u76ee\uff1f'",
    );
    const draws = [];
    for (let attempt = 0; attempt < 8; attempt++) {
      const ids = await app(
        "document.getElementById('draw').click();[...document.querySelectorAll('.card-front img')].map(img=>img.getAttribute('src'))",
      );
      assert.equal(ids.length, 3);
      assert.equal(new Set(ids).size, 3);
      draws.push(ids.join(","));
    }
    assert.ok(
      new Set(draws).size > 1,
      "Repeated draws should not use a fixed deck order",
    );
    pass("Eight Tarot draws contain three unique cards and vary between draws");
    await app("document.querySelectorAll('.card')[0].click()");
    assert.equal(
      await app("document.querySelectorAll('.card.is-flipped').length"),
      1,
    );
    assert.equal(
      await app("document.getElementById('interpret').disabled"),
      true,
    );
    await screenshot("15-tarot-individual-flip");
    await app(
      "document.querySelectorAll('.card')[1].click();document.querySelectorAll('.card')[2].click()",
    );
    const layout = await app(
      "[...document.querySelectorAll('.card')].map(card=>({left:card.getBoundingClientRect().left,top:card.getBoundingClientRect().top}))",
    );
    assert.ok(
      layout[0].left < layout[1].left && layout[1].left < layout[2].left,
    );
    assert.ok(Math.abs(layout[0].top - layout[2].top) < 2);
    assert.equal(
      await app("document.getElementById('interpret').disabled"),
      false,
    );
    await screenshot("16-tarot-three-card-spread");
    pass(
      "Tarot owns a horizontal three-card layout and independent reveal state",
    );
    const dialogsBefore = dialogCount;
    await app("document.getElementById('interpret').click()");
    const outcome = await until(
      () =>
        app(
          "(()=>{const text=document.getElementById('interpretationText').textContent;const status=document.getElementById('status').textContent;return text?{text}:!document.getElementById('cancel').hidden?null:{error:status}})()",
        ),
      "real Tarot interpretation",
      150000,
    );
    assert.ok(outcome.text?.length > 40, outcome.error);
    assert.ok(
      dialogCount > dialogsBefore,
      "The compatible endpoint prompt must be reviewed by the host",
    );
    assert.equal(
      await app("document.getElementById('interpretation').hidden"),
      false,
    );
    if (!/[\u3400-\u9fff]/.test(outcome.text)) {
      const note =
        "The small local model did not answer the Chinese Tarot question in Chinese; language quality acceptance remains open.";
      modelQualityNotes.push(note);
      console.log("MODEL QUALITY LIMIT:", note);
    }
    await app(
      "document.getElementById('interpretation').scrollIntoView({block:'end'})",
    );
    await screenshot("17-tarot-real-model-reading");
    pass(
      "Tarot AI goes through host destination review and renders real local model output below the cards",
    );
    await app("document.getElementById('save').click()");
    await until(
      () =>
        app(
          "document.getElementById('status').textContent==='Saved to your journal on this Mac.'",
        ),
      "Tarot journal saved",
    );
    const saved = await app(
      "cove.sql.query('SELECT question,cards,interpretation FROM readings')",
    );
    assert.equal(saved.length, 1);
    assert.equal(saved[0].interpretation, outcome.text);
    assert.equal(JSON.parse(saved[0].cards).length, 3);
    await click("← My apps");
    await evaluate(
      "[...document.querySelectorAll('.browser-app-card')].find(card=>card.textContent.includes('Pocket Tarot')).click()",
    );
    await until(
      () => app("document.querySelectorAll('.history-item').length===1"),
      "Tarot reopened journal",
    );
    await app("document.querySelector('.history-item').click()");
    assert.equal(
      await app("document.getElementById('interpretationText').textContent"),
      outcome.text,
    );
    assert.equal(
      await app("document.querySelectorAll('.card.is-flipped').length"),
      3,
    );
    await app(
      "document.getElementById('interpretation').scrollIntoView({block:'end'})",
    );
    await screenshot("18-tarot-reopened-journal");
    pass(
      "Tarot saves its actual cards and interpretation to SQLite and reopens the complete reading",
    );
  }
  await writeFile(
    path.join(artifact, "demo-data.private.json"),
    JSON.stringify({ directory: path.join(temporary, "data") }),
  );
  await writeFile(
    path.join(artifact, "results.json"),
    JSON.stringify(
      {
        checks,
        normal_service: true,
        author_source: author,
        model_used: Boolean(process.env.COVE_TEST_MODEL_ENDPOINT),
        model_quality_notes: modelQualityNotes,
      },
      null,
      2,
    ),
  );
  console.log("Evidence", artifact);
} catch (error) {
  await screenshot("failure").catch(() => {});
  console.error(
    (await evaluate("document.body.innerText").catch(() => "")).slice(-2500),
  );
  throw error;
} finally {
  socket.close();
  chrome.kill("SIGTERM");
  service?.kill("SIGTERM");
  model.close();
}
