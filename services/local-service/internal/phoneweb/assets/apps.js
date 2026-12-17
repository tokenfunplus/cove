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
    node("More").open = node("Legacy").open = node("Trust").open = false;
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
      if (!view.ready) { clearTimeout(view.timer); view.waiting = false; }
      view.ready = true;
      reply(view,{type:"host-context",documentId:data.documentId,value:{
        surface:"page",phone:true,connected:!view.paused,width:view.frame.clientWidth,height:view.frame.clientHeight,
        ...view.tools.context([...methods,
          ...(view.grants.health ? ["health.receive"] : []),
          ...(view.grants.protocol === 2 ? ["sql.dataVersion"] : []),
          ...(view.previewDraft ? ["chat.addToDraft"] : [])]),
      }});
      reply(view,{type:"theme",value:"light"});
      return;
    }
    if (data.type !== "request" || typeof data.id !== "string" || !view.ready) return;
    const {id,method,params} = data;
    const reject = error => reply(view,{type:"response",id,error});
    if (view.paused) return reject("Connection interrupted. Wait for Wi-Fi and try again.");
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
    if (!methods.includes(method) && !(method === "sql.dataVersion" && view.grants.protocol === 2)) {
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
      const call = {method,statement:params.statement,statements:params.statements,steps:params.steps};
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
        view.gestures.onmessage = () => {
          if (current !== view || view.paused || document.hidden || performance.now()-last < 5000) return;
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
  function connection(connected) {
    if (!current) return;
    const view = current;
    view.paused = !connected;
    view.tools?.connection(connected);
    if (view.ready) reply(view,{type:"host-context",value:{connected}});
    if (!connected) {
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
