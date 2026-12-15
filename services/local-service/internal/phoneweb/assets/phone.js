"use strict";
const $ = id => document.getElementById(id);
let invitation = location.hash.slice(1);
history.replaceState(null, "", location.pathname);
const enc = new TextEncoder();
const bytes = value => Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
const unhex = buffer => Array.from(new Uint8Array(buffer), n => n.toString(16).padStart(2, "0")).join("");
let peer, channel, grant, pending, answer, closed = false, lost = false, timeout, heartbeat;
const copies = new Map();
const main = document.querySelector("main");
let selected = null, page = 0, loadingPage = null;
let lastResponse = 0;
function say(text) {
  $("status").textContent = text;
  $("status").classList.toggle("online", text === "Connected via Wi-Fi");
}
const valid = /^1\.[0-9a-f]{64}\.[0-9a-f]{64}\.[0-9a-f]{64}$/.test(invitation);
if (valid && window.isSecureContext && window.RTCPeerConnection) $("connect").disabled = false;
else say("Scan a fresh code with Safari or Chrome. A secure connection is required.");

function send(message) {
  if (channel?.readyState !== "open" || lost || closed) return false;
  try { channel.send(JSON.stringify(message)); return true; }
  catch { end(); return false; }
}

function end(reason = "Access ended. Scan a new code to reconnect.") {
  if (closed) return;
  closed = true;
  clearTimeout(timeout);
  clearInterval(heartbeat);
  cancelAnimationFrame(renderFrame);
  closeApp();
  copies.clear();
  $("appList").replaceChildren();
  channel?.close();
  peer?.close();
  invitation = "";
  grant = pending = answer = null;
  $("draft").value = "";
  $("thread").replaceChildren();
  $("code").textContent = $("model").textContent = "";
  for (const item of document.querySelectorAll("section, nav, #leave")) item.hidden = true;
  say(reason);
}

async function setup() {
  $("connect").disabled = true;
  say("Connecting to your Mac…");
  timeout = setTimeout(() => end("Pairing timed out. Check Wi-Fi and scan a new code."), 120000);
  const [, room, secret, pin] = invitation.split(".");
  invitation = "";
  const key = await crypto.subtle.importKey("raw", bytes(secret), "HKDF", false, ["deriveKey"]);
  const derive = (role, operation) => crypto.subtle.deriveKey(
    {name:"HKDF", hash:"SHA-256", salt:bytes(room), info:enc.encode("cove-phone-v1/"+role)},
    key, {name:"AES-GCM", length:256}, false, [operation]);
  async function signal(path, body) {
    const response = await fetch("/phone/"+path, {method:"POST", credentials:"omit", redirect:"error",
      headers:{"Content-Type":"application/octet-stream", "Cove-Room":room}, body,
      signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw Error();
    return new Uint8Array(await response.arrayBuffer());
  }
  const sealed = await signal("read");
  const sdp = new TextDecoder().decode(await crypto.subtle.decrypt(
    {name:"AES-GCM", iv:sealed.slice(0,12)}, await derive("offer","decrypt"), sealed.slice(12)));
  const pins = sdp.split(/\r?\n/).filter(line => line.startsWith("a=fingerprint:"));
  if (!pins.length || !pins.every(line => line.toLowerCase().replaceAll(":", "") === "a=fingerprintsha-256 "+pin) || closed) throw Error();
  peer = new RTCPeerConnection({iceServers:[]});
  peer.ondatachannel = ({channel:dc}) => {
    if (channel || dc.label !== "cove-v1") return end();
    channel = dc;
    dc.onclose = dc.onerror = () => end();
    dc.onmessage = event => {
      if (closed) return;
      try { receive(JSON.parse(event.data)); } catch { end(); }
    };
  };
  peer.onconnectionstatechange = () => {
    if (["failed","closed"].includes(peer.connectionState)) return end();
    if (peer.connectionState === "disconnected" && !lost) {
      lost = true;
      if (!grant) return end();
      say("Connection interrupted. Reconnecting…");
      $("send").disabled = true;
      timeout = setTimeout(() => end(),30000);
    } else if (peer.connectionState === "connected" && lost) {
      clearTimeout(timeout);
      lost = false;
      say("Connected via Wi-Fi");
      $("send").disabled = false;
      if (pending) send({kind:"status",id:pending.id});
      if (selected && selected.view !== "interactive" && loadingPage === null && $("retry").hidden === false) {
        requestPage(page);
      }
    }
  };
  await peer.setRemoteDescription({type:"offer",sdp});
  await peer.setLocalDescription(await peer.createAnswer());
  // The Mac is ICE Lite. The browser initiates checks against its sole host candidate.
  const answerSDP = peer.localDescription.sdp.replace(/^a=candidate:.*\r?\n/gm,"");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name:"AES-GCM",iv}, await derive("answer","encrypt"), enc.encode(answerSDP));
  await signal("answer",new Blob([iv,ciphertext]));
  if (!grant && !closed && !$("code").textContent) say("Waiting for a direct Wi-Fi connection…");
}
$("connect").onclick = () => setup().catch(() => end("Pairing failed. Check your network and scan a fresh code."));
$("leave").onclick = () => {send({kind:"disconnect"});end();};
window.addEventListener("pagehide", () => $("leave").click());

