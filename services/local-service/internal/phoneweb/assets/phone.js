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
let lastResponse = 0, countdown, checking = false;
function showTime(seconds) {
  const output = $("timeLeft");
  clearInterval(countdown);
  output.hidden = !seconds;
  output.textContent = "";
  if (!seconds) return;
  const until = Date.now()+seconds*1000;
  function renderTime() {
    const left = Math.max(0,Math.ceil((until-Date.now())/1000));
    output.textContent = Math.floor(left/60)+":"+String(left%60).padStart(2,"0")+" left";
  }
  renderTime();
  countdown = setInterval(renderTime,1000);
}
let quietCheck;
function say(text) {
  if (quietCheck) return;
  $("status").textContent = text;
  $("status").classList.toggle("online", text === "Connected via Wi-Fi");
}
// Keep only the invitation lookup in this tab. No grants or data survive end().
let tabKey="", tabTimer, reconnectTimer, reconnectAbort;
function stopWaiting() {
  clearTimeout(reconnectTimer);
  reconnectAbort?.abort();
  reconnectAbort=null;
  $("rejoin").disabled=false;
  $("stopWaiting").hidden=true;
}
$("stopWaiting").onclick=()=>{
  stopWaiting();
  say("Show the QR code on your Mac, then reconnect here.");
};
function forgetTab() {
  stopWaiting();
  if (closed && tabKey) say("Scan a new code to pair again.");
  clearTimeout(tabTimer);
  tabKey="";
  $("returnTab").hidden=true;
}
$("forgetTab").onclick=forgetTab;
$("rejoin").onclick=async()=>{
  if (!closed || !tabKey || $("rejoin").disabled) return;
  const key=tabKey, until=Date.now()+45000;
  $("rejoin").disabled=true;
  $("stopWaiting").hidden=false;
  say("Waiting for a new QR code on your Mac…");
  async function lookup() {
    if (key!==tabKey || !$("rejoin").disabled) return;
    if (Date.now()>=until) {
      stopWaiting();
      say("Could not reach your Mac. Check Wi-Fi, then try again or scan the new code.");
      return;
    }
    const attempt=new AbortController();
    reconnectAbort=attempt;
    const timeout=setTimeout(()=>attempt.abort(),Math.min(4500,until-Date.now()));
    try {
      const result=await fetch("/phone/rejoin",{method:"POST",credentials:"omit",redirect:"error",
        signal:attempt.signal,headers:{"Content-Type":"application/octet-stream","Cove-Tab":key}});
      if (attempt!==reconnectAbort || key!==tabKey) return;
      if (result.status === 503) {
        reconnectTimer=setTimeout(lookup,2500);
        return;
      }
      if (!result.ok) return forgetTab();
      const fragment=await result.text();
      if (attempt!==reconnectAbort || key!==tabKey) return;
      if (!invitationFormat.test(fragment)) return forgetTab();
      forgetTab();
      history.replaceState(null,"",location.pathname+"#"+fragment);
      location.reload();
    } catch {
      // Retry only a user-requested lookup, never an answer or app request.
      if (attempt===reconnectAbort && key===tabKey)
        reconnectTimer=setTimeout(lookup,2500);
    } finally { clearTimeout(timeout); }
  }
  void lookup();
};
$("retryConnection").onclick=()=>checkMac(true);
const invitationFormat = /^1\.[0-9a-f]{64}\.[0-9a-f]{64}\.[0-9a-f]{64}$/;
const valid = invitationFormat.test(invitation);
if (valid && window.isSecureContext && window.RTCPeerConnection) $("connect").disabled = false;
else say("Scan a fresh code with Safari or Chrome. A secure connection is required.");

// A paused channel cannot open another view. Keep just the original close
// until its probe succeeds, without retaining the view, data or pending calls.
let pendingAppClose;
function send(message) {
  if (channel?.readyState !== "open" || closed) return false;
  if (lost && message.kind === "app-close") {
    pendingAppClose = {kind:"app-close",app:message.app,id:message.id};
    return true;
  }
  if (lost && message.kind !== "ping") return false;
  try { channel.send(JSON.stringify(message)); return true; }
  catch { end("Could not send to the Mac. Check saved changes before scanning a new code."); return false; }
}

