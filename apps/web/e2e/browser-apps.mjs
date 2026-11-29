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
  async function app(expression) {
    const container = await evaluate(
      "document.querySelector('.browser-app-frame>iframe')?.getAttribute('src')",
    );
    const release = container?.split("/")[2];
    const targets = await (await fetch(new URL("/json/list", debugURL))).json();
    const target = targets.find(
      (t) =>
        release &&
        t.type === "iframe" &&
        t.url.includes("/browser-app-assets/" + release + "/"),
    );
    assert(target, "The packaged App frame is not ready");
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, "open", { signal: AbortSignal.timeout(5000) });
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("App evaluation timed out")),
          10000,
        );
        socket.addEventListener("message", ({ data }) => {
          const message = JSON.parse(data);
          if (message.id !== 1) return;
          clearTimeout(timer);
          message.result?.exceptionDetails
            ? reject(new Error(message.result.exceptionDetails.text))
            : message.error
              ? reject(new Error(message.error.message))
              : resolve(message.result.result.value);
        });
        socket.send(
          JSON.stringify({
            id: 1,
            method: "Runtime.evaluate",
            params: { expression, awaitPromise: true, returnByValue: true },
          }),
        );
      });
    } finally {
      socket.close();
    }
  }
  async function waitApp(expression) {
    for (let i = 0; i < 100; i++) {
      try {
        if (await app(expression)) return;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("App startup or state timed out");
  }
  const first = await install("1.0.0");
  await loadPage("Page.navigate", { url: origin + "/apps" });
  await click(".browser-app-card");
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
  await click(".browser-app-card");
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
  await click(".browser-picker .browser-app-card");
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
  await until("!document.querySelector('.browser-picker')");
  assert.equal(
    (await evaluate("document.querySelector('textarea').value")).split(
      "A saved note",
    ).length - 1,
    2,
  );
  await snapshot("browser-app-manual-action");
}
