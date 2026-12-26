import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";

const turns = Number(process.env.COVE_HISTORY_TURNS ?? 500);
assert(Number.isSafeInteger(turns) && turns >= 500);
const pageTurns = 40;
const single = process.env.COVE_BROWSER_SCENARIO === "long-history-single";

// Populate the harness's disposable database without incurring 500 Provider
// requests. Keep the search triggers intact and vary the height of saved replies.
export function seedHistory(dataDir, conversationId) {
  const db = new DatabaseSync(path.join(dataDir, "cove.sqlite"));
  const questions = [];
  try {
    db.function("cove_search_text", bytes => Buffer.from(bytes).toString().toLowerCase());
    db.exec("PRAGMA busy_timeout=3000; BEGIN");
    const insert = db.prepare("INSERT INTO messages (id,conversation_id,role,body,created_at) VALUES (?,?,?,?,?)");
    let time = BigInt(Date.now() - turns * 2000) * 1_000_000n;
    for (let i = 1; i <= turns; i++) {
      const id = randomUUID();
      questions.push(id);
      const answer = i % 5 === 0
        ? "Check the **tide tables** before leaving.\n\n- Mark the high water line.\n- Note the wind direction.\n- Keep a dry route back."
        : "Record the time, weather and **shoreline** at each stop.";
      insert.run(id, conversationId, "user", `What should I record at stop ${i}?`, time);
      insert.run(randomUUID(), conversationId, "assistant", answer, time + 1_000_000_000n);
      time += 2_000_000_000n;
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
  return questions;
}

// Observe the actual responses. Fetching a second copy to count messages
// would hide duplicate requests and warm the next measurement.
function observeHistory(socket, cdp, conversationId) {
  const responses = [];
  const capture = event => {
    const { method, params } = JSON.parse(event.data);
    if (method !== "Network.responseReceived") return;
    const url = new URL(params.response.url);
    if (url.pathname === "/api/conversations/" + conversationId)
      responses.push({ requestId: params.requestId, query: url.searchParams });
  };
  socket.addEventListener("message", capture);
  return {
    responses,
    stop: () => socket.removeEventListener("message", capture),
    async read(index) {
      const { body, base64Encoded } = await cdp("Network.getResponseBody", {
        requestId: responses[index].requestId,
      });
      const bytes = Buffer.from(body, base64Encoded ? "base64" : "utf8");
      const { messages, history_index } = JSON.parse(bytes.toString());
      return { bytes: bytes.length, messages, indexSize: history_index?.length };
    },
  };
}

// Cache-disabled navigations reuse the same running service and browser.
// Mark readiness inside the document so polling and CDP round trips do not
// get counted in the time to the first frame with the latest answer visible.
async function measureOpening({ cdp, evaluate, reloadPage, until, atLatest, history, baseline }) {
  await cdp("Network.enable");
  await cdp("Network.setCacheDisabled", { cacheDisabled: true });
  const { identifier } = await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: `requestAnimationFrame(function frame() {
      if (${atLatest}) performance.mark("latest-visible");
      else requestAnimationFrame(frame);
    })`,
  });
  try {
    const durations = [];
    for (let sample = 1; sample <= 5; sample++) {
      history.responses.length = 0;
      await reloadPage();
      await until('performance.getEntriesByName("latest-visible").length > 0');
      await until(baseline
        ? `document.querySelectorAll("[data-timeline-marker]").length === ${turns}`
        : `!!document.querySelector('[data-total-turns="${turns}"]')`);
      await until(atLatest);
      if (single) await until(`!!document.querySelector("[data-model-picker] input")`);
      const opening = await evaluate(`(async () => {
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        const js = performance.getEntriesByType("resource")
          .filter(entry => new URL(entry.name).pathname.endsWith(".js"));
        return {
          latestVisibleMs: Math.round(performance.getEntriesByName("latest-visible")[0].startTime),
          markers: document.querySelectorAll("[data-timeline-marker]").length,
          jsRequests: js.length,
          scripts: js.map(entry => new URL(entry.name).pathname.split("/").pop()),
          jsDecodedBytes: js.reduce((sum, entry) => sum + entry.decodedBodySize, 0),
        };
      })()`);
      if (sample === 1) console.log("Initial scripts", opening.scripts);
      if (!single) assert.equal(opening.jsRequests, 1, "Plain history eagerly loaded additional rendering scripts");
      assert(opening.jsDecodedBytes > 0, "Did not measure the Chat Surface scripts");
      assert.equal(history.responses.length, 1, "Opening history should need one detail request");
      const { bytes, messages, indexSize } = await history.read(0);
      if (!baseline) {
        assert(opening.jsDecodedBytes <= (single ? 1_150_000 : 1_100_000), "Initial JavaScript budget exceeded");
        assert(bytes <= 64 * 1024, "Synthetic first page exceeded its transfer budget");
        durations.push(opening.latestVisibleMs);
        assert.equal(history.responses[0].query.get("turns"), String(pageTurns));
        assert.equal(history.responses[0].query.get("compact"), "1");
        assert.equal(indexSize, pageTurns);
        assert(opening.markers > 0 && opening.markers <= pageTurns);
      } else {
        assert.equal(indexSize, turns);
      }
      assert.equal(messages.length, pageTurns * 2);
      assert.equal(messages.at(-2).body, `What should I record at stop ${turns}?`);
      console.log("Opening history", JSON.stringify({
        sample, ...opening, historyRequests: history.responses.length,
        indexSize, historyDecodedBytes: bytes, messages: messages.length,
      }));
    }
    if (!baseline) assert(durations.sort((a, b) => a - b)[2] < 500, "Median history opening exceeded 500 ms");
  } finally {
    await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    await cdp("Network.setCacheDisabled", { cacheDisabled: false });
  }
}

