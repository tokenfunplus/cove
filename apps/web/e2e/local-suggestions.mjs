import assert from "node:assert/strict";
import { markVisibleAction } from "./visible-action.mjs";

export async function runLocalSuggestionsAcceptance({
  api, cdp, click, until, fill, snapshot, evaluate, requests, origin, headers,
}) {
  async function button(label) {
    const marker = "data-suggestion-action";
    const selector = await evaluate("!!document.querySelector('[role=dialog]')") ? "[role=dialog] button" : "button";
    assert(await markVisibleAction(cdp, selector, label, marker), "Missing action " + label);
    await click("[data-suggestion-action]");
    await evaluate("document.querySelector('[data-suggestion-action]')?.removeAttribute('data-suggestion-action')");
  }
  const bulb = 'button[aria-label="Task suggestions"]';
  async function open() {
    if (await evaluate("!!document.querySelector(" + JSON.stringify(bulb) + ")")) {
      await click(bulb);
      await button("All tasks");
    } else if (await evaluate("!!document.querySelector('button[aria-label=Tasks]')")) {
      await click('button[aria-label="Tasks"]');
    } else {
      await click('button[aria-label="Tools"]');
      await button("Tasks");
    }
    await until('!!document.querySelector(`[aria-label="Task views"]`)');
    await button("Local suggestions");
    await until("!!document.querySelector('[aria-label=\"Suggestion views\"] button:enabled')");
  }

  async function install(app, name, description, suggestFor, copy = name) {
    const manifest = {
      format: "cove.browser-app/1", publisher: "fixture", app, name, version: "1.0.0", entry: "index.html",
      description, capabilities: [], views: { panel: "index.html", suggestFor },
    };
    const form = new FormData();
    form.set("file:manifest.json", new Blob([JSON.stringify(manifest)]), "manifest.json");
    form.set("file:index.html", new Blob(["<h1>Fixture</h1>"]), "index.html");
    const { "Content-Type": ignored, ...uploadHeaders } = headers;
    const imported = await fetch(origin + "/api/browser-apps/import", {
      method: "POST", headers: uploadHeaders, body: form,
    });
    assert.equal(imported.status, 200);
    await api("/api/browser-apps/install", "POST", {
      preview: (await imported.json()).id, name: copy, grants: [],
    });
  }

  // A panel in a new domain needs no host-specific action or training.
  const example = "Plot an asteroid trajectory";
  await install("orbits", "Star Atlas", "Explore the night sky.", [example]);
  await install("rover", "Rover", "Review receipts and track spending by category.",
    ["log a taxi expense", "\u8bb0\u8d26"], "Travel log");
  await fill("#generation-input", example);
  await click(bulb);
  await until("!!document.querySelector('button[aria-label=\"Open suggested app: Star Atlas\"]')");
  assert.equal(await evaluate("!!document.querySelector('iframe')"), false);
  assert.equal(await evaluate("document.body.innerText.includes('Travel log')"), false);
  await snapshot("unseen-app");
  await click('button[aria-label="Open suggested app: Star Atlas"]');
  await until("!!document.querySelector('.app-panel-name')");
  assert.equal(await evaluate("document.querySelector('#generation-input').value"), example);
  assert.equal(requests.length, 0);
  await click('button[aria-label="Close app panel"]');
  await fill("#generation-input", "");

  const fact = "\u6253\u8f66\u8d39\u5f52\u5165\u4ea4\u901a\u7c7b";
  await open();
  await button("Memories");
  await button("New memory");
  await fill('[role="dialog"] textarea', fact);
  await button("Save memory");
  await until("document.body.innerText.includes('Memory saved.')");
  await click('[role="dialog"] button[aria-label="Close"]');

  const draft = "\u8bc6\u522b\u8fd9\u5f20\u6253\u8f66\u5c0f\u7968\u7684\u91d1\u989d\uff0c\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u8bb0\u8d26\u3002";
  await fill("#generation-input", draft);
  const bar = "[aria-label='Suggestions on this Mac']";
  await until("!!document.querySelector(" + JSON.stringify(bulb) + ")");
  assert(await evaluate("document.activeElement.id === 'generation-input'"));
  assert.equal(await evaluate("!!document.querySelector(" + JSON.stringify(bar) + ")"), false);
  await click(bulb);
  await until("!!document.querySelector('button[aria-label=\"Open suggested tool: Extract text\"]')");
  assert(await evaluate("document.body.innerText.includes('1 memory')"));
  assert.equal(await evaluate("document.body.innerText.includes(" + JSON.stringify(fact) + ")"), false);
  await snapshot("inline-suggestions");
  await cdp("Emulation.setDeviceMetricsOverride", {width:390, height:844, deviceScaleFactor:1, mobile:false});
  assert(await evaluate("document.documentElement.scrollWidth<=innerWidth"));
  await snapshot("inline-mobile");
  await cdp("Emulation.setDeviceMetricsOverride", {width:1440, height:900, deviceScaleFactor:1, mobile:false});
  await click('button[aria-label="Open suggested tool: Extract text"]');
  await until("!!document.querySelector('[role=dialog]')");
  await button("Close");
  await click(bulb);
  await click('button[aria-label="Open suggested app: Travel log"]');
  await until("!!document.querySelector('.app-panel-name')");
  assert.equal(await evaluate("document.querySelector('#generation-input').value"), draft);
  await click('button[aria-label="Close app panel"]');
  await click(bulb);
  await click('button[aria-label="Suggestion settings"]');
  await until("!!document.querySelector('[aria-label=\"Suggestion settings\"] [role=checkbox]')");
  const toggles = '[aria-label="Suggestion settings"] [role="checkbox"]';
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll(" + JSON.stringify(toggles) + "), e => e.getAttribute('aria-checked'))"), ["true", "false"]);
  await click(toggles + '[aria-checked="false"]');
  await click(toggles);
  await click('[role="dialog"] button[aria-label="Close"]');
  const preference = "\u6211\u5e73\u65f6\u559c\u6b22\u7528 Go \u5199\u540e\u7aef\uff0cReact \u5199\u524d\u7aef\u3002";
  await fill("#generation-input", preference);
  await until("document.body.innerText.includes('Remember this?')");
  await button("Remember this?");
  await until("document.body.innerText.includes('Review suggestion')");
  await snapshot("inline-memory");
  await button("Review suggestion");
  assert.equal(await evaluate("document.querySelector('[role=dialog] textarea').value"), preference.slice(0, -1));
  const edited = "Go for backend and React for frontend.";
  await fill('[role="dialog"] textarea', edited);
  await button("Save memory");
  await until("document.body.innerText.includes('Memory saved.')");
  assert(await evaluate("document.body.innerText.includes(" + JSON.stringify(edited) + ")"));
  await button("Settings");
  await click(toggles + '[aria-checked="true"]');
  await click(toggles);
  await click('[role="dialog"] button[aria-label="Close"]');
  await fill("#generation-input", draft);
  await until("!!document.querySelector(" + JSON.stringify(bulb) + ")");
  for (const type of ["keyDown", "keyUp"]) {
    await cdp("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  }
  await until("!document.querySelector(" + JSON.stringify(bulb) + ")");
  assert.equal(await evaluate("document.activeElement.value"), draft);
  await fill("#generation-input", "");
  await fill("#generation-input", draft);
  await click(bulb);
  await click('button[aria-label="Dismiss suggestions"]');
  assert(await evaluate("document.activeElement.id === 'generation-input'"));
  await cdp("Input.insertText", { text: " " });
  await evaluate("new Promise(done => setTimeout(done, 700))");
  assert.equal(await evaluate("!!document.querySelector(" + JSON.stringify(bulb) + ")"), false);
  assert.equal(await evaluate("!!document.querySelector(" + JSON.stringify(bar) + ")"), false);
  await fill("#generation-input", draft);
  assert.equal(await evaluate("!!document.querySelector(" + JSON.stringify(bar) + ")"), false);
  await open();
  await until("!!document.querySelector('button[aria-label=\"Open Extract text\"]')");
  await snapshot("local-suggestions");
  await click('button[aria-label="Open Extract text"]');
  await button("Close");
  await open();
  await click('button[aria-label="Open Travel log"]');
  await until("!!document.querySelector('.app-panel-name')");
  assert.equal(await evaluate("document.querySelector('#generation-input').value"), draft);
  await click('button[aria-label="Close app panel"]');
  await open();
  await button("Improve");
  await until("!!document.querySelector('fieldset [role=checkbox][aria-checked=true]')");
  for (const label of ["Skill", "Mini App", "Memory"]) {
    assert(await markVisibleAction(cdp, "fieldset label", label, "data-training-label"));
    await click("[data-training-label]");
    await evaluate("document.querySelector('[data-training-label]').removeAttribute('data-training-label')");
  }
  await button("Save and retrain");
  await until("document.body.innerText.includes('No close matches')");
  await click('[role="dialog"] button[aria-label="Close"]');
  await fill("#generation-input", "");
  await fill("#generation-input", draft);
  await evaluate("new Promise(done => setTimeout(done, 850))");
  assert.equal(await evaluate("!!document.querySelector(" + JSON.stringify(bar) + ")"), false,
    "Ordinary chat feedback must also hide receipt task buttons");
  await open();
  await button("Improve");
  await button("Clear examples");
  await button("Clear training examples");
  await until("document.body.innerText.includes('Training examples cleared')");
  await button("Matches");
  await until("!!document.querySelector('button[aria-label=\"Open Travel log\"]')");
  await until("!!document.querySelector('button[aria-label^=\"Review memory in\"]')");
  await click('button[aria-label^="Review memory in"]');
  await cdp("Emulation.setDeviceMetricsOverride", {width:390, height:844, deviceScaleFactor:1, mobile:false});
  assert(await evaluate("document.documentElement.scrollWidth<=innerWidth"));
  await snapshot("local-suggestions-review");
  await button("Attach memory");
  await cdp("Emulation.setDeviceMetricsOverride", {width:1440, height:900, deviceScaleFactor:1, mobile:false});
  await until("document.body.innerText.includes('Saved memory.txt')");
  assert.equal(requests.length, 0, "Matching or attaching contacted the Provider");
  await click('button[aria-label="Send message"]');
  await until("document.body.innerText.includes('Browser answer from model-two')");
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert(JSON.stringify(request.messages).includes(fact), "A target missed the reviewed source");
    assert(!JSON.stringify(request.messages).includes(edited), "A saved but unselected memory was sent");
  }
}

