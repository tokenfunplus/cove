import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Run the published example itself against the bundled SDK and real Chat UI.
export async function runLivePanel({ api, cdp, origin, headers, click, evaluate, until, fillInput, loadPage, requests }) {
  const guide = await readFile("docs/browser-app-authoring.md", "utf8");
  const example = guide.split("### Live panels under a Chat answer")[1].split("## Build and deliver")[0];
  const form = new FormData();
  for (const [file, language] of [["manifest.json", "json"], ["index.html", "html"]]) {
    const content = example.split("```" + language + "\n")[1].split("```")[0];
    form.set("file:" + file, new Blob([content]), file);
  }
  const { "Content-Type": ignored, ...uploadHeaders } = headers;
  const response = await fetch(origin + "/api/browser-apps/import", {
    method: "POST", headers: uploadHeaders, body: form,
  });
  assert.equal(response.status, 200);
  await api("/api/browser-apps/install", "POST", {
    preview: (await response.json()).id, name: "Reading Plan", grants: ["chat.attach"],
  });
  const chat = await api("/api/conversations", "POST", { title: "Reading targets" });
  await cdp("Page.navigate", { url: origin + "/#conversation=" + chat.id });
  await loadPage("Page.reload");
  await until("!!document.querySelector('#generation-input')");
  const send = 'button[aria-label="Send message"]';
  const frame = ".chat-live-app iframe";
  async function choose(text) {
    const button = `[...document.querySelectorAll("button")].find(b => b.textContent.trim() === ${JSON.stringify(text)} && !b.disabled)`;
    await until(`!!${button}`);
    await evaluate(`${button}.click()`);
  }
  await fillInput("#generation-input", "Open Reading Plan");
  await click(send);
  await until("!!document.querySelector('[data-app-suggestion=multiple]')");
  await click("[data-app-suggestion=multiple]");
  await choose("Open Reading Plan in chat");
  await until("!!document.querySelector('.chat-live-consent')");
  assert.equal(await evaluate(`!!document.querySelector('${frame}')`), false);
  const original = await evaluate("document.querySelector('[data-answer-source]').innerText");
  assert(original.trim());
  const count = requests.length;
  await choose("Allow once in chat");
  await until("document.querySelector('.chat-live-summary')?.innerText.includes('2 chapters')");
  await fillInput("#generation-input", "Set 4 chapters");
  await choose("Edit in Reading Plan");
  await until("document.querySelector('.chat-live-summary')?.innerText.includes('4 chapters')");
  await until("document.querySelector('.chat-edit-receipt')?.textContent.includes('Target updated.')");
  assert.equal(requests.length, count);
  assert.equal(await evaluate("document.querySelector('[data-answer-source]').innerText"), original);
  await fillInput("#generation-input", "What did I choose?");
  await click(send);
  await until("document.querySelectorAll('[data-answer-source]').length === 2");
  const question = JSON.stringify(requests.at(-1).messages);
  assert.match(question, /4 chapters/);
  assert.doesNotMatch(question, /2 chapters|Set 4 chapters/);
  await loadPage("Page.reload");
  await until("document.querySelector('.chat-live-summary')?.innerText.includes('4 chapters')");
  assert.equal(await evaluate(`!!document.querySelector('${frame}')`), false);
}
