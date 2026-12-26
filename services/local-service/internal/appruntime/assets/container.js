"use strict";
const frame = document.querySelector("iframe");
const parentOrigin = document.documentElement.dataset.parentOrigin || location.origin;
let documentId, loadedDocument;
let hasLoadedDocument = false;
// Limit work before relaying anything to the privileged host. This budget
// belongs to the outer frame and survives navigation of the inner document.
let allowance = 240;
let last = performance.now();
let suspended = false;
function admit() {
  const now = performance.now();
  allowance = Math.min(240, allowance + (now - last) * 0.06);
  last = now;
  if (allowance >= 1) {
    allowance -= 1;
    return true;
  }
  suspended = true;
  frame.remove();
  parent.postMessage({ namespace: "cove-spike", type: "host-suspended" }, parentOrigin);
  return false;
}

addEventListener("message", event => {
  if (suspended) return;
  if (event.source === frame.contentWindow && !admit()) return;
  const data = event.data;
  if (data?.namespace !== "cove-spike") return;
  if (event.source === frame.contentWindow && event.origin === "null" && data.type !== "loaded" && data.type !== "host-suspended") {
    if (data.type === "chat-dispatched") return;
    if (data.type === "sdk-ready" && typeof data.documentId === "string" && data.documentId) {
      if (hasLoadedDocument && loadedDocument === undefined && documentId === undefined)
        loadedDocument = data.documentId;
      documentId = data.documentId;
    } else if (data.type === "sdk-pagehide" && data.documentId === documentId) {
      documentId = undefined;
    }
    parent.postMessage(data, parentOrigin);
  } else if (event.source === parent && event.origin === parentOrigin) {
    // Only the trusted container acknowledges delivery. Never expose the
    // service reservation to the application or forward an expired edit.
    if (data.type === "invoke" && data.dispatchId) {
      const { dispatchId, expires, monotonicExpires, ...edit } = data;
      const rejected = !documentId || data.documentId !== documentId ||
        !(Date.now() < expires && performance.timeOrigin + performance.now() < monotonicExpires);
      if (!rejected) frame.contentWindow.postMessage(edit, "*");
      parent.postMessage({ namespace: "cove-spike", type: "chat-dispatched", id: data.id, dispatchId, rejected }, parentOrigin);
      return;
    }
    // Navigation can reach the container before the parent receives its notice.
    if (((data.type === "host-context" && (data.value?.suggestedText !== undefined ||
        data.value?.handoff !== undefined || data.value?.browserTable || data.value?.browserSelection ||
        data.value?.browserSession)) || (data.type === "response" && data.documentId !== undefined)) &&
        (!documentId || data.documentId !== documentId)) return;
    frame.contentWindow.postMessage(data, "*");
  }
});

frame.addEventListener("load", () => {
  if (suspended || !admit()) return;
  if (hasLoadedDocument && loadedDocument === documentId) documentId = undefined;
  hasLoadedDocument = true;
  loadedDocument = documentId;
  parent.postMessage({ namespace: "cove-spike", type: "loaded" }, parentOrigin);
});