const endMessages = new Map([
  ["mac","Disconnected on the Mac."],
  ["lock","The Mac was locked. Unlock it to pair again."],
  ["sleep","The Mac or its display went to sleep. Wake it to pair again."],
  ["window","The pairing window closed. Keep it open or minimized."],
  ["userSwitch","The active user on the Mac changed."],
  ["network","The Mac’s Wi-Fi connection changed. Check both devices."],
  ["addressChanged","The Mac’s Wi-Fi address changed. Verify its new certificate."],
  ["idle","No activity for 15 minutes."],
  ["silence","No response for five minutes. Check Wi-Fi on both devices."],
  ["duration","The two-hour session ended."],
  ["launcher","The Mac pairing window lost contact with Cove."],
  ["permissions","A shared app or its permissions changed. Review access on your Mac."],
  ["request","The Mac rejected a request. Check saved changes before retrying."],
]);
function expiryNotice(msg) {
  const idle = msg?.state==="idle";
  const visible = (idle || msg?.state==="duration") && Number.isInteger(msg.seconds) &&
    msg.seconds>0 && msg.seconds<=120;
  $("expiry").hidden=!visible;
  if (!visible) return;
  leaveFullscreen();
  $("stay").hidden=!idle;
  $("stay").disabled=false;
  const label = (idle ? "Still here? Access ends in " : "Save now. Session ends in ") +
    msg.seconds + (msg.seconds===1 ? " second." : " seconds.");
  if ($("expiryMessage").textContent!==label) $("expiryMessage").textContent=label;
}
$("stay").onclick=event=>{
  if (!event.isTrusted || !grant || closed || lost || $("expiry").hidden || $("stay").hidden || $("stay").disabled) return;
  $("stay").disabled=send({kind:"continue"});
};
function channelClosed() {
  if (!grant) return end("Pairing stopped before approval. Check the Mac and scan a new code.");
  if (recoveryTime()<=0 && grant.recoverySeconds===300) return endFromMac("silence");
  end("The connection closed without a reason from the Mac. Check the pairing window and scan a new code.");
}
function endFromMac(state) {
  if (!["network","window","idle","silence","sleep","duration"].includes(state)) forgetTab();
  const text = endMessages.get(state);
  end((text || "The Mac ended this session.") + " Scan a new code to reconnect.");
}
function end(reason = "The phone session closed. Check the pairing window and scan a new code.") {
  if (closed) return;
  closed = true;
  pendingAppClose = undefined;
  clearTimeout(quietCheck);
  quietCheck = null;
  expiryNotice();
  $("returnTab").hidden=!tabKey;
  $("recover").hidden=true;
  showTime(0);
  main.classList.remove("interrupted");
  clearTimeout(timeout);
  clearInterval(heartbeat);
  cancelAnimationFrame(renderFrame);
  closeApp();
  copies.clear();
  $("appList").replaceChildren();
  channel?.close();
  peer?.close();
  invitation = "";
  grant = pending = answer = repair = null;
  $("draft").value = "";
  $("thread").replaceChildren();
  $("code").textContent = $("model").textContent = "";
  for (const item of document.querySelectorAll("section, nav, #leave")) item.hidden = true;
  say(tabKey ? reason.replace(/ (Scan a new code to reconnect\.|Check the pairing window and scan a new code\.)$/,"") : reason);
}

