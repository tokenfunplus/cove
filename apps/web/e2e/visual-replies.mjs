import assert from "node:assert/strict";
import studioSample from "../../../packages/api-contract/fixtures/visual-studio.json" with { type: "json" };
import visualSample from "../../../packages/api-contract/fixtures/visual-reply.json" with { type: "json" };
import { markVisibleAction } from "./visible-action.mjs";

export function visualReplyFixture(prompt) {
  if (prompt === "Print studio fixture" || prompt === "Update studio fixture") {
    const model = structuredClone(studioSample);
    model.children.push({ id: "seven", type: "Action", action: "set", target: "hours", value: 7 });
    if (prompt === "Update studio fixture") model.children[1].children[0].value = 8;
    return "Studio estimate.\n\n```cove-ui\n" + JSON.stringify(model) + "\n```";
  }
  if (prompt === "Unsupported layout fixture") {
    return 'An **alternative**.\n\n```cove-ui\n{"cove_ui":2,"type":"Unknown","fallback":"Walk along the bay."}\n```';
  }
  if (prompt === "Interactive weekend fixture") {
    return "Adjust the plan.\n\n```cove-ui\n" + JSON.stringify(visualSample) + "\n```";
  }
  if (/names/i.test(prompt)) return [
    "Three names for a quiet Sunday by the sea.",
    "",
    "1. **Between Tides** — A quiet hour between weeks, with room for a new story.",
    "2. **The Early Edition** — A nod to Sunday papers and the first pot of coffee.",
    "3. **Still Water** — A calm place to return to, one page at a time.",
  ].join("\n");
  if (/meeting/i.test(prompt)) return [
    "## Sunday at the boathouse",
    "",
    "- **9:00–9:10** Coffee and introductions",
    "- **9:10–9:50** Read together in silence",
    "- **9:50–10:00** Share a favorite line",
  ].join("\n");
  return [
    "## A seat by the water",
    "We meet at the boathouse on Sundays at nine. Whoever arrives first opens the windows and puts the kettle on.",
    "For an hour, the only sounds are the turn of a page and the water under the floorboards.",
    "Share a line if you like. Or just walk home with a better sentence in your head.",
    "See you by the water,  \nThe Sunday Reading Club",
  ].join("\n\n");
}

