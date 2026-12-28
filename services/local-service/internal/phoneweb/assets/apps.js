"use strict";
// No iframe can choose an instance, supply a host operation or access the
// data channel. Only one document owns a port at a time.
const phoneApps = (() => {
  const chunk = 11264, windowSize = 8;
  const methods = ["sql.query","sql.execute","sql.transaction","sql.migrate","ui.confirm","ui.toast"];
  let current;
  function close() {
    const view = current;
    if (!view) return;
    view.camera?.cancel();
    view.exporting?.cancel();
    view.health?.close();
    current = null;
    cancelApproval();
    clearTimeout(view.timer);
    view.tools?.close();
    view.gestures?.close();
    view.port?.close();
    view.frame?.remove();
    view.queue.length = 0;
    view.parts.length = 0;
    if (view.opened) view.send({kind:"app-close",app:view.app,id:view.id});
  }
  function fail(view,text = "App interrupted. Reopen it to check your saved changes.") {
    if (current !== view) return;
    close();
    appError(text);
  }
  function watchdog(view) {
    clearTimeout(view.timer);
    view.timer = view.paused ? null : setTimeout(() => fail(view),15000);
    view.waiting = true;
  }
  function transmit(view, kind, fields = {}) {
    if (view !== current) return false;
    if (view.paused && kind === "app-next") {
      view.nextWindow = true;
      return true;
    }
    if (!view.send({kind,id:view.id,app:view.app,seq:view.seq,...fields})) {
      fail(view);
      return false;
    }
    watchdog(view);
    return true;
  }
  function open(app,container,send,previewDraft,grants = {}) {
    close();
    const view = current = {app,container,send,previewDraft,grants,id:crypto.randomUUID(),
      seq:0,parts:[],size:0,queue:[],pace:phoneFramePacer()};
    container.textContent = "Opening Mini App…";
    view.opened = transmit(view,"app-open",grants.media ? {body:"media-v1"} : {});
  }
  function reply(view,data) {
    if (view === current) view.port.postMessage({namespace:"cove-spike",...data});
  }
  function complete(view,value,error) {
    const job = view.queue.shift();
    clearTimeout(view.timer);
    view.waiting = false;
    if (job.finish) job.finish(value,error);
    else reply(view,{type:"response",id:job.id,value,error});
    if (!view.paused && view.queue.length) void pump(view);
  }
  // Keep transactions in order. A lost acknowledgement must never replay a save.
  async function pump(view) {
    const job = view.queue[0];
    for (let offset=0; offset<job.bytes.length; offset+=chunk) {
      await view.pace();
      if (view !== current || view.queue[0] !== job || view.paused || (!offset && job.sent)) return;
      if (Date.now() >= job.deadline) {
        // Once a partial request is on the Mac, discard this view and its
        // incomplete buffer. Never finish a stale write after a tab resumes.
        if (offset) return fail(view,"Request expired. Reopen the app to check your saved changes.");
        return complete(view,null,"Request expired before transmission.");
      }
      if (!offset) view.seq++;
      const data = job.bytes.subarray(offset,offset+chunk);
      const more = offset+data.length < job.bytes.length;
      job.partial = more;
      job.sent = true;
      if (!transmit(view,"app-call",{body:btoa(String.fromCharCode(...data)),more})) return;
    }
  }
  // Only the trusted host enqueues receiver operations. An iframe can ask
  // for the dialog, but cannot see the code or decide which receipt to share.
  function healthDialog(view,id) {
    const node = name => document.getElementById("health" + name);
    const dialog = node("Transfer"), progress = node("Progress");
    if (!dialog?.showModal || dialog.open) return reply(view,{type:"response",id,error:"Transfer unavailable."});
    let ended = false, started = false, timer, expires, receipt = 0;
    const call = (method, receipt = 0) => new Promise((resolve,reject) => {
      // Only a discard may wait unsent across a pause. Never retry a sent call.
      const discard = method === "health.finish" && receipt === 0;
      if (view !== current || (!discard && (view.paused || view.queue.length >= 32))) return reject(Error("Reconnect to your Mac and try again."));
      const bytes = new TextEncoder().encode(JSON.stringify({method,receipt}));
      const job = {
        bytes, discard, deadline:discard ? Infinity : Date.now()+7000,
        finish:(value,error) => error ? reject(Object.assign(Error(error),{sent:!!job.sent})) : resolve(value),
      };
      view.queue.push(job);
      if (!view.paused && view.queue.length === 1) void pump(view);
    });
    const stage = step => Array.from(node("Stages").children).forEach((el,i)=>{
      if(i===step) el.setAttribute("aria-current","step");
      else el.removeAttribute("aria-current");
    });
    stage(0);
    let download, ticket = "", metric = "", launchedAt=0, polling=false;
    let needsStatus = false, statusEpoch = 0;
    function pauseTransfer() {
      if (!started) return;
      statusEpoch++;
      needsStatus = true;
      node("Share").disabled = node("Launch").disabled = true;
      progress.textContent = "Reconnecting to Mac…";
    }
    function checkReceipt() {
      if (!started || !expires || (receipt && !needsStatus) || ended || polling || document.hidden || view.paused) return;
      clearTimeout(timer);
      void refresh();
    }
    document.addEventListener("visibilitychange",checkReceipt);
    let retryLaunch;
    function cleanup() {
      document.removeEventListener("visibilitychange",checkReceipt);
      clearTimeout(retryLaunch);
    }
    const choices = [...dialog.querySelectorAll("button[data-sync]")];
    const starters = [node("Paired"), node("Begin"), ...choices];
    const airDrop = "On your Mac, choose Show Shortcuts in the pairing window and AirDrop Morsel Sync Steps.shortcut to this iPhone.";
    node("Setup").hidden = node("Get").disabled = false;
    node("Download").hidden = true;
    node("Get").hidden = !view.grants.stepsShortcut;
    node("Help").textContent = view.grants.stepsShortcut ? "" : airDrop;
    node("Get").onclick = async () => {
      node("Get").disabled = true;
      node("Help").textContent = "Getting the signed file from your Mac…";
      try {
        const encoded = await call("health.stepsShortcut");
        if (ended) return;
        const bytes = phoneBytes(encoded);
        download = URL.createObjectURL(new Blob([bytes],{type:"application/octet-stream"}));
        node("Download").href = download;
        node("Download").hidden = false;
        node("Get").hidden = true;
        node("Help").textContent = "Open the download in Files and tap Add Shortcut. Return here and tap Sync steps. " + airDrop;
      } catch {
        if (ended) return;
        node("Get").disabled = false;
        node("Help").textContent = "Cannot download. " + airDrop;
      }
    };
    node("Missing").onclick = () => {
      if (metric && metric !== "Steps") {
        node("Tip").textContent = "On your Mac, choose Show Shortcuts and AirDrop Morsel Sync " + metric + ". Add it, then return here.";
      } else {
        node("Setup").hidden = false;
        dialog.scrollTop = 0;
      }
    };
    function closeDialog() {
      cleanup();
      if (download) URL.revokeObjectURL(download);
      node("Download").removeAttribute("href");
      ticket = "";
      for (const button of starters) button.onclick = null;
      node("Launch").onclick = node("Get").onclick = node("Missing").onclick = null;
      ended = true;
      clearTimeout(timer);
      dialog.oncancel = node("Begin").onclick = node("Cancel").onclick = node("Share").onclick = null;
      node("Code").textContent = node("Fingerprint").textContent = progress.textContent = "";
      dialog.close();
      view.health = null;
    }
    async function finish(share, error) {
      if (ended) return;
      closeDialog();
      let value = null;
      if (started) {
        view.finishing = true;
        try { value = await call("health.finish",share ? receipt : 0); }
        catch (e) {
          error ||= e.message;
          // A sent finish retires the Mac receiver, even on error. For an unsent
          // Share, keep the slot reserved until the Mac acknowledges a discard.
          if (share && !e.sent && view === current) {
            try { await call("health.finish",0); }
            catch (discardError) { error = discardError.message; }
          }
        }
        finally { view.finishing = false; }
      }
      reply(view,{type:"response",id,value:share ? value : null,error});
    }
    async function refresh() {
      if (ended) return;
      if (Date.now() >= expires) return finish(false,"Transfer expired. Start again.");
      if (view.paused) {
        pauseTransfer();
      } else {
        // A status request can outlive a disconnect and resolve after the next pong.
        const epoch = statusEpoch;
        try {
          polling=true;
          const state = await call("health.status");
          if (ended || epoch !== statusEpoch) return;
          needsStatus = view.paused;
          const firstReceipt=!receipt && state.receipt;
          receipt = state.receipt;
          stage(receipt ? 2 : 1);
          const labels = {steps:"Steps",kg:"Weight",active:"Active energy",km:"Distance",minutes:"Exercise",photo:"Photo"};
          const fields = state.fields.map(k => labels[k]).join(", ");
          const left = Math.max(0, Math.ceil((expires-Date.now())/1000));
          progress.textContent = [fields && "Received · " + fields, state.message || "Waiting for Shortcuts…",
            Math.floor(left/60) + ":" + String(left%60).padStart(2,"0")].filter(Boolean).join(" · ");
          node("Share").hidden = !receipt;
          if (metric) {
            if (receipt) ticket = "";
            node("Launch").disabled = !ticket || state.busy || view.paused || Date.now()-launchedAt<3500;
            node("Missing").hidden = node("Launch").hidden = !!receipt;
            if (receipt) node("Tip").textContent = "Share to check the result before saving.";
          }
          node("Share").disabled = state.busy || view.paused;
          if (view.paused) pauseTransfer();
          if (firstReceipt && !document.hidden) node("Share").scrollIntoView({block:"nearest"});
        } catch(e) {
          if (epoch !== statusEpoch) return;
          if (!view.paused) return finish(false,e.message);
        } finally {
          polling=false;
          if (!ended && epoch !== statusEpoch) {
            clearTimeout(timer);
            timer = setTimeout(refresh, view.paused ? 1000 : 0);
          }
        }
      }
      if (!ended) timer = setTimeout(refresh,1000);
    }
    view.health = {checkReceipt,pauseTransfer,close:closeDialog, deadline:() => expires || 0};
    node("Start").hidden = node("Legacy").hidden = node("Missing").hidden = false;
    for (const name of ["More", "Legacy", "Trust"]) {
      const trigger = node(name).firstElementChild;
      const panel = node(name + "Body");
      function expand(open) {
        trigger.setAttribute("aria-expanded", String(open));
        panel.hidden = !open;
      }
      trigger.onclick = () => expand(panel.hidden);
      expand(false);
    }
    for (const button of starters) button.disabled = false;
    node("Waiting").hidden = node("Share").hidden = true;
    node("Owner").textContent = "Share with " + view.grants.name;
    // Build the app URL only on a direct tap. Do not store the ticket in
    // markup, the clipboard, browser storage or the Mini App message port.
    node("Launch").onclick = () => {
      if (ended || view.paused || !ticket || Date.now() >= expires) return;
      launchedAt=Date.now();
      node("Launch").disabled=true;
      node("Tip").textContent="Return here when Shortcuts finishes. Only launch again if it did not open.";
      retryLaunch=setTimeout(checkReceipt,3500);
      const name = encodeURIComponent("Morsel Sync " + metric);
      window.location.assign("shortcuts://run-shortcut?name=" + name + "&input=text&text=" + encodeURIComponent(ticket));
    };
    node("Paired").onclick = () => begin("Steps");
    for (const button of choices) button.onclick = () => begin(button.dataset.sync);
    node("Begin").onclick = () => begin("");
    async function begin(choice) {
      if (ended || started) return;
      if (view.paused) {
        progress.textContent="Wait for your Mac to reconnect, then try again.";
        return;
      }
      metric = choice;
      for (const button of starters) button.disabled = true;
      progress.textContent = "Opening receiver…";
      started = true;
      try {
        const pairing = await call(metric ? "health.startPaired" : "health.start");
        if (ended) return;
        expires = Date.now()+300000;
        if (metric) {
          if (typeof pairing.ticket !== "string" || !/^[A-Z2-7]{26,64}$/.test(pairing.ticket))
            return finish(false,"Update Cove on your Mac and pair again.");
          ticket = pairing.ticket;
        }
        node("Code").textContent = metric ? "" : pairing.code;
        node("Manual").hidden = !!metric;
        node("Launch").hidden = !metric;
        node("Launch").disabled = false;
        node("Launch").textContent = "Run Morsel Sync " + metric;
        node("Tip").textContent = metric ? "Start here to sign in automatically. Opening the card directly in Shortcuts skips sign-in. Return here to review." : "Return here after sending from Shortcuts.";
        node("Fingerprint").textContent = pairing.fingerprint;
        node("Legacy").hidden = node("Setup").hidden = node("Start").hidden = true;
        stage(1);
        node("Waiting").hidden = false;
        void refresh();
      } catch(e) { started = false; void finish(false,e.message); }
    };
    node("Share").onclick = () => {
      if (!view.paused && !needsStatus && receipt && Date.now()<expires) void finish(true);
    };
    node("Cancel").onclick = () => finish(false);
    dialog.oncancel = e => { e.preventDefault(); void finish(false); };
    try { dialog.showModal(); } catch { void finish(false,"Could not display transfer."); }
  }
  // The overlay is inside the fullscreen panel. Inert background includes
  // the requesting frame, and focus returns only to the same active view.
  function overlay(view,layer,signal,cancel) {
    const background = [];
    for (let target = layer; target !== document.body; target = target.parentElement) {
      for (const sibling of target.parentElement.children) {
        if (sibling !== target && !sibling.inert) background.push(sibling);
      }
    }
    for (const el of background) el.inert = true;
    layer.hidden = false;
    layer.addEventListener("keydown",event => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") return cancel();
      const buttons = [...layer.querySelectorAll("button:enabled")].filter(b => b.getClientRects().length);
      if (!buttons.length) return;
      const index = buttons.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1);
      buttons[(index+buttons.length)%buttons.length].focus();
    },{signal});
    view.frame.addEventListener("load",cancel,{signal});
    window.addEventListener("pagehide",cancel,{signal});
    signal.addEventListener("abort",() => {
      layer.hidden = true;
      for (const el of background) el.inert = false;
      if (current === view && !document.hidden) view.frame.focus({preventScroll:true});
    },{once:true});
  }

  // Accept only the SDK's flat, uncompressed UTF-8 photo archives. Both indexes
  // must name the same files at the same offsets without extra fields or links.
  function validArchive(bytes) {
    const end = bytes.length - 22;
    if (end <= 0 || end > 96 * 1048576 + 20480) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const short = i => view.getUint16(i, true), word = i => view.getUint32(i, true);
    const count = short(end + 10);
    let index = word(end + 16), start = 0;
    if (word(end) !== 0x06054b50 || word(end + 4) || short(end + 20) ||
        !count || count > 36 || short(end + 8) !== count || word(end + 12) + index !== end) return false;
    const seen = new Set(), decode = new TextDecoder("utf-8", {fatal:true});
    try {
      for (let i = 0; i < count; i++) {
        if (word(start) !== 0x04034b50 || short(start + 4) !== 20 || short(start + 6) !== 2048 ||
            short(start + 8) || short(start + 28) || word(index) !== 0x02014b50 ||
            short(index + 4) !== 20 || word(index + 30) || word(index + 34) || word(index + 38) ||
            word(index + 42) !== start) return false;
        for (let n = 4; n < 28; n++) if (bytes[start + n] !== bytes[index + n + 2]) return false;
        const len = short(start + 26), size = word(start + 18), data = start + 30 + len;
        if (!len || len > 180 || size < 8 || size > 32 * 1048576 || word(start + 22) !== size) return false;
        for (let n = 0; n < len; n++) if (bytes[start + 30 + n] !== bytes[index + 46 + n]) return false;
        const name = decode.decode(bytes.subarray(start + 30, data)).normalize("NFKC").toLowerCase();
        if (/^[. ]|[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name) || seen.has(name)) return false;
        if (name.endsWith(".png") ? word(data) !== 0x474e5089 || word(data + 4) !== 0x0a1a0a0d :
            !/\.jpe?g$/.test(name) || short(data) !== 0xd8ff || bytes[data + 2] !== 255) return false;
        seen.add(name);
        index += 46 + len;
        start = data + size;
      }
      return index === end && start === word(end + 16);
    } catch { return false; }
  }

  // Match the desktop's container checks. Never decode App video in the host.
  function validVideo(bytes, type) {
    if (bytes.length < 20) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (type === "video/mp4") {
      const size = view.getUint32(0);
      const brand = String.fromCharCode(...bytes.subarray(8, 12));
      if (size < 16 || size % 4 || size > bytes.length - 8 || view.getUint32(4) !== 0x66747970 ||
          !/^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash)$/.test(brand)) return false;
      // Walk top-level boxes only. Recorders can place moov before or after mdat.
      let movie = false, media = false;
      for (let pos = size; pos < bytes.length;) {
        const remaining = bytes.length - pos;
        if (remaining < 8) return false;
        const box = view.getUint32(pos + 4);
        let length = view.getUint32(pos) || remaining, header = 8;
        if (length === 1) {
          // Extended box sizes must fit within the export limit.
          if (remaining < 16 || view.getUint32(pos + 8)) return false;
          length = view.getUint32(pos + 12);
          header = 16;
        }
        if (length < header || length > remaining) return false;
        if (box === 0x6d6f6f76 && length > header) movie = true;
        if (box === 0x6d646174 && length > header) media = true;
        pos += length;
      }
      return movie && media;
    }
    if (view.getUint32(0) !== 0x1a45dfa3) return false;
    // EBML IDs keep their width marker. Sizes drop it and can use a wider encoding.
    let pos = 4;
    function readVint(limit, id = false) {
      if (pos >= limit || !bytes[pos]) return -1;
      const width = Math.clz32(bytes[pos]) - 23;
      if ((id && width > 4) || pos + width > limit) return -1;
      const mask = 255 >> width;
      let value = bytes[pos++] & (id ? 255 : mask);
      let unknown = !id && value === mask;
      for (let i = 1; i < width; i++) {
        unknown = unknown && bytes[pos] === 255;
        value = value * 256 + bytes[pos++];
      }
      return unknown ? Infinity : value;
    }
    const size = readVint(bytes.length);
    const end = pos + size;
    if (size < 0 || size > 512 || end > bytes.length - 5) return false;
    let webm = false;
    while (pos < end) {
      const id = readVint(end, true);
      const length = readVint(end);
      if (id < 0 || length < 0 || length > end - pos) return false;
      if (id === 0x4282) {
        if (webm || length !== 4 || view.getUint32(pos) !== 0x7765626d) return false;
        webm = true;
      }
      pos += length;
    }
    if (!webm || view.getUint32(pos) !== 0x18538067) return false;
    pos += 4;
    const segment = readVint(bytes.length);
    return pos < bytes.length && segment > 0 && (segment === Infinity || segment <= bytes.length - pos);
  }

  const exportTypes = {
    jpg:["image/jpeg","/9j/"], jpeg:["image/jpeg","/9j/"], png:["image/png","iVBORw0KGgo"],
    pdf:["application/pdf","JVBERi0"], zip:["application/zip","UEsDB"],
    mp4:["video/mp4",""], webm:["video/webm",""],
  };
  const mediaExportFormats = [...new Set(Object.values(exportTypes).map(([type]) => type))];

  function exportFile(params) {
    const {name,dataUrl} = params ?? {};
    if (typeof name !== "string" || typeof dataUrl !== "string" || name !== name.trim() ||
        !name || /^[. ]/.test(name.normalize("NFKC")) || new TextEncoder().encode(name).length > 180 ||
        /[\\/\u0000-\u001f\u007f:\u202a-\u202e\u2066-\u2069]/.test(name.normalize("NFKC"))) return;
    const format = exportTypes[name.slice(name.lastIndexOf(".")+1).toLowerCase()];
    if (!name.includes(".") || !Array.isArray(format)) return;
    const [type,magic] = format;
    const prefix = "data:"+type+";base64,";
    const limit = type === "application/zip" ? 96*1048576+20480 : 32*1048576;
    if (!dataUrl.startsWith(prefix+magic) || dataUrl.length > prefix.length+4*Math.ceil(limit/3)) return;
    const body = dataUrl.slice(prefix.length);
    if (body.length % 4 || /[^a-zA-Z0-9+/=]/.test(body)) return;
    const bytes = phoneBytes(body);
    if (bytes.byteLength < 8 || bytes.byteLength > limit || (type === "application/zip" && !validArchive(bytes))) return;
    if (type.startsWith("video/") && !validVideo(bytes, type)) return;
    return new File([bytes],name,{type});
  }
  function exportDialog(view,{id,documentId,params}) {
    const respond = (value,error) => reply(view,{type:"response",id,documentId,value,error});
    const foreground = () => current === view && !view.paused && phoneReviewConnected(view.grants) && view.documentId === documentId &&
      view.frame.isConnected && view.frame.clientWidth > 0 && view.frame.clientHeight > 0 &&
      !document.hidden && document.hasFocus();
    if (!documentId || !foreground() || view.pressed === undefined ||
        performance.now()-view.pressed > 3000 || view.camera || view.exporting || document.querySelector("dialog[open]"))
      return respond(null,"Request the export from a tap in the active Mini App.");
    view.pressed = undefined;
    let file;
    try { file = exportFile(params); } catch { /* Invalid encoding. */ }
    if (!file) return respond(null,"Choose a supported image, PDF, ZIP, MP4 or WebM file.");
    const session = new AbortController(), {signal} = session;
    const node = name => document.getElementById("export"+name);
    let sharing = false;
    const deadline = Date.now()+115000;
    const timer = setTimeout(cancel,115000);
    function finish(downloaded,error) {
      if (signal.aborted) return;
      session.abort();
      clearTimeout(timer);
      node("Filename").textContent = node("Owner").textContent = node("Status").textContent = "";
      view.exporting = null;
      respond(error ? null : {downloaded},error);
    }
    function cancel() {
      // Closing this overlay cannot cancel a share already handed to the OS.
      if (sharing) finish(null,"Share outcome unknown. Check the destination before retrying.");
      else finish(false);
    }
    function canStart(e) {
      if (!e.isTrusted || signal.aborted || sharing) return false;
      if (Date.now() < deadline && foreground()) return true;
      cancel();
      return false;
    }
    view.exporting = {cancel};
    overlay(view,node("Layer"),signal,cancel);
    node("Owner").textContent = view.grants.name;
    node("Filename").textContent = file.name+" · "+(file.size/1048576).toFixed(2)+" MiB";
    node("Status").textContent = "Only open files from Mini Apps you trust.";
    node("Cancel").addEventListener("click",cancel,{signal});
    node("Cancel").focus({preventScroll:true});
    node("Share").hidden = true;
    try { node("Share").hidden = !(navigator.share && navigator.canShare?.({files:[file]})); } catch {}
    node("Share").addEventListener("click",async e => {
      if (!canStart(e)) return;
      sharing = true;
      node("Status").textContent = "Waiting for the system share sheet…";
      try {
        await navigator.share({files:[file]});
        finish(true);
      } catch (error) {
        if (signal.aborted) return;
        sharing = false;
        if (error.name === "AbortError") cancel();
        else node("Status").textContent = "Sharing unavailable. Try Download.";
      }
    },{signal});
    node("Save").addEventListener("click",e => {
      if (!canStart(e)) return;
      const link = document.createElement("a");
      const url = URL.createObjectURL(file);
      link.href = url;
      link.download = file.name;
      link.hidden = true;
      document.body.append(link);
      try { link.click(); finish(true); }
      finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url),30000); }
    },{signal});
    document.addEventListener("visibilitychange",() => { if (document.hidden && !sharing) cancel(); },{signal});
  }

  // The same bounded numeric recipe is accepted by the Mac. No remote
  // filters, shaders or executable strings are accepted from the app.
  const ranges = {
    saturation:[0,300,100], contrast:[-100,150,0], warmth:[-120,120,0],
    exposure:[-4,4,0], zoom:[1,5,1], grain:[0,160,0], vignette:[0,120,0], fade:[0,100,0],
  };
  function cameraLook(input) {
    if (!input || Object.getPrototypeOf(input) !== Object.prototype ||
        Object.keys(input).some(key => !Object.hasOwn(ranges,key))) return;
    const look = {};
    for (const [key,[min,max,neutral]] of Object.entries(ranges)) {
      const level = Object.hasOwn(input,key) ? input[key] : neutral;
      if (!Number.isFinite(level) || level < min || level > max) return;
      look[key] = level;
    }
    return look;
  }
  // Accept a bounded RGBA exposure over the private document port only.
  // The full-size camera still is encoded on a different canvas.
  function cameraReference(input) {
    if (!input || Object.getPrototypeOf(input) !== Object.prototype ||
        Object.keys(input).some(key => !["width","height","pixels","opacity"].includes(key))) return;
    const {width,height,pixels,opacity} = input;
    const within = (n,max) => Number.isInteger(n) && n >= 1 && n <= max;
    if (!within(width,640) || !within(height,640) || !within(opacity,90) ||
        !(pixels instanceof Uint8ClampedArray) || !(pixels.buffer instanceof ArrayBuffer) ||
        pixels.byteLength !== width*height*4 || pixels.buffer.byteLength !== pixels.byteLength) return;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const image = ctx.createImageData(width,height);
    image.data.set(pixels);
    ctx.putImageData(image,0,0);
    return {canvas,opacity};
  }
  function renderCameraLook(video,canvas,look) {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h || video.readyState < 2) return;
    const zoom = look?.zoom || 1;
    const scale = Math.min(1, 680 / Math.max(w,h));
    const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d", {willReadFrequently:true,alpha:false});
    if (!ctx) throw Error("Preview canvas unavailable");
    ctx.drawImage(video,(w-w/zoom)/2,(h-h/zoom)/2,w/zoom,h/zoom,0,0,width,height);
    if (!look) return;
    const { saturation, contrast, warmth, exposure, fade, grain, vignette } = look;
    const pixels = ctx.getImageData(0,0,width,height), data = pixels.data;
    const table = Float32Array.from({length:256},(_,i) => {
      const linear = (i <= 10 ? i / 3294.6 : ((i / 255 + .055) / 1.055) ** 2.4) * 2 ** exposure;
      return 255 * (linear < .0031308 ? 12.92 * linear : 1.055 * linear ** (1/2.4) - .055);
    });
    let rng = 1937;
    for (let y = 0; y < height; y++) {
      const v = 2*y / height - 1;
      for (let x = 0; x < width; x++) {
        const p = 4 * (y*width + x), u = 2*x / width - 1;
        const r = table[data[p]], g = table[data[p+1]], b = table[data[p+2]];
        const light = .27*r + .62*g + .11*b;
        const gain = (1-vignette*(u*u + v*v)**2/345) * (1+contrast/100);
        const color = gain*saturation/100;
        rng = (1664525*rng + 1013904223) >>> 0;
        const tone = light*gain - 1.22*contrast + fade*Math.max(0,1-light/255) + (rng/4294967296-.5)*grain*1.68;
        data[p] = tone + color*(r-light) + warmth*.75;
        data[p+1] = tone + color*(g-light);
        data[p+2] = tone + color*(b-light) - warmth*.86;
      }
    }
    ctx.putImageData(pixels,0,0);
  }

  // Camera review stays on the phone. Only the current App port can receive
  // the reviewed JPEGs. Saving via a separate grant is up to the App.
  function cameraDialog(view,{id,documentId,params = {}}) {
    const respond = (value,error) => reply(view,{type:"response",id,documentId,value,error});
    const foreground = () => current === view && !view.paused && phoneReviewConnected(view.grants) && view.grants.camera === true &&
      view.documentId === documentId && view.frame.isConnected && view.frame.clientWidth > 0 &&
      view.frame.clientHeight > 0 && !document.hidden && document.hasFocus();
    const enhanced = view.grants.cameraLooks === true;
    const allowed = enhanced ? ["count","look","timerSeconds","highResolution"] : ["count"];
    if (view.grants.cameraReference === true && typeof navigator.mediaDevices?.getUserMedia === "function") allowed.push("reference");
    if (!params || Object.getPrototypeOf(params) !== Object.prototype ||
        Object.keys(params).some(k => !allowed.includes(k))) return respond(null,"Unsupported phone camera options.");
    const {count = 1, timerSeconds = 0, highResolution = false} = params;
    const look = params.look === undefined ? undefined : cameraLook(params.look);
    if ((count !== 1 && !(enhanced && count === 3)) || (params.look !== undefined && !look) ||
        ![0,3,10].includes(timerSeconds) || typeof highResolution !== "boolean")
      return respond(null,"Choose supported camera options.");
    if (typeof documentId !== "string" || !documentId || !foreground() || view.pressed === undefined ||
        performance.now()-view.pressed > 3000 || view.camera || view.exporting || document.querySelector("dialog[open]"))
      return respond(null,"Request a photo from a tap in the active Mini App.");
    view.pressed = undefined;
    const reference = params.reference === undefined ? undefined : cameraReference(params.reference);
    if (params.reference !== undefined && !reference) return respond(null,"Choose a valid local reference frame.");

    const node = name => document.getElementById("camera" + name);
    const layer = node("Layer"), dialog = node("Review"), video = node("Live"), canvas = node("Still");
    const film = node("Film"), light = node("Light"), strip = node("Strip");
    const session = new AbortController(), {signal} = session;
    const cancel = () => finish();
    const deadline = Date.now()+115000;
    const timer = setTimeout(() => finish(null,"Photo request expired."),115000);
    let phase, stream, picker, probeTimer, frameTimer, delayTimer, facing = "environment";
    let live = !!navigator.mediaDevices?.getUserMedia, original = false;
    let photos = [];
    const maxEdge = highResolution ? 4096 : 1600;
    const maxBytes = highResolution ? 4*1024*1024 : 1024*1024;
    overlay(view,layer,signal,cancel);
    let livePreview = !!(look || reference);
    dialog.toggleAttribute("data-film",livePreview);
    film.setAttribute("aria-label",reference ? "Live preview with optional app reference" : "Live preview with the requested look");
    const disclose = "This Mini App can use shared photos and send them to your Mac with its granted permissions.";
    node("Notice").textContent = "Review " + (count === 3 ? "three photos" : "one photo") +
      " before sharing. " + (look ? "The app receives uncropped originals and preview settings. " : "") +
      (reference ? "The app’s reference frame appears only in live preview. " : "") +
      (highResolution ? "Up to 4096 px each. " : "") + disclose;
    node("Take").textContent = (count === 3 ? "Take 3 photos" : "Take photo")+(timerSeconds ? " · "+timerSeconds+"s" : "");
    node("Share").textContent = count === 3 ? "Share all 3" : "Share photo";
    node("Choose").hidden = count !== 1;
    let showReference = !!reference, toggle;
    if (reference) {
      toggle = document.createElement("button");
      toggle.type = "button";
      const update = () => {
        toggle.setAttribute("aria-pressed",String(showReference));
        toggle.textContent = (showReference ? "Hide reference" : "Show reference") + " · " + reference.opacity + "%";
      };
      toggle.addEventListener("click",e => {
        if (!e.isTrusted || phase !== "live" || !active()) return;
        showReference = !showReference;
        update();
      },{signal});
      update();
      node("Take").before(toggle);
      signal.addEventListener("abort",() => {
        toggle.remove();
        reference.canvas.width = reference.canvas.height = 0;
      },{once:true});
    }
    if (look) {
      const adjust = node("Adjust");
      for (const [key,title,step] of [["exposure","EV",.3],["warmth","WB",5],["zoom","Zoom",.25]]) {
        const [min,max] = ranges[key];
        const wrap = document.createElement("div"), value = document.createElement("span");
        const update = () => { value.textContent = title+" "+Number(look[key].toFixed(2))+(key === "zoom" ? "×" : ""); };
        wrap.append(value);
        for (const delta of [-step,step]) {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = delta > 0 ? "+" : "−";
          b.setAttribute("aria-label",(delta > 0 ? "Increase " : "Decrease ") + key);
          b.addEventListener("click",event => {
            if (event.isTrusted && phase === "live" && active()) {
              look[key] = Math.max(min,Math.min(max,Math.round(100*(look[key]+delta))/100));
              update();
            }
          },{signal});
          wrap.append(b);
        }
        update();
        adjust.append(wrap);
      }
      const hold = node("Original");
      const reveal = value => {
        original = value;
        hold.setAttribute("aria-pressed",String(value));
      };
      reveal(false);
      hold.addEventListener("pointerdown",e => {
        hold.setPointerCapture(e.pointerId);
        reveal(true);
      },{signal});
      hold.addEventListener("keydown",e => {
        if (e.key === " " || e.key === "Enter") { e.preventDefault(); reveal(true); }
      },{signal});
      for (const type of ["pointerup","lostpointercapture","pointercancel","keyup","blur"])
        hold.addEventListener(type,() => reveal(false),{signal});
    }
    function dropReference() {
      showReference = false;
      toggle.remove();
      reference.canvas.width = reference.canvas.height = 0;
      node("Status").textContent = "Reference unavailable. Camera still active.";
      if (look) {
        film.setAttribute("aria-label","Live preview with the requested look");
        return;
      }
      livePreview = false;
      dialog.removeAttribute("data-film");
      film.hidden = true;
      film.width = film.height = 0;
      video.classList.remove("preview-source");
    }
    function paint() {
      if (!active() || !stream || !livePreview) return;
      try {
        renderCameraLook(video,film,original ? undefined : look);
      } catch {
        if (!look) return dropReference();
        return failed();
      }
      if (reference && showReference && !original && film.width && film.height && video.readyState >= 2) {
        try {
          const ctx = film.getContext("2d"), {canvas,opacity} = reference;
          const scale = Math.min(film.width/canvas.width,film.height/canvas.height);
          const w = canvas.width*scale, h = canvas.height*scale;
          ctx.save();
          try {
            ctx.globalAlpha = opacity/100;
            ctx.drawImage(canvas,(film.width-w)/2,(film.height-h)/2,w,h);
          } finally { ctx.restore(); }
        } catch { dropReference(); }
      }
      if (livePreview) frameTimer = setTimeout(paint, 45);
    }
    function stopCamera() {
      clearTimeout(frameTimer);
      clearTimeout(delayTimer);
      film.width = film.height = 0;
      stream?.getTracks().forEach(track => track.stop());
      stream = null;
      video.srcObject = null;
      video.classList.remove("preview-source");
      light.hidden = true;
      light.disabled = false;
      light.setAttribute("aria-pressed","false");
    }
    function clearPicker() {
      picker?.remove();
      picker = null;
    }
    function discard() {
      photos = [];
      strip.replaceChildren();
      canvas.width = canvas.height = 0;
    }
    function finish(value = null,error) {
      if (signal.aborted) return;
      session.abort();
      clearTimeout(timer);
      clearTimeout(probeTimer);
      stopCamera();
      clearPicker();
      view.camera = null;
      discard();
      film.hidden = true;
      node("Adjust").replaceChildren();
      node("Owner").textContent = node("Status").textContent = "";
      respond(value,error);
    }
    function active() {
      if (signal.aborted) return false;
      if (foreground() && !layer.hidden && Date.now() < deadline) return true;
      finish();
      return false;
    }
    function show(step,message = "") {
      phase = step;
      node("Status").textContent = message;
      node("Open").textContent = live ? "Open camera" : "Use phone camera";
      node("Open").hidden = !live && count > 1;
      node("Sources").hidden = step !== "sources";
      node("Controls").hidden = step !== "live";
      node("Dials").hidden = !look || step !== "live";
      node("Actions").hidden = canvas.hidden = step !== "review";
      strip.hidden = count < 2 || step !== "review";
      video.hidden = !["live","opening","shooting"].includes(step);
      film.hidden = !livePreview || !["live","shooting"].includes(step);
      video.classList.toggle("preview-source",!film.hidden);
      node("Cancel").focus({preventScroll:true});
      dialog.scrollTop = 0;
    }
    async function start() {
      stopCamera();
      show("opening","Opening camera…");
      try {
        const input = await navigator.mediaDevices.getUserMedia({
          audio:false,video:{facingMode:{ideal:facing},width:{ideal:maxEdge}},
        });
        if (!active()) return input.getTracks().forEach(track => track.stop());
        stream = input;
        const [track] = input.getVideoTracks();
        if (!track || track.readyState !== "live") throw Error();
        track.addEventListener("ended",() => {
          if (stream === input) finish(null,"Camera disconnected. No photo was shared.");
        },{signal});
        video.srcObject = input;
        await video.play();
        if (!active()) return;
        const actual = track.getSettings().facingMode;
        light.hidden = !look || track.getCapabilities?.().torch !== true;
        show("live",actual && actual !== facing ? "Showing the available camera." : "");
        facing = actual || facing;
        if (livePreview) paint();
      } catch {
        if (!active()) return;
        stopCamera();
        live = false;
        show("sources",count === 3 ? "Live preview unavailable. Cancel and request one photo." :
          "Live preview unavailable. Use your phone camera or choose a photo.");
      }
    }
    function thumbnail(image,blob,index) {
      const button = document.createElement("button"), thumb = document.createElement("canvas");
      button.type = "button";
      button.setAttribute("aria-label","Review photo "+(index+1));
      thumb.width = 132;
      thumb.height = Math.round(132*image.height/image.width);
      thumb.getContext("2d").drawImage(image,0,0,thumb.width,thumb.height);
      button.append(thumb);
      strip.append(button);
      const group = photos;
      button.addEventListener("click",async e => {
        if (!e.isTrusted || phase !== "review" || !active()) return;
        for (const b of strip.children) b.setAttribute("aria-pressed",String(button === b));
        try {
          const bitmap = await createImageBitmap(blob);
          if (active() && group === photos && phase === "review" && button.getAttribute("aria-pressed") === "true") {
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            canvas.getContext("2d").drawImage(bitmap,0,0);
          }
          bitmap.close();
        } catch { if (group === photos) failed(); }
      });
      button.setAttribute("aria-pressed",String(index === count-1));
    }
    // Discard replaces the array even if the camera dialog stays open.
    // An old encoder must never modify a later attempt or advance its timer.
    async function preview(source,w,h,group) {
      if (!w || !h) throw Error();
      const scale = Math.min(1,maxEdge/Math.max(w,h));
      const width = canvas.width = Math.max(1,Math.round(w*scale));
      const height = canvas.height = Math.max(1,Math.round(h*scale));
      const context = canvas.getContext("2d",{alpha:false});
      context.drawImage(source,0,0,width,height);
      const final = photos.length === count-1;
      if (final) {
        stopCamera();
        show("preparing","Preparing photo…");
      }
      // Files are also re-encoded. No filename or embedded metadata is returned.
      const mimeType = "image/jpeg";
      for (const quality of (highResolution ? [.97,.91,.82,.69,.54,.4] : [.9,.76,.56])) {
        const blob = await new Promise(resolve => canvas.toBlob(resolve,mimeType,quality));
        if (group !== photos || !active()) return;
        if (!blob?.size || blob.type !== mimeType) break;
        if (blob.size > maxBytes) continue;
        const reader = new FileReader();
        const dataUrl = await new Promise((resolve,reject) => {
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        if (group !== photos || !active()) return;
        const still = await createImageBitmap(blob);
        try {
          if (group !== photos || !active()) return;
          context.drawImage(still,0,0);
          if (count === 3) thumbnail(still,blob,photos.length);
        } finally { still.close(); }
        photos.push({dataUrl,mimeType,width,height});
        if (final) show("review",look ? "Unfiltered · "+width+" × "+height+" px" : "");
        return;
      }
      throw Error();
    }
    async function expose(group) {
      const pause = ms => new Promise(resolve => { delayTimer = setTimeout(resolve,ms); });
      show("shooting");
      for (let s = timerSeconds; s > 0; s--) {
        node("Status").textContent = "Starting in "+s+"…";
        await pause(1000);
        if (group !== photos || !active()) return;
      }
      for (let i=0;i<count;i++) {
        if (i) await pause(850);
        if (group !== photos || !active()) return;
        const [track] = stream.getVideoTracks();
        if (video.readyState < 2 || track.muted || track.readyState !== "live") return failed();
        node("Status").textContent = "Photo "+(i+1)+" of "+count;
        await preview(video,video.videoWidth,video.videoHeight,group);
        if (group !== photos) return;
      }
    }
    function failed() {
      if (!active()) return;
      stopCamera();
      discard();
      show("sources","Could not prepare this photo. Try again or choose a smaller image.");
    }
    async function readPicker() {
      const file = picker?.files[0];
      if (!file || document.hidden || !document.hasFocus() || view.paused || !active()) return;
      clearPicker();
      if (file.size > 32*1024*1024 || !/^image\/(jpeg|png|webp|heic|heif|avif|gif)$/i.test(file.type)) return failed();
      show("preparing","Preparing photo…");
      const group = photos;
      try {
        const bitmap = await createImageBitmap(file);
        try {
          if (group === photos && active()) await preview(bitmap,bitmap.width,bitmap.height,group);
        } finally { bitmap.close(); }
      } catch { if (group === photos) failed(); }
    }
    function pick(camera) {
      // Create a fresh input so a late result cannot enter a later request.
      const input = picker = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.hidden = true;
      if (camera) input.setAttribute("capture","environment");
      input.oncancel = () => { if (picker === input) clearPicker(); };
      input.onchange = readPicker;
      dialog.append(input);
      input.click();
    }
    function tap(name,step,action) {
      node(name).addEventListener("click",event => {
        if (!event.isTrusted || phase !== step || !active()) return;
        clearPicker();
        action();
      },{signal});
    }
    tap("Open","sources",() => live ? start() : pick(true));
    tap("Choose","sources",() => pick(false));
    tap("Flip","live",() => {
      facing = facing === "environment" ? "user" : "environment";
      void start();
    });
    tap("Light","live",async () => {
      const [track] = stream.getVideoTracks();
      const torch = light.getAttribute("aria-pressed") !== "true";
      light.disabled = true;
      try {
        await track.applyConstraints({advanced:[{torch}]});
        if (active() && stream?.getVideoTracks()[0] === track)
          light.setAttribute("aria-pressed",String(track.getSettings().torch ?? torch));
      } catch {
        if (active() && stream?.getVideoTracks()[0] === track) node("Status").textContent = "Light unavailable.";
      } finally {
        if (stream?.getVideoTracks()[0] === track) light.disabled = false;
      }
    });
    tap("Take","live",() => {
      const group = photos;
      void expose(group).catch(() => { if (group === photos) failed(); });
    });
    tap("Retake","review",() => {
      discard();
      show("sources");
    });
    tap("Share","review",() => {
      if (photos.length === count) finish({photos,...(look && {look})});
    });
    // The system photo picker can suspend the browser. Wait for the normal
    // foreground probe before reading its selection. Never resume a stream.
    view.camera = {cancel,connection(connected,quiet) {
      clearTimeout(probeTimer);
      if (connected) void readPicker();
      else if (picker && quiet) probeTimer = setTimeout(cancel,1000);
      else cancel();
    }};
    node("Cancel").addEventListener("click",cancel,{signal});
    window.addEventListener("focus",readPicker,{signal});
    window.addEventListener("blur",() => { if (phase === "opening" || stream) cancel(); },{signal});
    document.addEventListener("visibilitychange",() => {
      if (document.hidden && !picker) cancel();
      else if (!document.hidden) void readPicker();
    },{signal});
    node("Owner").textContent = view.grants.name;
    show("sources",!live && count === 3 ? "Live preview unavailable. Cancel and request one photo." : "");
  }
  function request(view, data) {
    if (view !== current) return;
    if (data?.type === "failed") return fail(view,"Could not load this Mini App.");
    if (data?.type === "layout") {
      view.scrolls = data.scrolls === true;
      return;
    }
    if (data?.type === "media") return view.tools.media(data.name);
    if (data?.namespace !== "cove-spike") return;
    if (data.type === "sdk-pagehide") return fail(view);
    if (data.type === "sdk-ready") {
      if (view.ready && view.documentId !== data.documentId) return fail(view);
      view.documentId = data.documentId;
      if (!view.ready) { clearTimeout(view.timer); view.waiting = false; }
      view.ready = true;
      reply(view,{type:"host-context",documentId:data.documentId,value:{
        surface:"page",phone:true,connected:!view.paused,width:view.frame.clientWidth,height:view.frame.clientHeight,
        phoneCanEdit:view.grants.edit === true,
        ...(view.grants.camera === true && {camera:true}),
        ...(view.grants.cameraLooks === true && {cameraLooks:true}),
        ...(view.grants.cameraReference === true && {cameraReference:true}),
        ...(view.grants.photoExport === true && {mediaExportFormats}),
        ...view.tools.context([...methods,
          ...(view.grants.photoStore === true ? ["media.get","media.usage",...(view.grants.edit === true ? ["media.put"] : [])] : []),
          ...(view.grants.photoExport === true ? ["media.export"] : []),
          ...(view.grants.camera === true ? ["camera.capture"] : []),
          ...(view.grants.health ? ["health.receive"] : []),
          ...(view.grants.protocol === 2 ? ["sql.dataVersion"] : []),
          ...(view.previewDraft ? ["chat.addToDraft"] : [])]),
      }});
      reply(view,{type:"theme",value:"light"});
      return;
    }
    if (data.type !== "request" || typeof data.id !== "string" || !view.ready) return;
    const {id,method,params} = data;
    const reject = error => reply(view,{type:"response",id,error,
      ...((method === "camera.capture" || method === "media.export") && {documentId:data.documentId})});
    if (view.paused) return reject("Connection interrupted. Wait for Wi-Fi and try again.");
    if (method === "camera.capture" && view.grants.camera === true) return cameraDialog(view,data);
    if (method === "media.export" && view.grants.photoExport === true) return exportDialog(view,data);
    if ((view.camera || view.exporting) && ["health.receive","chat.addToDraft","ui.confirm"].includes(method))
      return reject("Finish the current review first.");
    if (method === "health.receive" && view.grants.health) {
      if (view.health || view.finishing) return reject("Finish the current transfer first.");
      return healthDialog(view,id);
    }
    if (method === "chat.addToDraft" && view.previewDraft) {
      void view.previewDraft(params?.text).then(added => {
        if (!added) reject("Nothing was added to Chat.");
      });
      return;
    }
    const photo = view.grants.photoStore === true && (method === "media.get" ||
      method === "media.usage" || (method === "media.put" && view.grants.edit === true));
    if (!photo && !methods.includes(method) && !(method === "sql.dataVersion" && view.grants.protocol === 2)) {
      if (!view.tools.request(data)) reject("Open this Mini App on your Mac for that feature.");
      return;
    }
    if (method === "ui.confirm") {
      const question = [params?.title,params?.message].filter(t=>typeof t==="string").join("\n").slice(0,600);
      void requestApproval(question || "Continue?").then(confirmed => {
        reply(view,{type:"response",id,value:{confirmed}});
      });
      return;
    }
    if (method === "ui.toast") {
      if (typeof params?.message === "string") {
        const status = document.getElementById("appStatus");
        status.textContent = params.message.slice(0,180);
        setTimeout(() => { if (current === view) status.textContent = ""; },3500);
      }
      return reply(view,{type:"response",id,value:true});
    }
    if (view.queue.length >= 32) return reject("Wait for the previous request.");
    let bytes;
    try {
      const call = photo ? {method,media:params.media} :
        {method,statement:params.statement,statements:params.statements,steps:params.steps};
      bytes = new TextEncoder().encode(JSON.stringify(call));
    } catch { return reject("Invalid app request."); }
    if (bytes.length > 512*1024) return reject("This operation is too large. Open the app on your Mac.");
    view.queue.push({id,bytes,deadline:Date.now()+7000});
    if (view.queue.length === 1) void pump(view);
  }
  async function mount(view,blob) {
    try {
      const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
      const bundle = await new Response(stream).json();
      if (view !== current) return;
      const frame = view.frame = document.createElement("iframe");
      frame.title = "Mini App";
      frame.sandbox = "allow-scripts";
      frame.allow = "camera 'none'; microphone 'none'";
      frame.referrerPolicy = "no-referrer";
      frame.src = "/phone/app.html";
      const channel = new MessageChannel();
      view.port = channel.port1;
      view.tools = phoneTasks(view,bundle,data => reply(view,data),() => fail(view));
      view.port.onmessage = e => request(view,e.data);
      const ports = [channel.port2];
      if (view.grants.protocol === 2) {
        const gestures = new MessageChannel();
        view.gestures = gestures.port1;
        ports.push(gestures.port2);
        let last = -Infinity;
        view.gestures.onmessage = event => {
          if (current !== view || view.paused || document.hidden) return;
          if (event.data === true) view.pressed = performance.now();
          if (performance.now()-last < 5000) return;
          last = performance.now();
          view.send({kind:"app-activity",app:view.app,id:view.id});
        };
      }
      frame.addEventListener("load", () => {
        if (view !== current) return;
        // The sandbox intentionally has an opaque origin.
        frame.contentWindow.postMessage({kind:"install",bundle,connected:!view.paused},"*",ports);
      },{once:true});
      view.container.replaceChildren(frame);
    } catch { fail(view,"Could not load this Mini App. Try an up-to-date browser."); }
  }
  function receive(m) {
    if (m.kind === "app-result" || m.kind === "app-task-error") {
      if (current && m.app === current.app && m.id === current.id) current.tools?.receive(m);
      return true;
    }
    if (m.kind !== "app-data" && m.kind !== "app-failed") return false;
    const view = current;
    if (!view || m.app !== view.app || m.id !== view.id || (m.seq || 0) !== view.seq) return true;
    if (m.kind === "app-failed") {
      if (!view.seq) fail(view,m.body);
      else complete(view,null,m.body);
      return true;
    }
    watchdog(view);
    const bytes = phoneBytes(m.body);
    view.size += bytes.length;
    if (view.size > (view.seq ? 512*1024 : 48*1024*1024)) {
      fail(view,"This Mini App is too large for phone access.");
      return true;
    }
    view.parts.push(bytes);
    if (m.more) {
      if (view.parts.length % windowSize === 0) {
        if (!view.seq) view.container.textContent = "Opening Mini App… " + (view.size/1048576).toFixed(1) + " MB received";
        view.pace().then(() => transmit(view,"app-next"));
      }
      return true;
    }
    const payload = new Blob(view.parts);
    view.parts = [];
    view.size = 0;
    if (!view.seq) void mount(view,payload);
    else payload.text().then(raw => {
      if (current === view) complete(view,JSON.parse(raw));
    }).catch(() => fail(view));
    return true;
  }
  // Keep the document and unsaved form values during brief Wi-Fi changes.
  // Reject new requests locally. Never replay requests sent before the loss.
  function connection(connected,quiet = false) {
    if (!current) return;
    const view = current;
    view.paused = !connected;
    view.camera?.connection(connected,quiet);
    if (!connected && !quiet) view.exporting?.cancel();
    view.tools?.connection(connected);
    if (view.ready) reply(view,{type:"host-context",value:{connected}});
    if (!connected) {
      view.pressed = undefined;
      view.health?.pauseTransfer();
      clearTimeout(view.timer);
      // Preserve a fully sent call for its one reply. Unsent calls and
      // partial writes must never reach the database after reconnection.
      const job = view.queue[0];
      const pending = job?.sent && !job.partial;
      if (job?.partial) {
        view.abort = true;
        view.waiting = false;
      }
      for (const item of view.queue.splice(pending ? 1 : 0)) {
        if (item.discard) { view.queue.push(item); continue; }
        if (item.finish) { item.finish(null,"Connection interrupted."); continue; }
        reply(view,{type:"response",id:item.id,error:"Connection interrupted before completion. Check saved changes before retrying."});
      }
      return;
    }
    view.health?.checkReceipt();
    if (view.abort) {
      if (view.grants.protocol !== 2 ||
          !view.send({kind:"app-abort",app:view.app,id:view.id,seq:view.seq})) return fail(view);
      view.abort = false;
    }
    if (view.queue[0]?.discard && !view.queue[0].sent) void pump(view);
    if (view.nextWindow) {
      view.nextWindow = false;
      transmit(view,"app-next");
    } else if (view.waiting) watchdog(view);
  }
  return {open,close,receive,connection,transferDeadline:() => current?.health?.deadline() || 0,needsScroll:() => current?.scrolls !== false};
})();