// A phone can suspend timers while a camera or another app is in front.
// On return, probe the existing channel without reloading the active view.
let lastProbe = 0, cached = false, probe = 0;
function recoveryTime() {
  // Older Mac versions only extend the heartbeat during a Shortcut.
  const deadline = grant?.recoverySeconds === 300 ? lastResponse + 300000 :
    Math.max(lastResponse + 35000, phoneApps.transferDeadline?.() || 0);
  return deadline - Date.now();
}
function showInterruption() {
  clearTimeout(quietCheck);
  quietCheck=null;
  if (!lost || closed) return;
  $("recover").hidden=false;
  leaveFullscreen();
  showTime(Math.max(0,recoveryTime())/1000);
  say("Wi-Fi interrupted. Keep this page open. Reconnecting…");
}
function pauseConnection(quiet=false) {
  if (lost) {
    if (!quiet && quietCheck) showInterruption();
    return;
  }
  lost = true;
  interruptedAt = Date.now();
  expiryNotice();
  // Freeze writes immediately, but keep the viewport steady on a quick return.
  if (quiet && recoveryTime()>2500) quietCheck=setTimeout(showInterruption,900);
  else showInterruption();
  phoneApps.connection?.(false,quiet);
  main.classList.add("interrupted");
  $("send").disabled = true;
  const remaining = Math.max(0,recoveryTime());
  timeout = setTimeout(recoveryExpired,remaining);
}
function recoveryExpired() {
  if (grant?.recoverySeconds === 300) return endFromMac("silence");
  end("Your Mac stopped responding. Scan a new code and check saved changes before retrying.");
}
function resumeConnection() {
  clearTimeout(quietCheck);
  quietCheck=null;
  clearTimeout(timeout);
  lost = checking = false;
  if (pendingAppClose) {
    const message = pendingAppClose;
    pendingAppClose = undefined;
    if (!send(message)) return channelClosed();
  }
  $("recover").hidden=true;
  interruptedAt = 0;
  showTime(0);
  main.classList.remove("interrupted");
  phoneApps.connection?.(true);
  if (!$("apps").hidden && !selected && copies.size === 1) openApp(copies.values().next().value);
  say("Connected via Wi-Fi");
  $("send").disabled = false;
  if (pending) send({kind:"status",id:pending.id});
  if (selected && selected.view !== "interactive" && loadingPage === null && !$("retry").hidden) requestPage(page);
}

function pinned(sdp, pin) {
  const pins = sdp.split(/\r?\n/).filter(line => line.startsWith("a=fingerprint:"));
  return pins.length && pins.every(line => line.toLowerCase().replaceAll(":", "") === "a=fingerprintsha-256 "+pin);
}
function withoutCandidates(sdp) {
  return sdp.replace(/^a=candidate:.*\r?\n/gm,"");
}

// Only the approved local tab can renegotiate ICE. Never create a new peer,
// reuse the invitation, or carry an application request over HTTPS.
let repair, interruptedAt = 0;
async function restartIce(state) {
  if (state.busy || document.hidden || cached || Date.now() < state.retryAt) return;
  state.busy = true;
  checking = false;
  try {
    if (!state.offer) {
      await peer.setLocalDescription(await peer.createOffer({iceRestart:true}));
      state.offer = withoutCandidates(peer.localDescription.sdp);
      state.epoch++;
    }
    if (closed || recoveryTime() <= 0) return;
    let response, sdp;
    try {
      response = await fetch("/phone/restart", {
        method:"POST", credentials:"omit", redirect:"error", signal:AbortSignal.timeout(9000),
        headers:{"Content-Type":"application/octet-stream","Cove-Room":state.room,
          "Cove-Recovery":grant.recovery,"Cove-Epoch":String(state.epoch)}, body:state.offer,
      });
      if (response.ok) sdp = await response.text();
    } catch {
      // Keep exactly one outstanding offer if the network lost the reply.
      state.retryAt = Date.now()+2000;
      return;
    }
    if (closed || recoveryTime() <= 0) return;
    if (response.status === 429 || response.status >= 500) {
      state.retryAt = Date.now()+5000;
      return;
    }
    if (!response.ok || !pinned(sdp,state.pin)) throw Error();
    await peer.setRemoteDescription({type:"answer",sdp});
    state.offer = "";
    state.retryAt = Date.now()+15000;
  } catch {
    return end("The Mac could not restore this connection. Check Wi-Fi and scan a new code.");
  } finally {
    state.busy = false;
  }
  checkMac(true);
}

