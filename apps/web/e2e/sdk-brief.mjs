import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { waitForBrowserState } from "../../../scripts/browser-test-transport.mjs";

export async function runBrief({ api, origin, headers, loadPage, click, until, app, waitApp, snapshot, requests }) {
  const form = new FormData();
  form.set("archive", new Blob([await readFile(process.env.COVE_SDK_APP)]), "brief.coveapp");
  const { "Content-Type": ignored, ...uploadHeaders } = headers;
  const response = await fetch(origin + "/api/browser-apps/import", {
    method: "POST", headers: uploadHeaders, body: form,
  });
  assert.equal(response.status, 200);
  const preview = await response.json();
  assert.equal(preview.manifest.publisher, "sdk-examples");
  assert.equal(preview.manifest.app, "brief");
  const grants = ["ai.generate", "chat.attach"];
  assert.deepEqual(preview.manifest.capabilities.toSorted(), grants);
  await api("/api/browser-apps/install", "POST", {
    preview: preview.id, target: "", name: "Brief", grants,
  });
  await loadPage("Page.navigate", { url: origin + "/apps" });
  await until("!!document.querySelector('.browser-app-card .browser-app-open')");
  await click(".browser-app-card .browser-app-open");
  await waitApp("document.querySelector('#status')?.textContent === 'Check the summary before sharing.'");
  const pin = JSON.parse(await readFile("cove-sdk.lock.json", "utf8"));
  assert.equal(await app("cove.sdkVersion"), pin.sdkVersion);
  const before = requests.length;
  await app(`const notesField = document.querySelector('#notes');
    notesField.value = "Project Orchid launches Friday. Maya will review the checklist. Testing ends Thursday.";
    notesField.dispatchEvent(new Event('input'));
    document.querySelector('#generate').click(); true`);
  await waitApp("document.querySelector('#status').textContent.includes('Choose a managed on-device model')");
  assert.equal(requests.length, before);
  console.log("Brief rejected the external fixture before sending any prompt.");

  const settings = await api("/api/settings");
  await api("/api/settings", "PATCH", {
    ...settings, active_model_set: [{ provider_id: "cove-local", model_id: "qwen-small-chat" }],
  });
  await app("document.querySelector('#generate').click(); true");
  await waitForBrowserState(
    signal => app("!document.querySelector('#generate').disabled", signal),
    "Local generation did not settle", 120000,
  );
  assert.equal(await app("document.querySelector('#status').textContent"), "Ready to review.");
  const summary = await app("document.querySelector('#result').value");
  assert.ok(!summary.includes("SIMULATED RESPONSE") && /Orchid|Friday|Maya|Thursday|checklist/i.test(summary));
  console.log("Managed model returned", summary.length, "characters.");
  await snapshot("sdk-brief-summary");
  const edited = "Reviewed summary\n" + summary;
  await app((text) => {
    const result = document.querySelector("#result");
    result.value = text;
    result.dispatchEvent(new Event("input"));
    document.querySelector("#draft").click();
  }, undefined, undefined, [edited]);
  await until("document.querySelector('textarea')?.value.includes('Reviewed summary')");
  await until("document.querySelector('textarea')?.value.includes(" + JSON.stringify(edited) + ")");
  assert.equal(requests.length, before);
  await snapshot("sdk-brief-chat-draft");
}
