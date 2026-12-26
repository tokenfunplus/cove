import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { markVisibleAction } from "./visible-action.mjs";
import { chooseFrontOption } from "./controls.mjs";

export async function runTasks({
  api,
  origin,
  headers,
  cdp,
  click,
  until,
  evaluate,
  fill,
  snapshot,
  requests,
  loadPage,
  dataDir,
  ocrFixtures,
}) {
  const folder = process.env.COVE_BROWSER_TASK_PACKAGES;
  async function install(file, name) {
    const form = new FormData();
    form.set("archive", new Blob([await readFile(join(folder, file + ".coveapp"))]), file + ".coveapp");
    const { "Content-Type": _, ...upload } = headers;
    const r = await fetch(origin + "/api/browser-apps/import", {
      method: "POST",
      body: form,
      headers: upload,
    });
    assert.equal(r.status, 200);
    const preview = await r.json();
    return api("/api/browser-apps/install", "POST", { preview: preview.id, name, grants: [] });
  }
  async function button(name, dialog = true) {
    const marker = "data-task-button";
    const selector = dialog ? "[role=dialog] button" : "button";
    assert(await markVisibleAction(cdp, selector, name, marker), "Missing button: " + name);
    await click("[data-task-button]");
    await evaluate("document.querySelector('[data-task-button]')?.removeAttribute('data-task-button')");
  }
  const includes = (text) => until("document.body.innerText.includes(" + JSON.stringify(text) + ")");
  const close = () => click('button[aria-label="Close tasks"]');
  const light = 'button[aria-label="Task suggestions"]';
  const tasks = async () => {
    if (await evaluate("!!document.querySelector(" + JSON.stringify(light) + ")")) {
      await click(light);
      await button("All tasks");
    } else if (await evaluate("!!document.querySelector('button[aria-label=Tasks]')")) {
      await click('button[aria-label="Tasks"]');
    } else {
      await click('button[aria-label="Tools"]');
      await button("Tasks");
    }
    await until("!!document.querySelector('[aria-label=\"Task views\"]')");
  };
  const draft = "\u5546\u6237\uff1aCity Taxi\n2026-12-19\n\u5b9e\u4ed8 \uffe538.50\n\u6253\u8f66\u8d39";
  await fill("#generation-input", draft);
  await evaluate("new Promise(done => setTimeout(done, 700))");
  assert.equal(await evaluate("!!document.querySelector(" + JSON.stringify(light) + ")"), false);
  assert.equal(await evaluate("!!document.querySelector('iframe')"), false);
  await snapshot("task-no-app");
  await tasks();
  await includes("No enabled app on this Mac supports this action.");
  assert.equal(await evaluate("document.body.innerText.includes('Receipt Ledger')"), false);
  await button("My skills");
  await button("Reading notes");
  await button("Save skill");
  await includes("Skill saved on this Mac.");
  await snapshot("task-skills");
  await close();
  await fill("#generation-input", "English article about autumn");
  await includes("Reading notes");
  await click(".generation-composer button:has(.lucide-workflow):not([aria-label])");
  await includes("Translate to Chinese");
  if (process.env.COVE_TASK_MODEL_DIR) {
    await until(
      "performance.getEntriesByType('resource').some(r=>new URL(r.name).pathname.endsWith('/local-suggestions/prepare-model'))",
    );
    assert.equal(
      await evaluate(
        "performance.getEntriesByType('resource').some(r=>new URL(r.name).pathname.endsWith('/local-suggestions/transform'))",
      ),
      false,
    );
    assert.equal(requests.length, 0);
  }
  await fill('[placeholder^="Review model output"]', "\u624b\u52a8\u7ffb\u8bd1\u7684\u7ed3\u679c");
  await button("Use result");
  await includes("Review the next step.");
  await fill('[placeholder^="Review model output"]', "Short summary");
  await button("Use result");
  await includes("Reading list");
  assert.equal(await evaluate("document.querySelector('[aria-label=Passage]').value"), "Short summary");
  await snapshot("task-plan");
  await close();
  assert.equal(
    await evaluate("document.querySelector('#generation-input').value"),
    "English article about autumn",
  );
  await api("/api/local-suggestions/save", "POST", {
    memory: { scope: "global", text: "\u6253\u8f66\u8d39\u5f52\u5165\u4ea4\u901a\u7c7b" },
  });
  const earlier = await api("/api/conversations", "POST", { title: "Orchard decisions" });
  await fill("#generation-input", "Orchard");
  await tasks();
  await button("Recall");
  await button("Search");
  await includes("Orchard decisions");
  await snapshot("task-recall");
  await click('[aria-label="Select Orchard decisions"]');
  await button("Use selected excerpts");
  await button("Add result to draft");
  const recalled = await evaluate("document.querySelector('#generation-input').value");
  assert(recalled.includes("Orchard decisions") && !recalled.startsWith("Orchard\n\nOrchard\n"));
  await fill(
    "#generation-input",
    "\u4ee5\u540e\u6211\u53d1\u82f1\u6587\u6280\u672f\u6587\u7ae0\uff0c\u7ffb\u8bd1\u6210\u4e2d\u6587\uff0c\u603b\u7ed3\uff0c\u7136\u540e\u6536\u85cf",
  );
  await includes("Create skill");
  await click(".generation-composer button:has(.lucide-workflow):not([aria-label])");
  await includes("Build a skill");
  assert(
    await evaluate(
      "Array.from(document.querySelectorAll('[role=dialog] input')).some(e=>e.value==='\u82f1\u6587\u6280\u672f\u6587\u7ae0')",
    ),
  );
  await close();
  assert.equal((await api("/api/local-suggestions/skills", "POST", {})).length, 1);
  assert(earlier.id);
  if (!folder) {
    // Exercise unrelated publishers and an incompatible lookalike without
    // checking out a package repository, depending on a store or a model.
    for (const [publisher, name, type] of [
      ["fir", "Trip planner", "string"],
      ["elm", "Home budget", "string"],
      ["oak", "Old account", "integer"],
    ]) {
      const properties = Object.fromEntries(["merchant", "date", "currency", "category", "notes"]
        .map((key) => [key, { type: "string" }]));
      properties.amount = { type };
      const manifest = {
        format: "cove.browser-app/1", publisher, app: publisher + "-notes", name,
        version: "1.2.3", entry: "index.html", capabilities: [], views: { panel: "index.html" },
        actions: [{
          name: "receipt.add", description: "Record a purchase",
          inputSchema: { type: "object", properties, required: ["merchant", "date", "amount", "currency"] },
        }, ...(publisher === "fir" ? [{
          name: "schedule.prepare", description: "Plan a visit", inputSchema: {
            type: "object", properties: Object.fromEntries(["title", "date", "time", "minutes"]
              .map((key) => [key, { type: "string" }])),
          },
        }] : [])],
      };
      const html = '<script src="/cove-sdk.js"></script><script type="module">await cove.ready;' +
        (publisher === "fir" ? 'cove.actions.register("schedule.prepare", async input => ({text:"Visit at " + input.time}));' : '') +
        'cove.actions.register("receipt.add", async input => ({text:"' + publisher +
        ' received " + input.currency + " " + input.amount + " at " + input.merchant}));</script>';
      const form = new FormData();
      form.set("file:manifest.json", new Blob([JSON.stringify(manifest)]), "manifest.json");
      form.set("file:index.html", new Blob([html]), "index.html");
      const { "Content-Type": _, ...upload } = headers;
      const r = await fetch(origin + "/api/browser-apps/import", { method: "POST", headers: upload, body: form });
      assert.equal(r.status, 200);
      await api("/api/browser-apps/install", "POST", { preview: (await r.json()).id, name, grants: [] });
    }
    const phrase = "\u6628\u5929\u5728\u57ce\u5e02\u51fa\u79df\u8f66\u6253\u8f66\u82b1\u4e86 38.50 \u5143\uff0c\u5e2e\u6211\u8bb0\u4e00\u7b14";
    await fill("#generation-input", phrase);
    await click(light);
    await includes("Choose an app to review this expense");
    await includes("Trip planner");
    await includes("Home budget");
    assert.equal(await evaluate("document.body.innerText.includes('Old account')"), false);
    assert.equal(await evaluate("document.body.innerText.includes('Save expense')"), false);
    assert.equal(await evaluate("!!document.querySelector('iframe')"), false);
    await snapshot("task-choose");
    await button("Home budget");
    await includes("CNY 38.50");
    assert.equal(await evaluate("!!document.querySelector('iframe')"), false);
    await snapshot("task-review");
    await button("Save expense");
    await includes("elm received CNY 38.50 at \u57ce\u5e02\u51fa\u79df\u8f66");
    assert.equal(await evaluate("document.querySelector('#generation-input').value"), phrase);
    assert.equal(await evaluate("performance.getEntriesByType('resource').some(r => new URL(r.name).origin !== location.origin)"), false);
    await snapshot("task-confirmed");
    await click("#generation-input");
  } else {
    await install("receipt-ledger", "Travel log");
    await install("calca", "Calca");
    await install("dayflow", "Dayflow");
    await install("reading-inbox", "Reading Inbox");
    await install("japanese-review-book", "Study cards");
    await fill("#generation-input", draft);
    await tasks();
    await includes("Open Travel log to review");
    await button("Review saved categories");
    await includes("Use category");
    await button("Use category");
    assert.equal(
      await evaluate("document.querySelector('[aria-label=Category]').value"),
      "\u4ea4\u901a\u7c7b",
    );
    assert.equal(await evaluate("document.querySelector('[aria-label=Amount]').value"), "38.50");
    await snapshot("task-receipt");
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const visibleAction = async (label) => {
      await until(
        "(() => { const b = [...document.querySelectorAll('[role=dialog] button:enabled')].find(b => b.innerText === " +
          JSON.stringify(label) +
          "); if(!b) return false; const r=b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)); })()",
      );
    };
    await visibleAction("Open Travel log to review");
    await snapshot("task-mobile-review");
    await button("Open Travel log to review");
    await until(
      "Array.from(document.querySelectorAll('button:enabled')).some(b=>b.innerText==='Confirm in Travel log')",
    );
    await visibleAction("Confirm in Travel log");
    await snapshot("task-mobile-confirm");
    await evaluate(
      "Array.from(document.querySelectorAll('button')).find(b=>b.innerText==='Confirm in Travel log').dispatchEvent(new MouseEvent('click',{detail:2,bubbles:true}))",
    );
    assert.equal(await evaluate("document.body.innerText.includes('Saved receipt:')"), false);
    await close();
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await tasks();
    await includes("Open Travel log to review");
    await button("Review saved categories");
    await includes("Use category");
    await button("Use category");
    await button("Open Travel log to review");
    await until(
      "Array.from(document.querySelectorAll('button:enabled')).some(b=>b.innerText==='Confirm in Travel log')",
    );
    await button("Confirm in Travel log");
    await includes("Saved receipt:");
    await snapshot("task-saved");
    await close();

    const spoken = "\u6628\u5929\u5728\u57ce\u5e02\u51fa\u79df\u8f66\u6253\u8f66\u82b1\u4e86 28.50 \u5143\uff0c\u5e2e\u6211\u8bb0\u4e00\u7b14";
    await fill("#generation-input", "\u6628\u5929\u5728\u661f\u5df4\u514b\u82b1\u4e8638\u5143");
    await until("!!document.querySelector('button[aria-label=Tasks][aria-description]')");
    assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Suggestions on this Mac\"]')"), false);
    await fill("#generation-input", spoken);
    const composerPosition = () => evaluate(
      "['#generation-input','.generation-composer__send'].map(s=>Math.round(document.querySelector(s).getBoundingClientRect().top))",
    );
    const before = await composerPosition();
    await until("!!document.querySelector(" + JSON.stringify(light) + ")");
    assert.deepEqual(await composerPosition(), before, "A suggestion moved the input or Send");
    assert(await evaluate("document.activeElement.id === 'generation-input'"));
    assert.equal(await evaluate("document.body.innerText.includes('Save expense')"), false);
    await click(light);
    await includes("Save expense");
    assert.equal(await evaluate("!!document.querySelector('iframe')"), false);
    assert.equal(await evaluate("document.body.innerText.includes('\u4ea4\u901a\u7c7b')"), false);
    await button("Find saved category", false);
    await includes("From memory");
    await snapshot("task-expense-card");
    await button("Edit", false);
    await fill('[aria-label="Amount"]', "28.25");
    assert.equal(await evaluate("document.querySelector('[aria-label=Category]').value"), "\u4ea4\u901a\u7c7b");
    await button("Apply changes");
    await includes("CNY 28.25");
    await button("Save expense", false);
    await includes("Saved receipt: CNY 28.25");
    await until("document.activeElement.id === 'generation-input'");
    assert.equal(await evaluate("document.querySelector('#generation-input').value"), spoken);
    await button("View ledger", false);
    await until("!!document.querySelector('.app-panel-name')");
    await click('button[aria-label="Close app panel"]');
    await click(light);
    await includes("Saved receipt: CNY 28.25");
    assert.equal(await evaluate("document.body.innerText.includes('Save expense')"), false);
    assert.equal(requests.length, 0);

    for (const [line, amount] of [
      ["\u5b9e\u4ed8 \uffe51,280.00\u5143\uff0c\u542b\u670d\u52a1\u8d39 50\u5143", "1280.00"],
      ["\u5b9e\u4ed8 \uffe51.2\u4e07\u5143", "12000"],
      ["\u5b9e\u4ed8 \uffe538\u57575\uff08\u542b\u914d\u9001\u8d39\uff09", "38.50"],
      ["\u539f\u4ef745\u5143\uff0c\u4f18\u60e05\u5143\uff0c\u5b9e\u4ed840\u5143", "40"],
      ["\u5b9e\u4ed8 \uffe588.00\n\u9000\u6b3e \uffe520.00", ""],
    ]) {
      await fill("#generation-input", "\u5546\u6237\uff1aCafe\n2026-12-19\n" + line + "\n\u8bb0\u8d26");
      await tasks();
      await includes("Open Travel log to review");
      assert.equal(await evaluate("document.querySelector('[aria-label=Amount]').value"), amount);
      await button("Open Travel log to review");
      await includes("Confirm in Travel log");
      const review = '[role=dialog] [role=checkbox][aria-label="Confirm reviewed details"]';
      const canSave =
        "Array.from(document.querySelectorAll('button:enabled')).some(b=>b.innerText==='Confirm in Travel log')";
      assert.equal(await evaluate(canSave), false);
      if (!amount) {
        await includes("Refund or credit detected");
        assert(await evaluate("document.querySelector(" + JSON.stringify(review) + ").disabled"));
        await fill("[aria-label=Amount]", "-20.00");
      }
      await click(review);
      await until(canSave);
      if (amount === "1280.00") {
        await fill("[aria-label=Amount]", "1280");
        assert.equal(await evaluate(canSave), false);
        await fill("[aria-label=Amount]", amount);
        await click(review);
        await until(canSave);
      }
      await button("Confirm in Travel log");
      await includes("Saved receipt: CNY " + (amount || "-20.00"));
      await snapshot("task-amount-" + (amount || "refund"));
      await close();
    }
    await tasks();
    await chooseFrontOption(click, "Choose a task", "calculate", "[role=dialog]");
    await includes("Open Calca to review");
    await button("Open Calca to review");
    await until(
      "Array.from(document.querySelectorAll('button:enabled')).some(b=>b.innerText==='Confirm in Calca')",
    );
    await button("Confirm in Calca");
    await includes("Comparison prepared.");
    await close();
    for (const [name, step, text, success] of [
      ["Reading Inbox", "reading", "Field notes\nA sample passage", "Saved clipping"],
      ["Study cards", "japanese", "Q: \u99c5\nA: station", "Question saved."],
    ]) {
      await fill("#generation-input", text);
      await tasks();
      await chooseFrontOption(click, "Choose a task", step, "[role=dialog]");
      await includes("Open " + name + " to review");
      await button("Open " + name + " to review");
      await until(
        "Array.from(document.querySelectorAll('button:enabled')).some(b=>b.innerText===" +
          JSON.stringify("Confirm in " + name) +
          ")",
      );
      await button("Confirm in " + name);
      await includes(success);
      await snapshot("task-" + step);
      await close();
    }
  }
  assert.equal(requests.length, 0);
  await fill(
    "#generation-input",
    "\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u534a\u5f00\u4f1a\uff0c\u65f6\u957f45\u5206\u949f",
  );
  await tasks();
  await includes("Download calendar file");
  assert.equal(await evaluate("document.querySelector('[role=dialog] input[aria-label=\"Local start time\"]').value"), "15:30");
  await snapshot("task-calendar");
  const downloadPath = join(dataDir, "task-downloads");
  await mkdir(downloadPath);
  await cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath });
  await button("Download calendar file");
  await includes("Calendar file prepared.");
  let calendar;
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      calendar = await readFile(join(downloadPath, "event.ics"), "utf8");
      break;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.match(calendar, /DTSTART:\d{8}T153000\r\nDURATION:PT45M/);
  assert.equal(requests.length, 0);
  await close();

  if (folder) {
    await tasks();
    await includes("Open Dayflow to review");
    await button("Open Dayflow to review");
    await until(
      "Array.from(document.querySelectorAll('button:enabled')).some(b=>b.innerText==='Confirm in Dayflow')",
    );
    await button("Confirm in Dayflow");
    await includes("Check the proposed event and save it in Dayflow.");
    assert(await evaluate("!!document.querySelector('[role=dialog] iframe')"));
    await until("document.querySelector('[role=dialog] iframe').getBoundingClientRect().height >= 450");
    assert.equal(await evaluate("!!document.querySelector('[role=dialog] [role=status] .lucide-check')"), false);
    await snapshot("task-dayflow");
    await close();
    assert.equal(requests.length, 0);
  }
  let proposal = 0;
  for (const [draft, expected, reminder] of [
    [
      "\u660e\u5929\u4e0b\u5348\u4e24\u70b9\u5f00\u4f1a\uff0c\u5f00\u4e00\u4e2a\u5c0f\u65f6\uff0c\u63d0\u524d15\u5206\u949f\u63d0\u9192\u6211",
      "T140000 DURATION:PT60M",
      "TRIGGER:-PT15M",
    ],
    [
      "\u628a\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u7684\u4f1a\u8bae\u63a8\u8fdf\u4e00\u5c0f\u65f6\uff0c\u4f1a\u8bae\u65f6\u957f\u4fdd\u630130\u5206\u949f",
      "T160000 DURATION:PT30M",
    ],
    [
      "\u8bf7\u628a\u660e\u5929\u4e0b\u5348\u4e24\u70b9\u7684\u4f1a\u8bae\u6539\u5230\u4e0b\u5348\u56db\u70b9\uff0c\u65f6\u957f45\u5206\u949f",
      "T160000 DURATION:PT45M",
    ],
    [
      "\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u534a\u5f00\u4ea7\u54c1\u5468\u4f1a\uff0c\u5f00\u4e00\u4e2a\u5c0f\u65f6",
      "T153000 DURATION:PT60M",
    ],
    ["\u4e0b\u5468\u4e00\u4e0b\u5348\u4e24\u70b9\u5230\u4e09\u70b9\u5f00\u4f1a", "T140000 DURATION:PT60M"],
  ]) {
    await fill("#generation-input", draft);
    await click(light);
    await includes("Plan an event");
    await button("Plan an event");
    await includes("Download calendar file");
    const confirm = '[role=dialog] [role=checkbox][aria-label="Confirm reviewed details"]';
    if (await evaluate("!!document.querySelector(" + JSON.stringify(confirm) + ")")) {
      assert(
        await evaluate(
          "Array.from(document.querySelectorAll('[role=dialog] button:disabled')).some(b => b.innerText === 'Download calendar file')",
        ),
      );
      await click(confirm);
    }
    const directory = join(downloadPath, "proposal-" + proposal++);
    await mkdir(directory);
    await cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: directory });
    await button("Download calendar file");
    await includes("Calendar file prepared.");
    const file = join(directory, "event.ics");
    for (let attempt = 0; attempt < 50; attempt++) {
      if (await readFile(file, "utf8").catch(() => "")) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert((await readFile(file, "utf8")).includes(expected.replace(" ", "\r\n")));
    if (reminder) assert((await readFile(file, "utf8")).includes(reminder));
    await close();
  }
  assert.equal(requests.length, 0);
  // Only an explicit Send to the loopback fixture should produce provider traffic.
  await fill("#generation-input", folder ? "Selection fixture" : "Compare trains and buses.");
  await until("!!document.querySelector('button[aria-label=\"Send message\"]:enabled')");
  await click('button[aria-label="Send message"]');
  await until(
    "!!document.querySelector('[data-answer-source] p') && !document.querySelector('button[aria-label=\"Stop generation\"]')",
  );
  if (!folder) {
    const followUp = "Which would you choose and why?";
    await until("document.querySelector('#generation-input').placeholder === " + JSON.stringify(followUp));
    await click("#generation-input");
    await snapshot("task-placeholder");
    for (const type of ["keyDown", "keyUp"]) {
      await cdp("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    }
    assert.equal(await evaluate("document.querySelector('#generation-input').value"), followUp);
    assert.equal(requests.length, 1);
    await snapshot("task-inserted");
    await fill("#generation-input", "Schedule a meeting tomorrow at 15:30");
    await click('button[aria-label="Send message"]');
    await click('button[data-app-suggestion="task"][aria-label="Plan an event"]');
    await includes("Open Trip planner to review");
    assert.equal(await evaluate("document.querySelector('[role=dialog] input[aria-label=\"Local start time\"]').value"), "15:30");
    assert.equal(await evaluate("!!document.querySelector('iframe')"), false);
    assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Task views\"]')"), false);
    await snapshot("task-after-submit");
    await button("Open Trip planner to review");
    await until("Array.from(document.querySelectorAll('button:enabled')).some(b=>b.innerText==='Confirm in Trip planner')");
    await button("Confirm in Trip planner");
    await includes("Visit at 15:30");
    await close();
    assert.equal(requests.length, 2);
  }
  const upstream = requests.length;
  assert(upstream > 0);
  const quote = await evaluate(`(()=>{
    const p=document.querySelector('[data-answer-source] p');
    const range=document.createRange();range.selectNodeContents(p);
    const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
    p.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));return selection.toString().trim();
  })()`);
  await until("!!document.querySelector('[aria-label=\"Selected text actions\"] .lucide-workflow')");
  await click('[aria-label="Selected text actions"] button:has(.lucide-workflow)');
  await includes("Selected text");
  await until("!!document.querySelector('[role=dialog] textarea')");
  assert.equal(await evaluate("document.querySelector('[role=dialog] textarea').value"), quote);
  await snapshot("task-selection");
  await close();
  await evaluate(
    "(()=>{const t=document.querySelector('#generation-input');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,'');t.dispatchEvent(new Event('input',{bubbles:true}));})()",
  );
  await until("document.querySelector('#generation-input').value===''");
  await loadPage("Page.navigate", { url: origin + "/?surface=quick-panel" });
  await until("!!document.querySelector('#quick-panel-input:enabled')");
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 440,
    height: 680,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evaluate("window.dispatchEvent(new Event('cove-quick-panel-focus'))");
  const detail = {
    id: "00000000-0000-0000-0000-000000000001",
    text: draft,
    imagePNG:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNo+A8AAgIBgG5WixMAAAAASUVORK5CYII=",
  };
  if (ocrFixtures) {
    const dir = ocrFixtures;
    const rows = JSON.parse(await readFile(join(dir, "ocr.json"), "utf8"));
    detail.text = rows.find((row) => row.name === "ride").text;
    detail.imagePNG = (await readFile(join(dir, "ride.png"))).toString("base64");
  }
  await evaluate(
    "window.dispatchEvent(new CustomEvent('cove-quick-panel-import',{cancelable:true,detail:" +
      JSON.stringify(detail) +
      "}))",
  );
  await includes("Record a receipt");
  assert(
    await evaluate(`(() => {
      const input = document.querySelector("textarea").getBoundingClientRect();
      const hint = document.querySelector('[aria-label="Dismiss task"]').getBoundingClientRect();
      return input.width > innerWidth / 2 && hint.bottom <= input.top;
    })()`),
    "Quick Panel suggestions must leave a full row for editing",
  );
  await snapshot("task-quick");
  await button("Record a receipt", false);
  await includes("Review saved categories");
  assert(await evaluate("document.documentElement.scrollWidth<=innerWidth"));
  assert.equal(await evaluate("document.querySelector('[aria-label=Amount]').value"), "38.50");
  await close();
  assert.equal(requests.length, upstream);
}