// The Mac can split a long list across frames. Nothing is rendered until approval.
function collectApps(items) {
  if (!Array.isArray(items)) return;
  for (const app of items) {
    if (typeof app?.id !== "string" || !app.id || typeof app.name !== "string" || !app.name) continue;
    copies.set(app.id, {
      id:app.id, name:app.name, view:app.view, attach:app.attach === true,
      media:app.media === true, generation:app.generation === true, speech:app.speech === true,
    });
  }
}

function renderPicker() {
  $("emptyApps").hidden = copies.size > 0;
  $("back").hidden = copies.size <= 1;
  if (copies.size <= 1) return;
  const list = document.createDocumentFragment();
  for (const app of copies.values()) {
    const row = document.createElement("li");
    const button = document.createElement("button");
    const label = document.createElement("small");
    const permissions = ["Read & write"];
    if (app.generation) permissions.push("Local AI");
    if (app.speech) permissions.push("Voice");
    label.textContent = app.view === "interactive" ? permissions.join(" · ") : (app.view || "Saved entries") + " · Read only";
    button.dataset.initial = Array.from(app.name.trim())[0]?.toUpperCase() || "·";
    button.setAttribute("aria-label", app.name);
    button.append(app.name, label);
    button.onclick = () => openApp(app);
    row.append(button);
    list.append(row);
  }
  $("appList").replaceChildren(list);
}

// Fullscreen belongs to the trusted panel. Never grant the sandbox this
// permission or move the iframe between parents, which would reload its page.
let immersive = false;
const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;
function setImmersive(active) {
  immersive = active;
  main.classList.toggle("immersive", active);
  const button = $("fullscreen");
  button.title = active ? "Exit full screen" : "Enter full screen";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-pressed", String(active));
}
function leaveFullscreen() {
  if (!immersive && fullscreenElement() !== $("appPanel")) return;
  setImmersive(false);
  if (fullscreenElement() !== $("appPanel")) return;
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  try { exit?.call(document)?.catch(() => {}); } catch { /* Already exiting. */ }
}
function fullscreenChanged(event) {
  if (fullscreenElement() === $("appPanel")) {
    if (!immersive) leaveFullscreen();
  } else if (event.target === $("appPanel") || event.target === document) {
    // A fast system exit can precede dispatch of the entry event.
    setImmersive(false);
  }
}
document.addEventListener("fullscreenchange",fullscreenChanged);
document.addEventListener("webkitfullscreenchange",fullscreenChanged);
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && immersive) leaveFullscreen();
});
$("fullscreen").onclick = () => {
  if (immersive) return leaveFullscreen();
  if (closed || selected?.view !== "interactive") return;
  setImmersive(true);
  const panel = $("appPanel");
  // Hand keyboard focus back before the player scrolls to a game control.
  panel.querySelector("iframe")?.focus({preventScroll:true});
  // On touchscreens native fullscreen can reset a scrolled frame between
  // touchend and click, activating a different control. Keep its viewport.
  if (matchMedia("(pointer: coarse)").matches && phoneApps.needsScroll()) return;
  const enter = panel.requestFullscreen || panel.webkitRequestFullscreen;
  // iPhone Safari and some embedded browsers support only the in-page view.
  try { enter?.call(panel)?.catch(() => {}); } catch { /* Keep the in-page view. */ }
};