// Only the explicitly selected intent-install scenario contacts the live registry.
export async function runIntentInstallAcceptance({ api, cdp, click, until, fill, snapshot, evaluate, requests, pause }) {
  const status = () => api("/api/local-suggestions/intent-status", "POST", {});
  const prompt = "Transcribe this voice memo";
  const inlineCount = () => evaluate("performance.getEntriesByType('resource').filter(r => r.name.endsWith('/local-suggestions/inline')).length");
  async function button(label, section = "local-models") {
    assert(await markVisibleAction(cdp, "#settings-" + section + " button", label, "data-intent-action"), "Missing " + label);
    await click("[data-intent-action]");
    await evaluate("document.querySelector('[data-intent-action]')?.removeAttribute('data-intent-action')");
  }
  const close = () => click('button[aria-label="Close settings"]');
  assert.deepEqual(await status(), { installed: false, revision: 0 });
  await fill("#generation-input", prompt);
  await pause(750);
  assert.equal(await inlineCount(), 0);
  assert.equal(await evaluate("document.body.innerText.includes('Install Cove Intent')"), false);
  await click('button[aria-label="Settings"]');
  await click("#settings-tab-local-models");
  await until("document.querySelector('#settings-local-models')?.innerText.includes('Install Cove Intent')");
  assert.deepEqual(await status(), { installed: false, revision: 0 });
  await snapshot("intent-not-installed");
  await button("Discover");
  await until("!!document.querySelector('#local-model-cove-intent')");
  assert.equal(await evaluate("document.querySelector('#settings-local-models input[role=searchbox]').value"), "");
  assert.equal(await evaluate("document.querySelector('#settings-local-models article h5').id"), "local-model-cove-intent");
  await snapshot("intent-discover");
  await button("Installed");
  await button("Install Cove Intent");
  // Allow the service's 20-second download budget, including mirror fallback.
  await until("document.body.innerText.includes('Installed · Revision')", 25000);
  assert((await status()).installed);
  await snapshot("intent-installed");
  await close();
  await until("performance.getEntriesByType('resource').some(r => r.name.endsWith('/local-suggestions/inline'))");
  await click('button[aria-label="Settings"]');
  await click("#settings-tab-general");
  await click('[data-setting="intent-model"]');
  await button("Uninstall", "general");
  await until("document.body.innerText.includes('Install Cove Intent')");
  assert.equal((await status()).installed, false);
  await click("#settings-tab-local-models");
  await until("document.querySelector('#settings-local-models')?.innerText.includes('Install Cove Intent')");
  await snapshot("intent-removed");
  await close();
  const count = await inlineCount();
  await fill("#generation-input", prompt + " please");
  await pause(750);
  assert.equal(await inlineCount(), count);
  assert.equal(requests.length, 0);
}