// ScriptDuration is cumulative main-thread work, not per-keystroke latency.
// Print it for paired runs without imposing machine-specific timing limits.
async function measureTyping({ cdp, evaluate, click }) {
  await click("#generation-input");
  await cdp("Performance.enable");
  const metrics = async () => Object.fromEntries(
    (await cdp("Performance.getMetrics")).metrics.map(m => [m.name, m.value]),
  );
  const input = count => evaluate(`(async () => {
    const field = document.querySelector("#generation-input");
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    for (let i = 0; i < ${count}; i++) {
      await new Promise(requestAnimationFrame);
      set.call(field, field.value + "x");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await new Promise(requestAnimationFrame);
    return field === document.activeElement && field.value;
  })()`);
  await input(6);
  for (let round = 1; round <= 3; round++) {
    const before = await metrics();
    const draft = await input(30);
    const after = await metrics();
    assert.equal(draft, "x".repeat(6 + round * 30), "Input lost focus or dropped characters");
    console.log(`${turns} turns, 30 input events, milliseconds`, Object.fromEntries(
      ["ScriptDuration", "TaskDuration", "LayoutDuration", "RecalcStyleDuration"].map(
        key => [key, Math.round(1000 * (after[key] - before[key]))],
      ),
    ));
  }
  await cdp("Performance.disable");
}

async function checkExport({ cdp, evaluate, until, click, dataDir, questions }) {
  const downloads = path.join(dataDir, "downloads");
  await mkdir(downloads);
  await cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  await click(".conversation--selected + .conversation-actions button");
  const download = `[...document.querySelectorAll('[role="menuitem"]')].find(node => node.textContent.trim() === "Download")`;
  await until(`!!${download}`);
  await evaluate(`${download}.click()`);
  const json = `[...document.querySelectorAll('.conversation-dialog__actions--download button')].find(node => node.textContent.trim() === "Download as JSON")`;
  await until(`!!${json}`);
  await evaluate(`${json}.click()`);
  let filename;
  for (let attempt = 0; attempt < 50 && !filename; attempt++) {
    await delay(100);
    filename = (await readdir(downloads)).find(file => file.endsWith(".json"));
  }
  assert(filename, "Conversation export did not download");
  const exported = JSON.parse(await readFile(path.join(downloads, filename), "utf8"));
  assert.equal(exported.messages.length, turns * 2);
  assert.deepEqual(exported.messages.filter(m => m.role === "user").map(m => m.id), questions);
  assert.equal(exported.history_index, undefined, "Export should contain a full transcript");
  console.log("Export verified:", exported.messages.length, "messages");
}