function closeApp() {
  leaveFullscreen();
  if (selected?.view === "interactive") phoneApps.close();
  selected = null;
  page = 0;
  loadingPage = null;
  main.classList.remove("interactive");
  $("fullscreen").hidden = $("voice").hidden = true;
  $("appPanel").hidden = true;
  $("picker").hidden = false;
  $("clips").replaceChildren();
  $("copy").textContent = $("view").textContent = $("appStatus").textContent = $("pageNumber").textContent = "";
  $("pager").hidden = $("retry").hidden = true;
}

function openApp(app) {
  if (closed || !grant || copies.get(app.id) !== app) return;
  closeApp();
  selected = app;
  $("picker").hidden = true;
  $("appPanel").hidden = false;
  $("copy").textContent = app.name;
  const interactive = app.view === "interactive";
  $("view").hidden = interactive;
  $("fullscreen").hidden = !interactive;
  main.classList.toggle("interactive",interactive);
  $("copy").focus();
  if (interactive) {
    phoneApps.open(app.id, $("clips"), send, app.attach && grant.model ? previewDraft : null, app);
  } else {
    $("view").textContent = (app.view || "Saved entries") + " · Read only";
    requestPage(0);
  }
}

function previewDraft(text) {
  if (!grant?.model || !selected?.attach || closed || typeof text !== "string" || !text.trim()) return false;
  const draft = $("draft").value;
  const combined = draft + (draft ? "\n" : "") + text;
  if (enc.encode(combined).length > 8192 || enc.encode(JSON.stringify(combined)).length > 16000) {
    say("The draft is too long. Select a shorter excerpt.");
    return false;
  }
  if (!window.confirm("Append to your Chat draft? You can edit it before sending.\n\n"+text)) return false;
  $("draft").value = combined;
  showApps(false);
  $("draft").focus();
  return true;
}

function showApps(open) {
  if (closed || !grant || (!open && !grant.model)) return;
  if (!open) closeApp();
  $("apps").hidden = !open;
  $("chat").hidden = open;
  $("chatTab").setAttribute("aria-pressed", String(!open));
  $("appsTab").setAttribute("aria-pressed", String(open));
  if (!open) resizeDraft();
  if (open && !selected) {
    window.scrollTo(0,0);
    if (copies.size === 1) openApp(copies.values().next().value);
    else $("pickerTitle").focus();
  }
}
function requestPage(target) {
  if (!selected || selected.view === "interactive" || loadingPage !== null || target < 0) return;
  const request = {kind:"highlights",page:target};
  if (selected.id) request.app = selected.id;
  loadingPage = target;
  $("prev").disabled = $("next").disabled = $("retry").hidden = true;
  $("appStatus").textContent = "Loading…";
  if (!send(request) && !closed) appError("Waiting for a connection to your Mac.");
}
function appError(body) {
  leaveFullscreen();
  loadingPage = null;
  $("appStatus").textContent = body || "This app could not be opened.";
  $("retry").hidden = false;
  $("pager").hidden = true;
  $("clips").replaceChildren();
}
$("appsTab").onclick = () => showApps(true);
$("chatTab").onclick = () => showApps(false);
$("prev").onclick = () => requestPage(page-1);
$("next").onclick = () => requestPage(page+1);
$("retry").onclick = () => selected?.view === "interactive" ? openApp(selected) : requestPage(page);
$("back").onclick = () => {
  const button = $("appList").children[Array.from(copies.keys()).indexOf(selected?.id)]?.firstChild;
  closeApp();
  button?.focus();
};

function article(parent,title,text,assistant = false) {
  const node = document.createElement("article");
  const label = document.createElement("b");
  const body = document.createElement(assistant ? "div" : "p");
  if (assistant) {
    node.className = "answer";
    node.dataset.pending = "";
    body.className = "markdown";
  }
  label.textContent = title;
  body.textContent = text;
  node.append(label,body);
  $(parent).append(node);
  return body;
}

let renderFrame = 0;
function renderAnswer() {
  renderFrame = 0;
  if (!pending || !answer) return;
  const thread = $("thread");
  const follow = thread.scrollHeight - thread.clientHeight - thread.scrollTop < 80;
  renderPhoneMarkdown(answer, pending.response);
  if (follow) thread.scrollTop = thread.scrollHeight;
}

function resizeDraft() {
  const draft = $("draft");
  draft.rows = 1;
  draft.rows = Math.min(5, Math.max(1, Math.ceil((draft.scrollHeight - 20) / 24)));
}
$("draft").addEventListener("input", resizeDraft);
window.addEventListener("resize", () => { if (!$("chat").hidden) resizeDraft(); });