// A connected transport alone cannot confirm that the Mac is still serving
// this grant. Require a reply to a fresh probe before allowing new writes.
function checkMac(force = false) {
  if (closed || cached || !grant) return;
  if (recoveryTime() <= 0) return recoveryExpired();
  const failed = peer?.connectionState === "failed" || peer?.iceConnectionState === "failed";
  const interrupted = peer?.connectionState === "disconnected" || peer?.iceConnectionState === "disconnected";
  const canRepair = repair && grant.recovery && channel?.readyState === "open";
  if (failed && !canRepair) return channelClosed();
  if (failed || interrupted || repair?.busy || repair?.offer) {
    checking = false;
    pauseConnection();
    interruptedAt ||= Date.now();
    say("Wi-Fi interrupted. Keep this page open. Reconnecting…");
    if (canRepair && (failed || repair.offer || Date.now()-interruptedAt >= 6000)) restartIce(repair);
    return;
  }
  if (force || lost || Date.now()-lastResponse > 12000) {
    pauseConnection(true);
    if (!checking || force) {
      checking = true;
      probe++;
      lastProbe = 0;
      say("Checking your Mac. Keep this page open…");
    }
  }
  // Some phones keep reporting connected after switching away even when
  // the path is stale. Recheck the route if normal probes go unanswered.
  // Time spent suspended says nothing about the current Wi-Fi path.
  // Give the first foreground probe a chance even after a long absence.
  if (canRepair && lost && checking && lastProbe >= interruptedAt &&
      Date.now()-lastResponse>20000 && Date.now()-interruptedAt>=6000 &&
      !document.hidden && Date.now()>=repair.retryAt) {
    interruptedAt=Date.now();
    void restartIce(repair);
    return;
  }
  if (Date.now()-lastProbe < 1000) return;
  lastProbe = Date.now();
  const seq = checking && grant.recoverySeconds === 300 ? probe : 0;
  send(seq ? {kind:"ping",seq} : {kind:"ping"});
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    lastProbe=0;
    if (lost && !repair?.offer && !repair?.busy) {
      interruptedAt=Date.now();
      checking=false;
    }
    checkMac();
  }
});
// The browser may report no Internet on a working private LAN. Keep
// probing the peer even if no matching "online" event arrives.
window.addEventListener("offline", () => {
  if (closed || !grant) return;
  checking = false;
  pauseConnection();
  say("Wi-Fi interrupted. Keep this page open. Reconnecting…");
});
window.addEventListener("online", () => checkMac(true));

function updateConnection() {
  if (closed) return;
  if (peer.connectionState === "closed") return channelClosed();
  if (!grant) {
    if (peer.connectionState === "disconnected" || peer.connectionState === "failed") channelClosed();
    return;
  }
  if (lost || ["failed","disconnected"].includes(peer.connectionState) ||
      ["failed","disconnected"].includes(peer.iceConnectionState)) checkMac();
}

