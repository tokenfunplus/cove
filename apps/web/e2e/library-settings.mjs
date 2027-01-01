import assert from "node:assert/strict";

// All app packages, browser preferences and database writes live in the disposable fixture.
export async function runLibrarySettings({ api, cdp, evaluate, until, click, fill, snapshot, loadPage, origin, headers, axeSource }) {
  async function resize(width, height) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
    await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
  }
  async function capture(name) {
    await evaluate("document.fonts.ready.then(() => true)");
    await snapshot(name);
    assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.browser-apps-page,.settings-dialog__sections')].every(e => e.scrollWidth <= e.clientWidth + 1)`),
      name + " exceeds the viewport");
  }
  async function audit(selector) {
    if (await evaluate("typeof globalThis.axe === 'undefined'")) await evaluate(axeSource);
    const findings = await evaluate(`axe.run(document.querySelector(${JSON.stringify(selector)}), {
      runOnly: {type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"]}
    }).then(result => result.violations.filter(item => ["serious", "critical"].includes(item.impact))
      .map(item => [item.id, item.nodes.map(node => node.target)]))`);
    assert.deepEqual(findings, [], "Check accessible names and contrast in " + selector);
  }
  async function key(key) {
    for (const type of ["keyDown", "keyUp"]) {
      await cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: { Escape: 27, Enter: 13, ArrowUp: 38, ArrowDown: 40 }[key] });
    }
  }
  await resize(1360, 880);
  const fetched = name => evaluate(`performance.getEntriesByType("resource").some(entry =>
    new URL(entry.name).pathname === "/assets/chunk-${name}.js")`);
  for (const name of ["WorkspaceSettings", "LocalModelsPanel", "WebSearchSettingsPanel",
    "QuickPanelPage", "ProjectControls", "DebateSetupDialog", "InteractiveAnswer", "AnswerToolsPanel"]) {
    assert.equal(await fetched(name), false, name + " should stay out of initial Chat");
  }
  await click('button[aria-label="Settings"]');
  await until("!!document.querySelector('#settings-general')");
  await capture("settings");
  assert(await fetched("WorkspaceSettings"), "Settings should load on demand");
  assert.equal(await fetched("LocalModelsPanel"), false);
  assert.equal(await fetched("WebSearchSettingsPanel"), false);
  assert(await evaluate(`[...document.querySelectorAll('[data-settings-section][hidden]')].every(e => !e.childElementCount)`),
    "Unvisited settings should not mount their forms");
  const search = "[data-settings-search]";
  await fill(search, "prompt");
  await until(`document.querySelector('[role="option"]')?.textContent.includes("System Prompt")`);
  await key("Enter");
  await until(`document.activeElement.matches('[data-setting="prompt"]')`);
  await cdp("Input.insertText", { text: "Use concise answers." });
  await fill(search, "proxy");
  await key("Enter");
  await until(`document.querySelector('#settings-tab-network').getAttribute('aria-selected')==='true'`);
  await fill(search, "pair");
  await until(`document.querySelector('[role="option"]')?.textContent.includes("Chrome extension")`);
  await capture("settings-search");
  await audit(".settings-dialog__panel");
  await click('[role="option"]');
  await until(`document.activeElement.matches('[data-setting="chrome"]')`);
  assert(await evaluate(`document.querySelector('[data-setting=prompt]').value==='Use concise answers.'`));
  await capture("settings-chrome");
  await fill(search, "desktop sdk");
  await key("Enter");
  await until(`document.activeElement.matches('[data-setting="desktop-apps"]')`);
  assert(await evaluate(`document.querySelector('[data-settings-search]').getBoundingClientRect().top >= 0`),
    "Jumping to desktop pairing should keep the Settings header visible");
  const desktopTools = await evaluate(`Array.from(
    document.querySelectorAll('[aria-labelledby="desktop-apps-heading"] [role="checkbox"]'),
    box => [box.closest("label").textContent.trim(), box.getAttribute("aria-checked")]
  )`);
  assert.deepEqual(desktopTools, [
    "Text recognition (OCR)", "Audio transcription", "Image generation", "Document search",
    "Local voice synthesis", "Local image understanding", "On-device word timing (installed languages)",
  ].map(label => [label, "false"]), "Every desktop tool must be opt-in");
  await capture("settings-desktop-apps");
  await fill(search, "unknownSetting");
  await until("document.body.textContent.includes('No matching settings')");
  await key("Escape");
  await until(`document.querySelector('[data-settings-search]')?.getAttribute("aria-expanded")==="false"`);
  await resize(390, 844);
  for (const section of ["network", "provider", "chat-data", "local-models", "web-search", "general"]) {
    await click("#settings-tab-" + section);
    await until(`document.querySelector('#settings-tab-${section}').getAttribute("aria-selected")==="true"`);
    if (section === "local-models") {
      await until(`!!document.querySelector('#settings-local-models [aria-label="On this Mac"]')`);
      assert(await fetched("LocalModelsPanel"));
      assert.equal(await fetched("WebSearchSettingsPanel"), false);
    } else if (section === "web-search") {
      await until(`!!document.querySelector('#settings-web-search [aria-label="Web search settings"]')`);
      assert(await fetched("WebSearchSettingsPanel"));
    }
    assert(await evaluate(`["navigation", "sections"].every(part => {
      const panel = document.querySelector(".settings-dialog__" + part);
      return panel.scrollWidth <= panel.clientWidth + 1;
    })`), "Narrow Settings overflowed in " + section);
  }
  await key("ArrowDown");
  await until(`document.activeElement.id === "settings-tab-network"`);
  await key("ArrowUp");
  await until(`document.activeElement.id === "settings-tab-general"`);
  await capture("settings-mobile");
  const prompt = '[data-setting="prompt"]';
  await evaluate(`document.querySelector('[data-setting="prompt"]').scrollIntoView({block:"center"})`);
  await fill(prompt, "Draft ".repeat(1366));
  await until(`!!document.querySelector('#system-prompt-error') && document.querySelector('#settings-general button[type=submit]').disabled`);
  assert.equal(await evaluate(`document.querySelector('[data-setting="prompt"]').value.length`), 8196);
  await capture("settings-prompt-limit");
  await fill(prompt, "Use concise answers.");
  await until(`!document.querySelector('#system-prompt-error') && !document.querySelector('#settings-general button[type=submit]').disabled`);
  await evaluate(`document.querySelector(".settings-dialog__sections").scrollTop = 0`);
  await resize(320, 640);
  await capture("settings-small");
  await resize(1360, 880);
  await click('button[aria-label="Close settings"]');
  await evaluate(`localStorage.setItem("cove.app-library.v1", JSON.stringify({automatic:false}))`);
  await loadPage("Page.navigate", { url: origin + "/apps" });
  await until("!!document.querySelector('.browser-library-empty')");
  await capture("apps-empty");
  await resize(320, 640);
  await capture("apps-empty-small");
  assert(await evaluate(`(() => {
    const button = document.querySelector('button[aria-label="Import app"]');
    return button.scrollWidth <= button.clientWidth + 1 && button.getBoundingClientRect().right <= innerWidth;
  })()`), "The empty library should keep the full Import app label inside its button");
  await resize(1360, 880);
  const examples = [
    ["Reading Room", "Save highlights and turn your notes into a reading list."],
    ["Focus Timer", "Plan focused work sessions and short breaks."],
    ["Notebook", "Collect quick ideas, meeting notes and small reminders."],
    ["Palette", "Explore accessible color combinations for a new project."],
    ["Daily Planner", "Organize tasks for the week ahead."],
    ["Word Counter", "Review character counts and reading time."],
    ["Journal", "Write a daily reflection and revisit earlier entries."],
    ["Study Cards for Language Practice", "Practice terms with a deck of flashcards."],
  ];
  const capabilities = ["files.save", "chat.attach", "ai.generate", "camera.capture", "images.recognize"];
  for (const [name, description] of examples) {
    const manifest = { format: "cove.browser-app/1", publisher: "studio", app: name.toLowerCase().replaceAll(" ", "-"),
      name, description, version: "1.0.0", entry: "index.html", capabilities };
    const body = new FormData();
    body.set("file:manifest.json", new Blob([JSON.stringify(manifest)]), "manifest.json");
    body.set("file:index.html", new Blob(["<!doctype html><title>" + name + "</title>"]), "index.html");
    const { "Content-Type": ignored, ...uploadHeaders } = headers;
    const response = await fetch(origin + "/api/browser-apps/import", { method: "POST", headers: uploadHeaders, body });
    assert.equal(response.status, 200);
    const preview = await response.json();
    await api("/api/browser-apps/install", "POST", { preview: preview.id, target: "", name, grants: [] });
  }
  await loadPage("Page.reload");
  await until("document.querySelectorAll('.browser-app-card').length===8");
  await click('button[aria-label="Keep Reading Room pinned"]');
  await until(`document.querySelector(".browser-app-open").textContent==="Reading Room"`);
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
  await capture("apps");
  await resize(1767, 953);
  assert(await evaluate(`(() => {
    const cards = document.querySelectorAll(".browser-app-card");
    return cards[0].offsetTop === cards[4].offsetTop && cards[0].getBoundingClientRect().top < 160;
  })()`), "A wide window should fit five apps across below a compact header");
  await resize(1360, 880);
  await audit(".browser-apps-page");
  await resize(390, 844);
  await capture("apps-mobile");
  await click(".browser-library-group-menu");
  await click(".browser-library-group-list button");
  await until("document.querySelector('.browser-library-title h1').textContent==='Reading'");
  await click(".browser-library-nav > button:first-of-type");
  await until("document.querySelectorAll('.browser-app-card').length===8");
  await click('button[aria-label="List view"]');
  await capture("apps-list-mobile");
  await audit(".browser-apps-page");
  await resize(320, 640);
  await capture("apps-list-small");
  await resize(1360, 880);
  await loadPage("Page.reload");
  await until(`!!document.querySelector('.browser-app-grid[data-display="list"] .browser-app-open')`);
  await capture("apps-list");
  await fill('input[aria-label="Find an installed app"]', "week ahead");
  await until(`document.querySelectorAll('.browser-app-card').length===1 && document.querySelector('.browser-app-open').textContent==='Daily Planner'`);
  await click('button[aria-label="Clear app search"]');
  assert(await evaluate(`document.activeElement.matches('input[aria-label="Find an installed app"]')`));
  await click('button[aria-label="Grid view"]');
  await until("document.querySelectorAll('.browser-app-card').length===8");

  // Exercise the same exported package through the UI beyond the eight-review cap.
  const [copy] = (await api("/api/browser-apps")).apps;
  const copyPath = "/api/browser-apps/instances/" + copy.id;
  const archive = await fetch(origin + copyPath + "?export=package", { headers });
  assert.equal(archive.status, 200);
  const bytes = Buffer.from(await archive.arrayBuffer()).toString("base64");
  for (let attempt = 0; attempt < 9; attempt++) {
    await evaluate(`(() => {
      const dataTransfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(${JSON.stringify(bytes)}), c => c.charCodeAt(0));
      dataTransfer.items.add(new File([bytes], "example.coveapp"));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer }));
    })()`);
    await until(`document.querySelector(".browser-import-dialog")?.textContent.includes("Open installed app")`);
    if (attempt === 0) {
      // A different session edits this copy between review and submission.
      await api(copyPath, "POST", { revision: copy.revision, name: "Revised", enabled: true, grants: [] });
      await evaluate(`[...document.querySelectorAll(".browser-import-dialog button")]
        .find(button => button.textContent === "Open app").click()`);
      await until(`document.querySelector(".browser-import-dialog [role=alert]")?.textContent.includes("copy changed")`);
      await snapshot("apps-review-conflict");
    } else if (attempt === 1) {
      const all = ".browser-import-dialog .browser-grant-all [role=checkbox]";
      const checked = () => evaluate(`document.querySelectorAll('.browser-import-dialog .browser-grant:not(.browser-grant-all) [role=checkbox][aria-checked=true]').length`);
      async function chooseNewCopy() {
        assert.equal(await evaluate(`document.querySelectorAll('.browser-import-dialog [role=checkbox]').length`), 0);
        await click(".browser-import-dialog [role=combobox]");
        await click("[role=option]:last-of-type");
        await until(`!!document.querySelector(".browser-import-dialog input:not([type=checkbox])")`);
        assert.equal(await checked(), 0, "A new copy must start with its own permissions");
      }
      await chooseNewCopy();
      await click(all);
      assert.equal(await checked(), capabilities.length + 1); // Includes external AI.
      await evaluate(`(() => {
        const dialog = document.querySelector(".browser-import-dialog");
        dialog.scrollTop = dialog.scrollHeight;
      })()`);
      await snapshot("apps-install-allow-all");
      await click(all);
      assert.equal(await checked(), 0);
      await click(all);
      await click(".browser-import-dialog [role=combobox]");
      await click("[role=option]:first-of-type");
      await until(`document.querySelector(".browser-import-dialog")?.textContent.includes("Open installed app")`);
      await chooseNewCopy();
    }
    await key("Escape");
    await until('!document.querySelector(".browser-import-dialog")');
  }
  const current = await api(copyPath);
  assert.equal(current.name, "Revised");
  assert.equal(current.revision, copy.revision + 1);
  assert.equal(current.generation, copy.generation);
}