export async function runVisualReplies({
  api, cdp, evaluate, until, click, fill, snapshot, assertLayout, reloadPage, requests, pause, axeSource,
}) {
  const input = "document.querySelector('#generation-input')";
  async function size(width = 1440) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width, height: width < 768 ? 844 : 980, deviceScaleFactor: 1, mobile: width < 768,
    });
    await pause(350);
    await assertLayout("Chat at " + width);
  }
  async function button(label, scope = "body") {
    assert(await markVisibleAction(cdp, scope + " button", label, "data-test-click"), "Missing action: " + label);
    await click("[data-test-click]");
    await evaluate("document.querySelector('[data-test-click]')?.removeAttribute('data-test-click')");
  }
  async function audit(selector) {
    if (!await evaluate("!!window.axe")) await evaluate(axeSource);
    const issues = await evaluate(`axe.run(document.querySelector(${JSON.stringify(selector)}), {
      runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa'] },
    }).then(r => r.violations.filter(v => ['critical','serious'].includes(v.impact))
      .map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })))`);
    assert.deepEqual(issues, [], "Accessibility findings in " + selector);
  }
  async function send(prompt, expected) {
    await fill("#generation-input", prompt);
    await click('button[aria-label="Send message"]');
    await until("!!document.querySelector(" + JSON.stringify(expected) +
      ") && !document.querySelector('button[aria-label=\"Stop generation\"]')");
    await pause(450);
  }
  async function newChat(title) {
    const chat = await api("/api/conversations", "POST", { title });
    await reloadPage();
    await until("!!document.querySelector('.conversation-welcome')");
    return chat.id;
  }

  await size(320);
  await snapshot("small-welcome");
  await size();
  await button("Explore");
  await snapshot("explore");
  await audit('[aria-label="Explore visual replies"]');
  await click('[aria-label="Explore visual replies"] button');
  await until(input + ".value.slice(" + input + ".selectionStart," + input + ".selectionEnd) === 'our seaside reading club'");
  assert.equal(requests.length, 0);
  const richScripts = () => evaluate(`performance.getEntriesByType("resource")
    .filter(e => /\\/chunk-(RichReply|index)\\.js$/.test(new URL(e.name).pathname))
    .map(e => ({ name: new URL(e.name).pathname, bytes: e.decodedBodySize, ms: Math.round(e.duration) }))`);
  assert.deepEqual(await richScripts(), [], "Reading tools loaded before the first eligible answer");
  await send("Suggest three names for our seaside reading club.", "[data-rich-reply=ideas]");
  const scripts = await richScripts();
  assert(scripts.some(script => script.name.endsWith("chunk-RichReply.js")));
  console.log("First visual reply scripts", JSON.stringify(scripts));
  await snapshot("ideas");
  await audit("[data-rich-reply=ideas]");
  await click('[role="radio"][aria-label="The Early Edition"]');
  await button("Save idea");
  await click('button[aria-label="Chat highlights"]');
  await until("document.querySelector('[role=dialog]').textContent.includes('The Early Edition')");
  await click('button[aria-label="Close highlights"]');
  await button("More like this");
  await until(input + ".value.includes('The Early Edition')");
  assert.equal(requests.length, 1);
  await fill("#generation-input", "");
  await button("Original text");
  await until("!!document.querySelector('[data-rich-reply=ideas] ol')");
  await button("Show ideas");
  await size(390);
  await snapshot("mobile-ideas");
  await size();
  await newChat("Our first Sunday together");
  await send("Plan our first meeting at the boathouse from 9 to 10.", "[data-rich-reply=agenda]");
  await click('[aria-label="Live agenda"] [role="checkbox"]');
  await button("1½ hrs");
  await until("document.querySelector('[aria-label=\"Live agenda\"]').textContent.includes('10:30')");
  await snapshot("agenda");
  await audit("[data-rich-reply=agenda]");
  await click('button[aria-label="Toggle day / night edition"]');
  await snapshot("agenda-night");
  await size(320);
  await snapshot("small-agenda");
  await size();
  await click('button[aria-label="Toggle day / night edition"]');
  await button("Make a checklist");
  await until(input + ".value.includes('10:30')");
  assert.equal(requests.length, 2);
  await fill("#generation-input", "");

  await newChat("A weekend on the coast");
  const board = '[data-visual-reply="2"]';
  await send("Interactive weekend fixture", board);
  assert(requests.at(-1).messages.some(m => m.role === "system" && m.content.includes("cove_ui 2")));
  await button("Set Spending limit to 450", board);
  await button("Fit to limit", board);
  await until(`document.querySelector('output[aria-label="Remaining"]').textContent === "$0"`);
  await audit(board);
  await snapshot("linked-budget");
  await size(390);
  await snapshot("linked-budget-mobile");
  await size();
  await button("Draft follow-up", board);
  await until(input + ".value.includes('Total $450')");
  assert.equal(requests.length, 3);
  await fill("#generation-input", "");
  await reloadPage();
  await until(`document.querySelector('output[aria-label="Planned"]')?.textContent === "$574.5"`);

  await button("Set Spending limit to 450", board);
  await button("Fit to limit", board);
  await button("Save state", board);
  await until(`document.querySelector('${board}')?.innerText.includes("Update saved state")`);
  await reloadPage();
  await until(`document.querySelector('output[aria-label="Planned"]')?.textContent === "$450"`);
  assert.equal(requests.length, 3);
  const studioId = await newChat("Print studio");
  await send("Print studio fixture", board);
  const total = `document.querySelector('[data-visual-content]')?.querySelector('output[aria-label="Your total"]')?.textContent`;
  await until(total + ' === "$240.00"');
  await send("Update studio fixture", "[data-visual-versions]");
  await until(total + ' === "$384.00"');
  assert(requests.at(-1).messages.some(m => m.role === "assistant" && m.content.includes("Visual thread studio")));
  const versions = "[data-visual-content] [data-visual-versions]";
  await button("Changes", versions);
  await audit("[data-visual-content]");
  await button("Undo update", versions);
  await until(total + ' === "$240.00"');
  await button("Set Studio hours to 7", board);
  await until(total + ' === "$336.00"');
  await button("Show latest", versions);
  await until(total + ' === "$384.00"');

  // Another window saved the original while this editor was on the latest version.
  const original = (await api("/api/conversations/" + studioId)).generation_batches[0];
  const statePath = "/api/generations/" + original.selected_generation_id + "/visual-state";
  await api(statePath, "POST", { revision: 0, state: { version: 1, fields: { hours: { value: 10 } }, scenarios: [] } });
  await button("Undo update", versions);
  await until(total + ' === "$336.00"');
  await until(`document.querySelector('[data-visual-content]')?.innerText.includes("Load latest values")`);
  assert(await evaluate(`Array.from(document.querySelector('[data-visual-content]').querySelectorAll("button")).some(b => b.textContent.trim() === "Save state" && b.disabled)`));
  await button("Load latest values", board);
  await button("Load latest");
  await until(total + ' === "$480.00"');
  assert.equal((await api(statePath)).state.fields.hours.value, 10);
  assert.equal(requests.length, 5);

  await newChat("Plain text fallback");
  await send("Unsupported layout fixture", "[data-visual-content] [role=status]");
  assert(await evaluate("document.body.innerText.includes('Walk along the bay.')"));
  assert(await evaluate("Array.from(document.querySelectorAll('strong')).some(el => el.textContent === 'alternative')"));
  assert.equal(await evaluate("!!document.querySelector('[data-visual-reply]')"), false);
  assert.equal(await evaluate("document.body.innerText.includes('Try loading again')"), false);
  await snapshot("unsupported-visual");

  const letterId = await newChat("A note for new readers");
  await send("Write a short welcome letter for the club. Make it feel like a note from a friend.",
    '[aria-label="Suggested follow-ups"]');
  const answerSize = selector => evaluate(`parseFloat(getComputedStyle(document.querySelector('${selector}')).fontSize)`);
  const answer = "[data-answer-source] .message__markdown";
  assert.equal(await answerSize(answer), 15);
  const heading = await answerSize(answer + " > h2:first-child");
  assert(heading > 15 && heading < 20, "An opening subheading must retain its hierarchy");
  await snapshot("letter");
  await evaluate("(()=>{const p=document.querySelectorAll('[data-answer-source] p')[1]; const r=document.createRange(); r.selectNodeContents(p); const s=window.getSelection();s.removeAllRanges();s.addRange(r);p.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));})()");
  await button("Keep quote");
  await reloadPage();
  await until("CSS.highlights.get('cove-chat-quote')?.size === 1");
  await snapshot("quote");
  await fill("#generation-input", "Existing draft");
  await button("Make it shorter");
  await until(input + ".value.startsWith('Existing draft\\n\\nMake this shorter')");
  await click('button[aria-label="Chat highlights"]');
  await button("Quote in reply", "[role=dialog]");
  await until(input + ".value.includes('> For an hour')");
  assert.equal(requests.length, 7);
  await fill("#generation-input", "");
  await size(390);
  await click('button[aria-label="Chat highlights"]');
  assert.equal(await answerSize(answer), 15);
  await snapshot("mobile-highlights");
  await audit('[role=dialog][aria-label="Chat highlights"]');
  await click('button[aria-label="Close highlights"]');
  await size();
  await click('button[aria-label="Settings"]');
  await click('button[aria-label="Chat appearance"]');
  await click('[aria-label="Answer font"] [value="serif"]');
  for (const [size, px] of [["large", 16], ["small", 14]]) {
    await click(`[aria-label="Answer size"] [value="${size}"]`);
    assert.equal(await answerSize(answer), px);
    assert.equal(await answerSize('[aria-label="Chat preview"] p:last-child'), px);
  }
  await click('[aria-label="My messages"] [value="mint"]');
  await click('[aria-label="Background"] [value="dots"]');
  await evaluate("document.querySelector('#followUpSuggestions').scrollIntoView({block:'center'})");
  await snapshot("appearance");
  await click("#followUpSuggestions");
  await click("#visualReplies");
  await reloadPage();
  await until("!!document.querySelector('[data-answer-source]')");
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Suggested follow-ups\"]')"), false);
  assert(await evaluate("document.documentElement.dataset.chatFont === 'serif' && document.documentElement.dataset.chatBackground === 'dots' && document.documentElement.dataset.chatBubble === 'mint'"));
  assert.equal(await answerSize(answer), 14);
  await snapshot("custom");
  // Reproduce a deletion in another tab before this page receives a storage event.
  const key = "cove.chat.highlights." + letterId;
  assert(await evaluate(`!!localStorage.getItem(${JSON.stringify(key)})`));
  await api("/api/conversations/" + encodeURIComponent(letterId), "DELETE");
  await evaluate(`localStorage.removeItem(${JSON.stringify(key)})`);
  await click('button[aria-label="Save answer"]');
  await until("!document.querySelector('button[aria-label=\"Chat highlights\"]')");
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(key)})`), null);
  assert.equal(requests.length, 7);
}