async function setup() {
  $("connect").disabled = true;
  say("Connecting to your Mac…");
  showTime(120);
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
    if (response.status === 404 || response.status === 410) {
      end("This invitation expired or was already used. Show a new code on your Mac and scan it.");
      throw Error();
    }
    if (!response.ok) throw Error();
    return new Uint8Array(await response.arrayBuffer());
  }
  // Reading the invitation is idempotent. Never retry an answer or reuse a code.
  let sealed;
  try { sealed = await signal("read"); }
  catch (error) {
    if (closed) throw error;
    say("Cannot reach your Mac. Check Wi-Fi and local network access. Retrying…");
    await new Promise(resolve => setTimeout(resolve,1200));
    if (closed) return;
    sealed = await signal("read");
  }
  const sdp = new TextDecoder().decode(await crypto.subtle.decrypt(
    {name:"AES-GCM", iv:sealed.slice(0,12)}, await derive("offer","decrypt"), sealed.slice(12)));
  if (closed || !pinned(sdp,pin)) throw Error();
  repair = {room,pin,epoch:0,offer:"",busy:false,retryAt:0};
  peer = new RTCPeerConnection({iceServers:[]});
  peer.ondatachannel = ({channel:dc}) => {
    if (channel || dc.label !== "cove-v1") return end("Unexpected pairing channel. Scan a fresh code.");
    channel = dc;
    dc.onclose = channelClosed;
    dc.onerror = () => end("The Wi-Fi data channel failed. Check saved changes and scan a new code.");
    dc.onmessage = event => {
      if (closed) return;
      try { receive(JSON.parse(event.data)); } catch { end("Could not read the Mac response. Scan a new code."); }
    };
  };
  peer.onconnectionstatechange = updateConnection;
  peer.oniceconnectionstatechange = updateConnection;
  await peer.setRemoteDescription({type:"offer",sdp});
  await peer.setLocalDescription(await peer.createAnswer());
  // The Mac is ICE Lite. The browser initiates checks against its sole host candidate.
  const answerSDP = withoutCandidates(peer.localDescription.sdp);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name:"AES-GCM",iv}, await derive("answer","encrypt"), enc.encode(answerSDP));
  await signal("answer",new Blob([iv,ciphertext]));
  if (!grant && !closed && !$("code").textContent) say("Waiting for a direct Wi-Fi connection…");
}
$("connect").onclick = () => setup().catch(() => end("Pairing failed. Check your network and scan a fresh code."));
$("leave").onclick = () => {forgetTab();send({kind:"disconnect"});end("You disconnected. Scan a new code to pair again.");};
window.addEventListener("pagehide", event => {
  if (!event.persisted || !grant) return $("leave").click();
  cached = true;
});
window.addEventListener("pageshow", event => {
  if (!event.persisted || !cached || closed) return;
  cached = false;
  checkMac(true);
});