export async function runLongHistoryAcceptance({
  socket, cdp, evaluate, until, click, fill, snapshot, reloadPage, requests, dataDir, conversationId, baseline, send, api,
}) {
  const initialRequests = requests.length;
  const questions = seedHistory(dataDir, conversationId);
  const marker = id => `[data-timeline-marker="${id}"]`;
  const anchor = id => `[data-timeline-anchor="${id}"]`;
  const mounted = "document.querySelectorAll('.message-list article.message').length";
  const atLatest = `(() => {
    const list = document.querySelector(".message-list");
    if (!list || list.scrollHeight <= list.clientHeight) return false;
    const last = [...list.querySelectorAll("article.message--assistant")].at(-1);
    return !!list.querySelector('${anchor(questions.at(-1))}') && !!last &&
      last.getBoundingClientRect().bottom > list.getBoundingClientRect().top &&
      last.getBoundingClientRect().top < list.getBoundingClientRect().bottom &&
      list.scrollHeight - list.clientHeight - list.scrollTop < 3;
  })()`;
  const checkWindow = async label => {
    const count = await evaluate(mounted);
    console.log(`${label}: ${count} of ${turns * 2} messages mounted`);
    assert(count > 0 && count < turns, `${label} should mount only a window of history`);
  };

  async function checkTranscript() {
    await click('button[aria-label="Show full text transcript"]');
    await until(`document.querySelectorAll("[data-transcript-block]").length === ${Math.ceil(turns * 2 / 100)}`);
    assert(await evaluate(`document.querySelector("[data-transcript-block]:last-child").textContent.includes("stop ${turns}?")`));
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await until('!document.querySelector("[data-transcript-block]")');
    await checkWindow("After closing full text");
  }

  const history = observeHistory(socket, cdp, conversationId);
  await measureOpening({ cdp, evaluate, reloadPage, until, atLatest, history, baseline });
  if (baseline) console.log("Baseline messages mounted:", await evaluate(mounted));
  else await checkWindow("Latest");
  await measureTyping({ cdp, evaluate, click });
  await until(atLatest);
  assert.equal(requests.length, initialRequests, "Editing a draft should not submit a request");
  if (baseline) return history.stop();

  // Jump directly to an ordinal whose ID and title are not loaded yet.
  const jump = async i => {
    const outline = '[aria-label="Conversation outline"]';
    await click(outline + ' button[aria-expanded="false"]');
    await fill(outline + ' input[name="turn"]', String(i + 1));
    await click(outline + ' button[type="submit"]');
  };
  const middle = questions[Math.floor(turns / 2)];
  assert(await evaluate(`!document.querySelector('${anchor(middle)}')`));
  await jump(Math.floor(turns / 2));
  const atPrompt = id => `(() => {
    const article = document.querySelector('${anchor(id)}');
    const list = document.querySelector(".message-list");
    return article && Math.abs(article.getBoundingClientRect().top - list.getBoundingClientRect().top - 12) < 4;
  })()`;
  const atMiddle = atPrompt(middle);
  await until(atMiddle);
  await until(`!!document.querySelector('${marker(middle)}[aria-current="location"]')`);
  await checkWindow("Middle");
  const assertPaged = (responses, action) => {
    assert(responses.length >= 1 && responses.length <= 2, action + " should fetch at most two pages");
    for (const { query } of responses) {
      assert.equal(query.get("turns"), String(pageTurns), action + " fetched unbounded history");
      assert(query.has("start") || query.has("around"), action + " did not use a cursor");
    }
  };
  assertPaged(history.responses.slice(1), "Direct jump");
  console.log("Jump responses", history.responses.slice(1).map(r => r.query.get("start")));
  const targetPage = await history.read(1);
  assert(targetPage.messages.some(message => message.id === middle), "First page missed target");
  assert.equal(targetPage.messages.length, pageTurns * 2);
  assert.equal(targetPage.indexSize, pageTurns, "Older pages should return only their own segment");
  console.log("Direct jump", JSON.stringify({
    starts: history.responses.slice(1).map(r => r.query.get("start")),
    requests: history.responses.length - 1, firstPageBytes: targetPage.bytes, messages: targetPage.messages.length,
  }));
  if (single || process.env.COVE_HISTORY_MEASURE_ONLY === "1") {
    // Account for the first interaction after deferring the comparison editor.
    if (process.env.COVE_COMPARISON_INTENT === "1") {
      await evaluate(`document.querySelector(".model-selector__comparison-toggle").focus()`);
      await delay(150);
      assert(await evaluate(`!document.querySelector(".model-selector__chip")`), "Intent unexpectedly opened the picker");
      console.log("Comparison input intent: 150 ms focus before click");
    }
    const picker = await evaluate(`new Promise(resolve => {
      const start = performance.now();
      document.querySelector(".model-selector__comparison-toggle").click();
      requestAnimationFrame(function measure() {
        const inputs = [...document.querySelectorAll(".model-selector__chip .front-select__input")];
        if (inputs.length === ${single ? 1 : 2} && inputs.every(input => input.getBoundingClientRect().width > 0)
            && document.querySelector(".model-selector__add-button")?.getBoundingClientRect().width > 0)
          resolve(Math.round(performance.now() - start));
        else if (performance.now() - start > 5000) resolve(null);
        else requestAnimationFrame(measure);
      });
    })`);
    assert.notEqual(picker, null, "First use of comparison controls did not finish");
    console.log("Comparison ready ms", picker);
    if (turns >= 50000) {
      await cdp("HeapProfiler.collectGarbage");
      const heap = await cdp("Runtime.getHeapUsage");
      const articles = await evaluate(mounted);
      console.log("Stress result", JSON.stringify({ messages: turns * 2, articles, heapBytes: heap.usedSize }));
      assert(articles < 120, "A deep jump mounted too many messages");
      assert(heap.usedSize < 128 * 1024 * 1024, "History retained over 128 MiB of JavaScript heap");
    }
    if (turns >= 5000) await checkTranscript();
    return history.stop();
  }
  await snapshot("long-history-timeline");
  await click(".conversation-panel__latest");
  await until(atLatest);

  const list = await evaluate(`document.querySelector(".message-list").getBoundingClientRect().toJSON()`);
  const reading = `(() => {
    const list = document.querySelector(".message-list").getBoundingClientRect();
    const prompt = [...document.querySelectorAll("[data-timeline-anchor]")].find(el => {
      const top = el.getBoundingClientRect().top;
      return top >= list.top && top < list.bottom;
    });
    return prompt && { id: prompt.dataset.timelineAnchor, offset: prompt.getBoundingClientRect().top - list.top };
  })()`;
  // Scroll across the first page boundary with a real wheel gesture. Verify
  // the visible prompt itself, not a mounted overscan row or a placeholder.
  const wheel = deltaY => cdp("Input.dispatchMouseEvent", {
    type: "mouseWheel", x: list.left + 8, y: list.top + 100, deltaX: 0, deltaY,
  });
  const beforeWheel = history.responses.length;
  const earlier = questions.slice(turns - 2 * pageTurns, turns - pageTurns);
  await wheel(-12500);
  await until(`${JSON.stringify(earlier)}.includes(${reading}?.id)`);
  assertPaged(history.responses.slice(beforeWheel), "Scrolling to an earlier page");
  await checkWindow("Earlier page after scrolling");
  await click(".conversation-panel__latest");
  await until(atLatest);

  // Page the outline independently without moving the reading position.
  const outline = '[aria-label="Conversation outline"]';
  await click(outline + ' button[aria-expanded="false"]');
  await click(outline + ' form button:first-of-type');
  await until(`document.querySelector('[aria-label="Conversation outline"]').textContent.includes("stop ${turns - pageTurns}?")`);
  await snapshot("long-history-outline");
  await click(outline + ' form button:nth-of-type(2)');
  await until(`document.querySelector('[aria-label="Conversation outline"] button[aria-label="Mark decision · What should I record at stop ${turns}?"]') !== null`);
  await click(outline + ' button[aria-expanded="true"]');
  await until(atLatest);

  // Growing the composer should preserve the reading position.
  await wheel(-2000);
  await until(`!!document.querySelector(".conversation-panel__latest") && !${atLatest}`);
  await click("#generation-input");
  await until(reading);
  const previous = await evaluate(reading);
  const extra = "\nInclude the forecast.\nAdd the return route.\nCheck the tide tables.";
  await evaluate(`(() => {
    const field = document.querySelector("#generation-input");
    field.setSelectionRange(field.value.length, field.value.length);
  })()`);
  await cdp("Input.insertText", { text: extra });
  await until(`document.querySelector(".message-list").clientHeight < ${list.height - 12}`);
  await snapshot("long-history-reading");
  const current = await evaluate(reading);
  assert.equal(current?.id, previous.id, "Editing a draft moved the reader to another turn");
  assert(Math.abs(current.offset - previous.offset) < 4, "The reading anchor shifted after resizing");

  const beforeFull = history.responses.length;
  if (turns >= 5000) {
    await checkTranscript();
  } else {
    await click('button[data-history-mode="window"]');
    await until(`${mounted} === ${turns * 2}`);
    await click('button[data-history-mode="all"]');
    await until(`${mounted} < ${turns} && !!document.querySelector('button[data-history-mode="window"]')`);
    await checkWindow("After switching back");
  }
  assert.equal(history.responses.length, beforeFull + 1, "Full history should load in a single request");
  assert.equal((await history.read(beforeFull)).messages.length, turns * 2);
  const sameLine = `(() => {
    const before = ${JSON.stringify(previous)};
    const after = ${reading};
    return after?.id === before.id && Math.abs(after.offset - before.offset) < 4;
  })()`;
  await until(sameLine);
  assert.equal(await evaluate("document.querySelector('#generation-input').value"), "x".repeat(96) + extra);
  if (turns < 5000) {
    // Move to a different page while the complete transcript is mounted.
    // Compact mode must fetch the new reading position, not the old viewport.
    const remote = questions[112];
    await click('button[data-history-mode="window"]');
    await until(`${mounted} === ${turns * 2}`);
    await click(marker(remote));
    await until(atPrompt(remote));
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: list.left + 8, y: list.top + 100 });
    await until('!document.querySelector("[data-timeline-preview]")');
    await click('button[data-history-mode="all"]');
    await until(`!!document.querySelector('button[data-history-mode="window"]') && ${atPrompt(remote)}`);
    await checkWindow("Moved in full history, then compacted");
    assert.equal(await evaluate("document.querySelector('#generation-input').value"), "x".repeat(96) + extra);
  }

  await fill("#generation-input", "");
  await jump(Math.floor(turns / 2));
  await until(atMiddle);
  await until(`JSON.parse(localStorage.getItem('cove.reading.' + ${JSON.stringify(conversationId)}) ?? 'null')?.key === ${JSON.stringify(middle)}`);
  history.responses.length = 0;
  await reloadPage();
  await until(atMiddle);
  await checkWindow("Restored after reload");
  assertPaged(history.responses.slice(1), "Restoring a reading position");
  // Move the reading line onto an answer. Restoring its paragraph requires
  // an around cursor because only prompts are present in the compact index.
  const answer = targetPage.messages[targetPage.messages.findIndex(m => m.id === middle) + 1];
  const answerOffset = `(() => {
    const block = document.querySelector('[data-saved-message="${answer.id}"] p');
    return block && block.getBoundingClientRect().top - document.querySelector(".message-list").getBoundingClientRect().top;
  })()`;
  const saved = `JSON.parse(localStorage.getItem('cove.reading.' + ${JSON.stringify(conversationId)}) ?? 'null')`;
  await wheel((await evaluate(answerOffset)) - 6);
  await until(`${saved}?.key === "${answer.id}"`);
  const offset = await evaluate(answerOffset);
  history.responses.length = 0;
  await reloadPage();
  await until(`Math.abs((${answerOffset} ?? Infinity) - ${offset}) < 4`);
  await checkWindow("Restored assistant paragraph");
  assertPaged(history.responses.slice(1), "Restoring an assistant paragraph");
  assert(history.responses.some(({query}) => query.get("around") === answer.id));
  await click(".conversation-panel__latest");
  await until(atLatest);
  await until(`${saved} === null`);

  // No resident middle page or reading marker may satisfy this search.
  history.responses.length = 0;
  await reloadPage();
  await until(atLatest);
  assert.equal(history.responses.length, 1);
  const stop = Math.floor(turns / 2) + 1;
  await fill(".conversation-list__search input", `record at stop ${stop}?`);
  await until(`document.querySelector(".conversation-list")?.textContent.includes("stop ${stop}?")`);
  await click(".conversation-row .conversation");
  await until(atMiddle);
  await checkWindow("Uncached search hit");
  assertPaged(history.responses.slice(1), "Navigating to an off-page search result");
  history.stop();
  await cdp("Network.disable");
  await checkExport({ cdp, evaluate, until, click, dataDir, questions });
  await until(atMiddle);
  await checkWindow("After export");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 });
  await until(atMiddle);
  await until("document.documentElement.scrollWidth <= innerWidth");
  await snapshot("long-history-search-390");
  assert.equal(requests.length, initialRequests, "Browsing history should not contact a Provider");

  // Transition from long saved history to a real streamed comparison. Browsing
  // a different reply must never silently change the next prompt.
  await send("Compare the two routes back.");
  await until(`!!document.querySelector('[data-total-turns="${turns + 1}"]')`);
  await until(`!!document.querySelector('[data-next-context="choice"]')`);
  await checkWindow("After comparison");
  await fill("#generation-input", "Which route should I use?");
  await click('.model-comparison-grid__switcher [role="radio"]:last-child');
  await until(`document.querySelector('[data-use-viewed]')?.getAttribute("aria-label").includes("model-two")`);
  await click("[data-use-viewed]");
  await until(`!!document.querySelector('[data-next-context="selected"]')`);
  await click('.model-comparison-grid__switcher [role="radio"]:first-child');
  await until(`document.querySelector('[data-use-viewed]')?.getAttribute("aria-label").includes("model-one")`);
  const last = (await api("/api/conversations/" + conversationId)).generation_batches.at(-1);
  assert.equal(last.selected_generation_id, last.targets[1].generation.id);
  await snapshot("long-history-chosen-390");
  await click('.conversation-panel__skip-context');
  await until(`!!document.querySelector('[data-next-context="skipped"]') && !!document.querySelector('button[aria-label="Send message"]:enabled')`);
  assert.equal(await evaluate("document.querySelector('#generation-input').value"), "Which route should I use?");
  assert.equal(requests.length, initialRequests + 2, "Choosing or skipping sent extra Provider requests");
}
