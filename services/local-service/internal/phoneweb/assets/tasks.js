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
  const inputs = new Set([
    ...(view.grants.vision ? ["images.recognize"] : []),
    ...(view.grants.ocr ? ["images.extractText"] : []),
    ...(view.grants.transcription && window.AudioContext && window.OfflineAudioContext ? ["speech.transcribe"] : []),
  ]);
  const voice = speech && !!window.AudioContext;
  const roles = voice ? bundle.speechRoles ?? [] : [];
  // The SDK checks both kinds of roles against modelRoles. Enforce the
  // operation-specific grants again before sending anything to the Mac.
  const speechRoles = new Set(roles.map(role => role.id));
  const generationRoles = new Set(generation ? bundle.generationRoles : []);
  const modelRoles = [...new Set([...generationRoles,...speechRoles])];
  let closed = false, serial = 0, audio, source, reading;
  let paused = !!view.paused, draining = false, mediaEpoch = 0;
  const cancelled = new Set();
  function send(kind,seq,body) {
    if (paused) {
      if (kind === "app-cancel") cancelled.add(seq);
      if (kind === "app-more") {
        const job = [...jobs.values()].find(j => j.seq === seq);
        if (job) job.more = true;
      }
      return;
    }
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
    if (closed || paused || jobs.has(kind) || new TextEncoder().encode(body).length > 12288 ||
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
    // Release the iframe's pending play attempt instead of autoplaying on reconnect.
    if (paused) return view.port.postMessage({type:"media",name,bytes:null});
    waiting.add(name);
    return drainMedia();
  }
  async function drainMedia() {
    if (draining || paused || closed) return;
    draining = true;
    while (waiting.size && !paused && !closed) {
      const track = waiting.values().next().value, epoch = mediaEpoch;
      const bytes = await start("media",{method:"media.load",name:track}).catch(() => null);
      // A retry of the same track can arrive before cancellation settles.
      if (closed || paused || epoch !== mediaEpoch) continue;
      view.port.postMessage({type:"media",name:track,bytes},bytes ? [bytes] : []);
      waiting.delete(track);
    }
    draining = false;
  }
  // The trusted page owns the microphone. No recording or stream is
  // handed to the app, even when it has a transcription grant.
  const review = document.getElementById("inputReview");
  const status = document.getElementById("inputStatus");
  const recorderButton = document.getElementById("recordInput");
  const file = document.getElementById("audioInput");
  const choose = document.getElementById("chooseInput");
  choose.onclick = () => file.click();
  const controls = document.getElementById("audioTools");
  let input;
  function releaseMic(item) {
    clearTimeout(item.timer);
    if (item.recorder?.state === "recording") item.recorder.stop();
    item.stream?.getTracks().forEach(track => track.stop());
    item.stream = null;
  }
  function finishInput(item,value,error) {
    if (!item || item !== input) return;
    input = null;
    releaseMic(item);
    item.decoder?.close().catch(() => {});
    review.close();
    file.value = "";
    file.onchange = recorderButton.onclick = review.oncancel = null;
    document.getElementById("cancelInput").onclick = null;
    item.done(value,error);
  }
  function cancelInput() {
    if (!input) return;
    cancel("input");
    finishInput(input,null);
  }
  function connection(connected) {
    paused = !connected;
    if (paused) {
      mediaEpoch++;
      cancel("media");
      for (const name of waiting) view.port.postMessage({type:"media",name,bytes:null});
      waiting.clear();
      return cancelInput();
    }
    // Retire cancelled work before starting another task on the same lane.
    for (const seq of cancelled) send("app-cancel",seq);
    cancelled.clear();
    for (const job of jobs.values()) {
      if (job.more) {
        job.more = false;
        send("app-more",job.seq);
      }
    }
    void drainMedia();
  }
  async function upload(item,data) {
    if (input !== item || closed) return;
    if (!data.length || data.length > 768*1024) return finishInput(item,null,"Choose a smaller input.");
    controls.hidden = true;
    status.textContent = "Sending securely to your Mac…";
    item.started = performance.now();
    const result = start("input",item.header);
    result.then(value => finishInput(item,value), () =>
      finishInput(item,null,"No result from your Mac. Check the input and the local model, then try again."));
    const job = jobs.get("input");
    if (!job) return;
    for (let offset=0;offset<data.length;offset+=11264) {
      await view.pace();
      if (closed || input !== item || jobs.get("input") !== job) return;
      if (performance.now()-item.started > 30000) return cancelInput();
      const part = data.subarray(offset,offset+11264);
      const more = offset+part.length < data.length;
      if (!view.send({kind:"app-input",id:view.id,app:view.app,seq:job.seq,
          more,body:btoa(String.fromCharCode(...part))})) return interrupt();
    }
    status.textContent = "Processing on your Mac. Keep this page open.";
  }
  async function transcribe(item,blob) {
    if (!item || item !== input) return;
    controls.hidden = true;
    status.textContent = "Preparing audio…";
    try {
      if (!blob.size || blob.size > 4*1024*1024) throw Error();
      const decoder = item.decoder = new AudioContext();
      const sound = await decoder.decodeAudioData(await blob.arrayBuffer());
      if (input !== item) return;
      if (sound.duration > 21 || sound.duration < 0.2) throw Error();
      const count = Math.min(320000,Math.floor(sound.duration*16000));
      const context = new OfflineAudioContext(1,count,16000);
      const node = context.createBufferSource();
      node.buffer = sound;
      node.connect(context.destination);
      node.start();
      const samples = (await context.startRendering()).getChannelData(0);
      const pcm = new DataView(new ArrayBuffer(count*2));
      for (let i=0;i<count;i++) pcm.setInt16(i*2,Math.max(-1,Math.min(1,samples[i]))*32767,true);
      await upload(item,new Uint8Array(pcm.buffer));
    } catch { finishInput(item,null,"Choose a playable recording up to 20 seconds and 4 MiB."); }
  }
  async function record() {
    const item = input;
    if (!item || item.header.method !== "speech.transcribe" || document.hidden) return;
    if (item.recorder?.state === "recording") {
      recorderButton.disabled = true;
      releaseMic(item);
      return;
    }
    recorderButton.disabled = true;
    choose.disabled = file.disabled = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:true});
      if (input !== item || document.hidden) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      item.stream = stream;
      const recorder = item.recorder = new MediaRecorder(stream);
      const parts = [];
      recorder.ondataavailable = e => parts.push(e.data);
      recorder.onstop = () => {
        releaseMic(item);
        void transcribe(item,new Blob(parts,{type:recorder.mimeType}));
      };
      recorder.onerror = () => finishInput(item,null,"Recording failed. Try choosing an audio file.");
      recorder.start();
      item.timer = setTimeout(() => releaseMic(item),20000);
      recorderButton.textContent = "Stop and transcribe";
      recorderButton.disabled = false;
      status.textContent = "Recording · Stops after 20 seconds";
    } catch {
      releaseMic(item);
      if (item !== input) return;
      choose.disabled = file.disabled = recorderButton.disabled = false;
      status.textContent = "Microphone unavailable. Allow access in browser settings or choose audio.";
    }
  }
  function capture(method,params,done) {
    if (!review || closed || input || view.camera || view.exporting || document.hidden || view.paused ||
        document.querySelector("dialog[open]")) return done(null,"Finish the active review first.");
    const audio = method === "speech.transcribe";
    const header = {method};
    let bytes;
    if (!audio) {
      if (typeof params?.image !== "string" || params.image.length > 1048600 ||
          !params.image.startsWith("data:image/jpeg;base64,")) return done(null,"Choose a JPEG up to 768 KiB.");
      if (method === "images.recognize") {
        if (typeof params.prompt !== "string" || !params.prompt.trim() || [...params.prompt].length > 1000)
          return done(null,"Enter an image prompt up to 1,000 characters.");
        header.prompt = params.prompt;
      }
      try { bytes = phoneBytes(params.image.slice(23)); }
      catch { return done(null,"Invalid picture."); }
    }
    const item = input = {header,done};
    document.getElementById("inputTitle").textContent = audio ? "Voice note" :
      method === "images.recognize" ? "Analyzing photo" : "Reading text";
    controls.hidden = !audio;
    status.textContent = audio ? "Send up to 20 seconds to your Mac. The open app receives only the transcript." : "";
    recorderButton.hidden = !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder;
    recorderButton.textContent = "Start recording";
    recorderButton.disabled = choose.disabled = file.disabled = false;
    recorderButton.onclick = record;
    file.onchange = () => { if (file.files[0]) void transcribe(item,file.files[0]); };
    document.getElementById("cancelInput").onclick = cancelInput;
    review.oncancel = e => { e.preventDefault(); cancelInput(); };
    review.showModal();
    if (!audio) void upload(item,bytes);
  }
  function context(methods) {
    return {...(view.grants.imageInput && inputs.has("images.recognize") && {imageInput:true}),
      methods:[...methods,...inputs,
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
    if (document.hidden && input?.header.method === "speech.transcribe" && !jobs.has("input")) cancelInput();
  }
  if (voice) {
    button.hidden = false;
    button.textContent = "Enable voice";
    button.onclick = toggle;
  }
  document.addEventListener("visibilitychange",visibility);
  function request({method,id,params}) {
    const done = (value,error) => reply({type:"response",id,value,error});
    if (inputs.has(method)) {
      capture(method,params,done);
    } else if (generation && method === "ai.cancel") {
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
    document.removeEventListener("visibilitychange",visibility);
    cancelInput();
    if (voice) {
      mute();
      button.hidden = true;
      button.onclick = null;
    }
    for (const kind of jobs.keys()) cancel(kind);
    waiting.clear();
  }
  return {context,request,receive,media,connection,close};
}