// The Mac can split a long list across frames. Nothing is rendered until approval.
function collectApps(items) {
  if (!Array.isArray(items)) return;
  for (const app of items) {
    if (typeof app?.id !== "string" || !app.id || typeof app.name !== "string" || !app.name) continue;
    copies.set(app.id, {
      id:app.id, name:app.name, view:app.view, attach:app.attach === true,
      ...(app.protocol === 2 && {protocol:2, health:app.health === true,stepsShortcut:app.health === true && app.stepsShortcut === true}),
      ...(app.protocol === 2 && app.camera === true && {camera:true}),
      ...(app.protocol === 2 && app.camera === true && app.cameraLooks === true && {cameraLooks:true}),
      ...(app.protocol === 2 && app.camera === true && app.cameraReference === true &&
        typeof navigator.mediaDevices?.getUserMedia === "function" && {cameraReference:true}),
      ...(app.protocol === 2 && app.photoStore === true && {photoStore:true}),
      ...(app.protocol === 2 && app.photoExport === true && {photoExport:true}),
      ...(app.protocol === 2 && typeof app.edit === "boolean" && {edit:app.edit}),
      ...(app.imageInput === true && app.vision === true && {imageInput:true}),
      ...(app.vision === true && {vision:true}), ...(app.ocr === true && {ocr:true}),
      ...(app.transcription === true && {transcription:true}),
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
    const permissions = [app.edit === undefined ? "App data" : app.edit ? "Read & write" : "Read only"];
    if (app.camera) permissions.push("Camera");
    if (app.generation) permissions.push("Local AI");
    if (app.speech) permissions.push("Voice");
    if (app.vision) permissions.push("Photos");
    if (app.ocr) permissions.push("OCR");
    if (app.transcription) permissions.push("Transcription");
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
  main.classList.toggle("scrolling-app", active && !!phoneApps.needsScroll());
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
  cancelApproval();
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

// Check the live transport too. Its state can change before the queued
// disconnect event reaches the page. Local reviews send no media to the Mac.
function phoneReviewConnected(app) {
  return !!grant && !closed && !cached && !lost && app === selected && copies.get(app.id) === app &&
    channel?.readyState === "open" && peer?.connectionState === "connected" &&
    !["disconnected","failed","closed"].includes(peer.iceConnectionState);
}

function openApp(app) {
  if (closed || lost || !grant || copies.get(app.id) !== app) return;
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

// Only the host supplies the title and action. App content stays in the text preview.
let finishApproval;
function cancelApproval() {
  finishApproval?.(false);
}
function requestApproval(text, draft = false) {
  const dialog = $("approval");
  if (closed || !selected || finishApproval || !dialog?.showModal) return Promise.resolve(false);
  $("approvalTitle").textContent = draft ? "Add to your Chat draft?" : "Mini App request";
  $("approvalHint").textContent = draft ? "You can edit this text before sending." : selected.name;
  $("approvalText").textContent = text;
  $("accept").textContent = draft ? "Add to draft" : "Continue";
  return new Promise(resolve => {
    finishApproval = accepted => {
      finishApproval = null;
      $("accept").onclick = $("decline").onclick = dialog.oncancel = null;
      dialog.close();
      $("approvalText").textContent = $("approvalHint").textContent = "";
      resolve(accepted);
    };
    dialog.oncancel = event => {
      event.preventDefault();
      cancelApproval();
    };
    $("decline").onclick = cancelApproval;
    $("accept").onclick = () => finishApproval(true);
    try {
      dialog.showModal();
      $("approvalText").scrollTop = 0;
    } catch { cancelApproval(); }
  });
}

async function previewDraft(text) {
  const owner = selected;
  if (!grant?.model || !selected?.attach || closed || typeof text !== "string" || !text.trim()) return false;
  const draft = $("draft").value;
  const combined = draft + (draft ? "\n" : "") + text;
  if (enc.encode(combined).length > 8192 || enc.encode(JSON.stringify(combined)).length > 16000) {
    say("The draft is too long. Select a shorter excerpt.");
    return false;
  }
  if (!await requestApproval(text, true)) return false;
  if (closed || lost || selected !== owner || !grant?.model || $("draft").value !== draft) return false;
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
  if (selected?.view === "interactive") phoneApps.close();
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
  if (m.kind === "ended" && grant) return endFromMac(m.state);
  if (!lost) lastResponse = Date.now();
  if (m.kind === "pong") {
    if (!lost && grant && !cached) expiryNotice(m);
    if (!checking || cached || repair?.busy || repair?.offer || peer?.connectionState !== "connected") return;
    if (grant?.recoverySeconds === 300 && m.seq !== probe) return;
    if (recoveryTime() <= 0) return checkMac();
    lastResponse = Date.now();
    resumeConnection();
    expiryNotice(m);
    return;
  }
  if (m.kind === "compare" && !grant) {
    $("connect").hidden = true;
    $("code").textContent = m.code;
    say("Match these digits on your Mac, select the Mini Apps to share, then approve.");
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
    if (/^[A-Z2-7]{26}$/.test(m.tabKey || "") && m.recovery) {
      tabKey=m.tabKey;
      tabTimer=setTimeout(forgetTab,4*60*60*1000);
    }
    grant = m;
    showTime(0);
    $("code").textContent = "";
    $("setup").hidden = true;
    // With a single shared app and no chat, the title and Back control
    // already cover all navigation. Keep room for the app on small screens.
    document.querySelector("nav").hidden = !m.model && copies.size === 1;
    $("leave").hidden = false;
    $("chatTab").hidden = !m.model;
    $("model").textContent = m.model ? "On this Mac · "+m.model : "";
    renderPicker();
    say("Connected via Wi-Fi");
    heartbeat = setInterval(checkMac,5000);
    return showApps(!m.model);
  }
  if (!grant) return end("Pairing was not approved. Scan a new code on the Mac.");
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
