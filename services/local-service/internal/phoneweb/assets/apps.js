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
    current = null;
    clearTimeout(view.timer);
    view.tools?.close();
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
    view.timer = setTimeout(() => fail(view),15000);
  }
  function transmit(view, kind, fields = {}) {
    if (view !== current) return false;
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
    reply(view,{type:"response",id:job.id,value,error});
    if (view.queue.length) void pump(view);
  }
  // Keep transactions in order. A lost acknowledgement must never replay a save.
  async function pump(view) {
    const job = view.queue[0];
    for (let offset=0; offset<job.bytes.length; offset+=chunk) {
      await view.pace();
      if (view !== current || view.queue[0] !== job) return;
      if (Date.now() >= job.deadline) {
        // Once a partial request is on the Mac, discard this view and its
        // incomplete buffer. Never finish a stale write after a tab resumes.
        if (offset) return fail(view,"Request expired. Reopen the app to check your saved changes.");
        return complete(view,null,"Request expired before transmission.");
      }
      if (!offset) view.seq++;
      const data = job.bytes.subarray(offset,offset+chunk);
      const more = offset+data.length < job.bytes.length;
      if (!transmit(view,"app-call",{body:btoa(String.fromCharCode(...data)),more})) return;
    }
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
      if (!view.ready) clearTimeout(view.timer);
      view.ready = true;
      reply(view,{type:"host-context",documentId:data.documentId,value:{
        surface:"page",width:view.frame.clientWidth,height:view.frame.clientHeight,
        ...view.tools.context(view.previewDraft ? [...methods,"chat.addToDraft"] : methods),
      }});
      reply(view,{type:"theme",value:"light"});
      return;
    }
    if (data.type !== "request" || typeof data.id !== "string" || !view.ready) return;
    const {id,method,params} = data;
    const reject = error => reply(view,{type:"response",id,error});
    if (method === "chat.addToDraft" && view.previewDraft) {
      if (!view.previewDraft(params?.text)) reject("Nothing was added to Chat.");
      return;
    }
    if (!methods.includes(method)) {
      if (!view.tools.request(data)) reject("Open this Mini App on your Mac for that feature.");
      return;
    }
    if (method === "ui.confirm") {
      const question = [params?.title,params?.message].filter(t=>typeof t==="string").join("\n").slice(0,600);
      const confirmed = window.confirm("Mini App request\n"+(question || "Continue?"));
      return reply(view,{type:"response",id,value:{confirmed}});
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
      frame.addEventListener("load", () => {
        if (view !== current) return;
        // The sandbox intentionally has an opaque origin.
        frame.contentWindow.postMessage({kind:"install",bundle},"*",[channel.port2]);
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
  return {open,close,receive,needsScroll:() => current?.scrolls !== false};
})();
