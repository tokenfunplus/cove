import assert from "node:assert/strict";
import { seedHistory } from "./long-history.mjs";

export const streamFixtures = new Map();
export const streamPrompt = "Measure the active reply.";
export function streamDelta(response, content) {
  response.write("data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n");
}

// Acknowledge each visible delta before sending the next. A stalled or
// over-batched UI must not improve its score by dropping intermediate frames.
export async function runStreamRender({ dataDir, id, single, cdp, reloadPage, until, evaluate, fill, click, api }) {
  const questions = seedHistory(dataDir, id);
  await reloadPage();
  await until(`!!document.querySelector('[data-timeline-anchor="${questions.at(-1)}"]')`);
  await fill("#generation-input", streamPrompt);
  await click('button[aria-label="Send message"]');
  await until("document.body.textContent.includes('Source one ready')");
  if (!single) await until("document.body.textContent.includes('Source two ready')");
  assert.equal(streamFixtures.size, single ? 1 : 2);
  const first = streamFixtures.get("model-one");
  let answer = "Source one ready";
  async function step(i) {
    const piece = " Segment-" + i + ".";
    answer += piece;
    streamDelta(first, piece);
    const visible = await evaluate(`new Promise(resolve => {
      const deadline = performance.now() + 3000;
      requestAnimationFrame(function frame() {
        if (document.querySelector(".message-list")?.textContent.includes(` + JSON.stringify(piece) + `)) resolve(true);
        else if (performance.now() > deadline) resolve(false);
        else requestAnimationFrame(frame);
      });
    })`);
    assert(visible, "Delta did not reach the visible reply");
  }
  for (let i = 0; i < 5; ++i) await step(i);
  await cdp("Performance.enable");
  const metrics = async () => Object.fromEntries(
    (await cdp("Performance.getMetrics")).metrics.map(m => [m.name, m.value]));
  await evaluate("globalThis.__coveRenders = {}");
  const before = await metrics();
  for (let i = 5; i < 41; ++i) await step(i);
  const after = await metrics();
  const renders = await evaluate("globalThis.__coveRenders");
  const ms = Object.fromEntries(["ScriptDuration", "TaskDuration", "LayoutDuration"].map(
    key => [key, Math.round(1000 * (after[key] - before[key]))]));
  console.log("Stream sample", JSON.stringify({ models: streamFixtures.size, frames: 36, renders, ms }));
  for (const response of streamFixtures.values()) response.end("data: [DONE]\n\n");
  await until("!document.querySelector('button[aria-label=\"Stop generation\"]')");
  const saved = await api("/api/conversations/" + id);
  assert(saved.messages.some(m => m.body === answer), "Saved output differed from visible deltas");
  if (!single) assert(saved.messages.some(m => m.body === "Source two ready"));
  assert(renders.AssistantMessage >= 36, "Run this scenario with the render probe build");
  if (process.env.COVE_RENDER_BASELINE !== "1") {
    for (const key of ["ChatWorkspacePage", "ChatComposer", "HistoryArticle", "ComparisonGrid", "ModelSelector",
      "WorkspaceHeader", "ConversationList", "ConversationPanel", "LiveMessages", "ModelAnswerCard", "MessageMeta"])
      assert.equal(renders[key] ?? 0, 0, "Text deltas invalidated " + key);
  }
}
