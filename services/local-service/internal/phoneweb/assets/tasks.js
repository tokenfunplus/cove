"use strict";
function phoneBytes(value) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value);
  const raw = atob(value), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

// SQL frames and both kinds of transfer acknowledgements share the Mac's
// 80 frames/second allowance. Reserve one slot at a time across those lanes.
function phoneFramePacer() {
  let next = 0;
  return async () => {
    const now = performance.now();
    const due = Math.max(now,next);
    next = due + 16;
    if (due > now) return new Promise(resolve => setTimeout(resolve,Math.ceil(due-now)));
  };
}

// The pairing page owns audio, task identities and consent. The frame can
// request a declared track or call the granted SDK methods on its own copy.
function phoneTasks(view,bundle,reply,interrupt) {
  const jobs = new Map(), tracks = new Set(bundle.media), waiting = new Set();
  const button = document.getElementById("voice");
  const {generation,speech} = view.grants;
  const voice = speech && !!window.AudioContext;
  const roles = voice ? bundle.speechRoles ?? [] : [];
  // The SDK checks both kinds of roles against modelRoles. Enforce the
  // operation-specific grants again before sending anything to the Mac.
  const speechRoles = new Set(roles.map(role => role.id));
  const generationRoles = new Set(generation ? bundle.generationRoles : []);
  const modelRoles = [...new Set([...generationRoles,...speechRoles])];
  let closed = false, serial = 0, audio, source, reading;
  function send(kind,seq,body) {
    if (!closed && !view.send({kind,id:view.id,app:view.app,seq,body})) interrupt();
  }
  function cancel(kind) {
    const job = jobs.get(kind);
    if (!job) return;
    jobs.delete(kind);
    clearTimeout(job.timer);
    if (!job.received) send("app-cancel",job.seq);
    job.reject();
  }
  function start(kind,call) {
    const body = JSON.stringify(call);
    if (closed || jobs.has(kind) || new TextEncoder().encode(body).length > 12288 ||
        new TextEncoder().encode(JSON.stringify(body)).length > 15500) return Promise.reject();
    return new Promise((resolve,reject) => {
      const job = {seq:++serial,resolve,reject,parts:[],size:0,kind};
      jobs.set(kind,job);
      job.timer = setTimeout(() => cancel(kind),kind === "media" ? 30000 : 160000);
      send("app-task",job.seq,body);
    });
  }
  async function receive(m) {
    const job = [...jobs.values()].find(j => j.seq === m.seq);
    if (!job || job.received) return;
    const {kind} = job;
    clearTimeout(job.timer);
    try {
      if (m.kind === "app-task-error") {
        // The Mac already retired this job. Do not send a second cancellation.
        job.received = true;
        return cancel(kind);
      }
      const part = phoneBytes(m.body);
      job.size += part.length;
      if (job.size > (kind === "media" ? 32 : 8)*1048576) throw Error();
      job.parts.push(part);
      if (m.more) {
        job.timer = setTimeout(() => cancel(kind),30000);
        if (job.parts.length % 8 === 0) {
          await view.pace();
          if (jobs.get(kind) === job && !job.received) send("app-more",job.seq);
        }
        return;
      }
      job.received = true;
      const blob = new Blob(job.parts);
      const result = kind === "media" ? await blob.arrayBuffer() : JSON.parse(await blob.text());
      if (jobs.get(kind) !== job) return;
      jobs.delete(kind);
      job.resolve(result);
    } catch { cancel(kind); }
  }
  async function media(name) {
    if (!tracks.has(name) || waiting.has(name)) return;
    waiting.add(name);
    if (waiting.size > 1) return;
    for (const track of waiting) {
      const bytes = await start("media",{method:"media.load",name:track}).catch(() => null);
      if (closed) return;
      view.port.postMessage({type:"media",name:track,bytes},bytes ? [bytes] : []);
      waiting.delete(track);
    }
  }
  function context(methods) {
    return {methods:[...methods,
      ...generation ? ["ai.generate","ai.generateLocal","ai.cancel"] : [],
      ...voice ? ["speech.read","speech.stop","speech.setAutoplay"] : []],
      modelRoles,
      ...(voice && {speechNarrationAvailable:true,speechRoles:roles,
        speechAutoplay:true,speechPlayback:reading ? source ? "playing" : "preparing" : "idle"})};
  }
  function playback(state) {
    reply({type:"host-context",value:{speechPlayback:state}});
  }
  function stop(state = "idle") {
    reading = null;
    cancel("speech");
    if (source) {
      source.onended = null;
      source.stop();
      source.disconnect();
      source = null;
    }
    if (!closed) playback(state);
  }
  async function speak(item) {
    if (!item || item.started || audio?.state !== "running") return;
    item.started = true;
    const ctx = audio;
    try {
      const {audio:encoded,volume,rate} = await start("speech",item.call);
      const buffer = await ctx.decodeAudioData(phoneBytes(encoded).buffer);
      if (item !== reading || closed) return;
      const node = source = ctx.createBufferSource();
      node.buffer = buffer;
      node.playbackRate.value = Math.max(.5,Math.min(2,rate || 1));
      const gain = ctx.createGain();
      gain.gain.value = Math.min(1,Math.max(0,volume ?? 1));
      node.connect(gain).connect(ctx.destination);
      node.onended = () => { if (source === node) stop(); };
      node.start();
      playback("playing");
    } catch { if (reading === item) stop("failed"); }
  }
  function mute() {
    stop();
    audio?.close().catch(() => {});
    audio = null;
    button.textContent = "Enable voice";
  }
  async function toggle() {
    if (audio?.state === "running") return mute();
    try {
      // Unlock Web Audio synchronously in a trusted phone tap, before waiting
      // for the Mac. An App message alone never starts a playback context.
      const ctx = audio ??= new AudioContext();
      await ctx.resume();
      if (closed || audio !== ctx) return;
      button.textContent = "Mute voice";
      void speak(reading);
    } catch {
      if (!closed) {
        stop("failed");
        button.textContent = "Retry voice";
      }
    }
  }
  function visibility() {
    if (document.hidden && voice) mute();
  }
  if (voice) {
    button.hidden = false;
    button.textContent = "Enable voice";
    button.onclick = toggle;
    document.addEventListener("visibilitychange",visibility);
  }
  function request({method,id,params}) {
    const done = (value,error) => reply({type:"response",id,value,error});
    if (generation && method === "ai.cancel") {
      cancel("text");
      done(true);
    } else if (generation && (method === "ai.generate" || method === "ai.generateLocal")) {
      if (typeof params?.prompt !== "string") return false;
      const {prompt,role} = params;
      if (role !== undefined && (method !== "ai.generate" || !generationRoles.has(role))) return false;
      start("text",{method,prompt,role}).then(value => done(value),
        () => done(null,"Text generation stopped. Check the local model on your Mac."));
    } else if (voice && method === "speech.stop") {
      stop();
      done(true);
    } else if (voice && method === "speech.setAutoplay") {
      if (params?.enabled === false) mute();
      done({enabled:audio?.state === "running"});
    } else if (voice && method === "speech.read") {
      if (typeof params?.text !== "string" || reading) return false;
      const {text,language,role,rate,tone} = params;
      if ((role !== undefined && !speechRoles.has(role)) ||
          [language,role,tone].some(x => x !== undefined && typeof x !== "string") ||
          rate !== undefined && typeof rate !== "number") return false;
      reading = {call:{method,text,language,role,rate,tone}};
      playback("preparing");
      done({accepted:true});
      void speak(reading);
    } else return false;
    return true;
  }
  function close() {
    closed = true;
    if (voice) {
      document.removeEventListener("visibilitychange",visibility);
      mute();
      button.hidden = true;
      button.onclick = null;
    }
    for (const kind of jobs.keys()) cancel(kind);
    waiting.clear();
  }
  return {context,request,receive,media,close};
}
