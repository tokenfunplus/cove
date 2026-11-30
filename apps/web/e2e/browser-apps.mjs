import {
  boundedCDP,
  waitForBrowserState,
} from "../../../scripts/browser-test-transport.mjs";
import assert from "node:assert/strict";
import { once } from "node:events";

// A synthetic App owned by this test, not a built-in business application.
export async function runBrowserAppsAcceptance({
  api,
  cdp,
  evaluate,
  until,
  click,
  snapshot,
  loadPage,
  origin,
  headers,
  debugURL,
}) {
  async function install(version, target = "") {
    const manifest = {
      format: "cove.browser-app/1",
      publisher: "acceptance",
      app: "notes",
      name: "Browser Notes",
      version,
      entry: "index.html",
      capabilities: ["chat.attach"],
      actions: [
        {
          name: "notes.list",
          description: "List saved notes",
          inputSchema: { type: "object", properties: {} },
        },
      ],
    };
    const html = `<!doctype html><title>Browser Notes</title><style>body{font:16px system-ui;padding:24px}button{padding:12px}</style><h1>My own interface</h1><button id="save">Save a note</button><p id="state">Opening</p><script src="/cove-sdk.js"></script><script type="module">
    const steps=[[{sql:"CREATE TABLE notes(text TEXT)"}]];
    ${version === "1.1.0" ? "steps.push([{sql:\"ALTER TABLE notes ADD COLUMN label TEXT DEFAULT ''\"}]);" : ""}
    await cove.sql.migrate(steps);
    async function refresh(){const rows=await cove.sql.query("SELECT text FROM notes");document.getElementById("state").textContent=rows.map(row=>row.text).join(", ")||"Ready";return rows;}
    cove.actions.register("notes.list",async()=>({items:(await refresh()).map(row=>({label:row.text,content:row.text}))}));
    document.getElementById("save").onclick=async()=>{await cove.sql.execute("INSERT INTO notes VALUES(${version === "1.1.0" ? "?,?" : "?"})",${version === "1.1.0" ? '["A saved note",""]' : '["A saved note"]'});await refresh()};
    await refresh();</script>`;
    const form = new FormData();
    for (const [name, bytes] of [
      ["manifest.json", JSON.stringify(manifest)],
      ["index.html", html],
    ])
      form.set("file:" + name, new Blob([bytes]), name);
    const { "Content-Type": ignored, ...uploadHeaders } = headers;
    const response = await fetch(origin + "/api/browser-apps/import", {
      method: "POST",
      headers: uploadHeaders,
      body: form,
    });
    assert.equal(response.status, 200);
    const preview = await response.json();
    return api("/api/browser-apps/install", "POST", {
      preview: preview.id,
      target,
      name: "Browser Notes",
      grants: ["chat.attach"],
    });
  }
  async function app(expression, signal) {
    const container = await evaluate(
      "document.querySelector('.browser-app-frame>iframe')?.getAttribute('src')",
    );
    const release = container?.split("/")[2];
    if (signal?.aborted) throw new Error("App readiness deadline expired");
    const targets = await (
      await fetch(new URL("/json/list", debugURL), { signal })
    ).json();
    const target = targets.find(
      (t) =>
        release &&
        t.type === "iframe" &&
        t.url.includes("/browser-app-assets/" + release + "/"),
    );
    assert(target, "The packaged App frame is not ready");
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    const onAbort = () => socket.close();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await once(socket, "open", {
        signal: signal ?? AbortSignal.timeout(5000),
      });
      const value = await boundedCDP(socket, 10000)("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (value.exceptionDetails)
        throw new Error(
          value.exceptionDetails.exception?.description ??
            value.exceptionDetails.text,
        );
      return value.result.value;
    } finally {
      signal?.removeEventListener("abort", onAbort);
      socket.close();
    }
  }
  const waitApp = (expression) =>
    waitForBrowserState(
      (signal) => app(expression, signal),
      "App startup or state timed out",
    );
  const first = await install("1.0.0");
  await loadPage("Page.navigate", { url: origin + "/apps" });
  await click(".browser-app-card .browser-app-open");
  await waitApp("document.getElementById('state').textContent==='Ready'");
  await app("document.getElementById('save').click()");
  await waitApp(
    "document.getElementById('state').textContent==='A saved note'",
  );
  const isolation = await app(
    "(()=>{try{void parent.document.body;return false}catch{return true}})()",
  );
  assert.equal(isolation, true);
  await snapshot("browser-app-custom-interface");
  const updated = await install("1.1.0", first.id);
  assert.equal(updated.id, first.id);
  await loadPage("Page.reload");
  // The instance route survives a reload without returning to the library.
  assert.equal(await evaluate("location.pathname"), "/apps/" + first.id);
  await waitApp(
    "document.getElementById('state').textContent==='A saved note'",
  );
  assert.equal(
    (await app("cove.sql.query('SELECT label FROM notes')"))[0].label,
    "",
  );
  await snapshot("browser-app-retained-update");
  // Starting from /apps exercises the cold Chat draft bridge as well.
  await app("void cove.chat.addToDraft('A saved note'); true");
  await until(
    "document.querySelector('textarea')?.value.includes('A saved note')",
  );
  await snapshot("browser-app-chat-draft");
  await click('button[aria-label="Tools"]');
  await until(
    "[...document.querySelectorAll('button')].some(button=>button.textContent.trim()==='Mini Apps')",
  );
  await evaluate(
    "[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Mini Apps').click()",
  );
  await click(".app-side-panel .app-picker-row");
  await click('.app-panel-controls [aria-label="App actions"]');
  await until(
    "[...document.querySelectorAll('.browser-app-actions button')].some(button=>button.textContent==='Run action'&&!button.disabled)",
  );
  await evaluate(
    "[...document.querySelectorAll('.browser-app-actions button')].find(button=>button.textContent==='Run action').click()",
  );
  await until("document.querySelectorAll('.browser-result').length===1");
  await click(".browser-result input");
  await evaluate(
    "[...document.querySelectorAll('button')].find(button=>button.textContent==='Add selected to draft').click()",
  );
  await until("document.querySelector('.app-side-panel')!==null");
  assert.equal(
    (await evaluate("document.querySelector('textarea').value")).split(
      "A saved note",
    ).length - 1,
    2,
  );
  await snapshot("browser-app-manual-action");
  const beforeExpand = await app("window.__panelCheck ??= crypto.randomUUID()");
  await evaluate(
    "document.querySelector('[aria-label=\"Expand app panel\"]').click()",
  );
  assert.equal(await app("window.__panelCheck"), beforeExpand);
  await evaluate(
    "document.querySelector('[aria-label=\"Restore app panel\"]').click()",
  );
  assert.equal(await app("window.__panelCheck"), beforeExpand);
  const ctx = await app("cove.ui.getContext()");
  assert.equal(ctx.surface, "panel");
  assert(ctx.width > 0 && ctx.height > 0);
  await snapshot("browser-app-chat-side-panel");
  await evaluate(
    "document.querySelector('[aria-label=\"Close app panel\"]').click()",
  );
  await until("!document.querySelector('.app-side-panel')");
  await evaluate(
    `(()=>{const input=document.querySelector('textarea');const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;setter.call(input,'@Brow');input.focus();input.setSelectionRange(5,5);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await until(
    "document.querySelector('[role=listbox][aria-label=\"Installed apps\"] [role=option]')!==null",
  );
  await snapshot("browser-app-mention-search");
  await click('[role=listbox][aria-label="Installed apps"] [role=option]');
  await waitApp(
    "document.getElementById('state').textContent==='A saved note'",
  );
  assert.equal(await evaluate("document.querySelector('textarea').value"), "");
  await snapshot("browser-app-mention-opened");
  await click('[aria-label="Open app in new tab"]');
  let newTab;
  await waitForBrowserState(async () => {
    const targets = await (await fetch(new URL("/json/list", debugURL))).json();
    newTab = targets.find(
      (target) =>
        target.type === "page" &&
        target.url.startsWith(origin + "/apps/" + first.id),
    );
    return !!newTab;
  }, "App new tab did not open");
  const tabSocket = new WebSocket(newTab.webSocketDebuggerUrl);
  await once(tabSocket, "open", { signal: AbortSignal.timeout(5000) });
  try {
    const tabCDP = boundedCDP(tabSocket, 10000);
    await waitForBrowserState(async () => {
      const state = await tabCDP("Runtime.evaluate", {
        expression: "!!document.querySelector('.browser-app-frame>iframe')",
        returnByValue: true,
      });
      return state.result.value;
    }, "The independently authenticated App tab did not load");
  } finally {
    tabSocket.close();
    await cdp("Target.closeTarget", { targetId: newTab.id });
  }
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await until(
    "document.querySelector('.app-side-panel').getBoundingClientRect().width<400 && document.querySelector('.answer-tools-main').inert",
  );
  await snapshot("browser-app-side-panel-390");
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evaluate(
    "document.querySelector('[aria-label=\"Close app panel\"]').click()",
  );
  await until("!document.querySelector('.answer-tools-main').inert");
}