function receive(m) {
  if (closed) return;
  lastResponse = Date.now();
  if (m.kind === "compare" && !grant) {
    $("code").textContent = m.code;
    say("Approve on your Mac only if the digits match.");
    $("leave").hidden = false;
    return;
  }
  if (m.kind === "app-list" && !grant) return collectApps(m.apps);
  if (m.kind === "allowed" && !grant) {
    clearTimeout(timeout);
    collectApps(m.apps);
    if (!copies.size && !Array.isArray(m.apps) && typeof m.app === "string" && m.app) {
      // Legacy Mac hosts accept only an unscoped highlights frame.
      copies.set("", {id:"", name:m.app, view:"Reading Inbox"});
    }
    grant = m;
    $("code").textContent = "";
    $("setup").hidden = true;
    document.querySelector("nav").hidden = false;
    $("leave").hidden = false;
    $("chatTab").hidden = !m.model;
    $("model").textContent = m.model ? "On this Mac · "+m.model : "";
    renderPicker();
    say("Connected via Wi-Fi");
    heartbeat = setInterval(() => {
      if (Date.now()-lastResponse > 35000) return end();
      send({kind:"ping"});
    },5000);
    return showApps(!m.model);
  }
  if (!grant) return end();
  if (phoneApps.receive(m)) return;
  if (m.kind === "error" && (m.app || (!m.id && selected?.id === ""))) {
    if (selected && (m.app ?? "") === selected.id) appError(m.body);
    return;
  }
  if (m.kind === "highlights") {
    if (!selected || selected.view === "interactive" || (m.app ?? "") !== selected.id ||
        (m.page ?? 0) !== loadingPage) return;
    page = loadingPage;
    loadingPage = null;
    $("pager").hidden = !page && !m.more;
    $("pageNumber").textContent = "Page "+(page+1);
    $("prev").disabled = !page;
    $("next").disabled = !m.more;
    $("appStatus").textContent = m.clips?.length ? "" : "No saved entries.";
    $("clips").replaceChildren();
    for (const item of m.clips || []) {
      const text = article("clips",item.title,item.passage);
      if (grant.model) {
        const preview = document.createElement("button");
        preview.textContent = "Preview in Chat";
        preview.onclick = () => {
          $("draft").value += ($("draft").value ? "\n" : "")+item.passage+"\n";
          showApps(false);
          $("draft").focus();
        };
        text.after(preview);
      }
    }
    return;
  }
  if (m.kind === "error") say(m.body);
  if (!pending || m.id !== pending.id) return;
  if (m.kind === "delta") {
    pending.response = (m.reset ? "" : pending.response) + (m.body || "");
    if (!renderFrame) renderFrame = requestAnimationFrame(renderAnswer);
  } else if (m.kind === "done" || m.kind === "error") {
    cancelAnimationFrame(renderFrame);
    renderAnswer();
    delete answer.parentElement.dataset.pending;
    if (m.kind === "error") {
      if (!$("draft").value) {
        $("draft").value = pending.body;
        resizeDraft();
      }
      answer.textContent = "Not sent";
    } else if (m.state !== "completed") {
      const note = document.createElement("small");
      note.textContent = m.state === "stopped" ? "Stopped" : "Generation failed";
      answer.after(note);
    }
    pending = answer = null;
    $("stop").hidden = true;
    $("send").hidden = false;
  }
}

document.querySelector("form").onsubmit = event => {
  event.preventDefault();
  const body = $("draft").value.trim();
  if (!body || pending || !grant?.model) return;
  if (enc.encode(body).length > 8192 || enc.encode(JSON.stringify(body)).length > 16000)
    return say("Use up to 8 KiB per message and fewer special characters.");
  const command = {kind:"send",body,id:unhex(crypto.getRandomValues(new Uint8Array(16)))};
  if (!send(command)) return;
  pending = {...command, response:""};
  $("draft").value = "";
  resizeDraft();
  article("thread","You",body).parentElement.className = "question";
  answer = article("thread","Cove","",true);
  $("stop").hidden = false;
  $("send").hidden = true;
  say("Connected via Wi-Fi");
  $("thread").scrollTop = $("thread").scrollHeight;
};
$("stop").onclick = () => {if (pending) send({kind:"stop",id:pending.id});};
