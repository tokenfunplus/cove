import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import vm from "node:vm";
import {mediaExportFormats, parseMediaExport} from "../apps/web/src/lib/browser-app-export.ts";

async function fixture(phone = false, schedule = setTimeout, clock = undefined, wallClock = clock ?? Date) {
 const source=await readFile(new URL("../services/local-service/internal/appruntime/assets/cove-sdk.js",import.meta.url),"utf8");
 const listeners=new Map(), listenerOptions=new Map(), sent=[]; let tick;
 const parent={postMessage:message=>sent.push(message)};
 const document={documentElement:{dataset:{},style:{setProperty(){}}}};
 class MessagePort { postMessage(message){sent.push(message)} }
 const window=phone?{covePhonePort:new MessagePort()}:{};
 class FileReader {
   async readAsDataURL(blob) {
     this.result = "data:"+blob.type+";base64,"+Buffer.from(await blob.arrayBuffer()).toString("base64");
     this.onload();
   }
 }
 vm.runInNewContext(source,{window,parent,document,MessagePort,ArrayBuffer,Blob,FileReader,TextEncoder,atob,performance:clock,Date:wallClock,crypto:{randomUUID},setTimeout:schedule,clearTimeout,setInterval:fn=>(tick=fn,1),clearInterval(){},addEventListener:(name,fn,options)=>{listeners.set(name,fn);listenerOptions.set(name,options)}});
 const receive = phone ? window.covePhonePort.onmessage : listeners.get("message");
 return {cove:window.cove,sent,tick:()=>tick(),emit:(data,source=parent)=>receive({source,data:{namespace:"cove-spike",...data}}),listeners,listenerOptions,document,window};
}
test("SDK requests context before load, retries and resolves only after context and theme",async()=>{
 const f=await fixture();assert.equal(f.sent[0].type,"sdk-ready");f.tick();assert.equal(f.sent.length,2);
 let ready=false;f.cove.ready.then(()=>ready=true);
 await f.emit({type:"host-context",value:{surface:"inline",methods:["ui.openPanel"]}});
 assert.equal(ready,false);assert.equal(f.cove.supports("sql.query"),false);assert.equal(f.cove.supports("ui.openPanel"),true);
 await f.emit({type:"theme",value:"dark"});await f.cove.ready;assert.equal(ready,true);assert.equal(f.document.documentElement.dataset.coveTheme,"dark");
});
test("reviewed edits bind to a single publication in the current document", async () => {
  const f = await fixture();
  await f.emit({type: "host-context", value: {surface: "panel", methods: ["chat.updateReply"]}});
  await f.emit({type: "theme", value: "dark"});
  await f.cove.ready;
  const calls = [];
  f.cove.actions.register("chat.edit", async ({text}, reviewed) => {
    calls.push({text, reviewed});
    return {text: "Applied"};
  });
  const publish = options => {
    const result = f.cove.chat.updateReply(" Two chapters ", " Two ", options);
    const {id, documentId} = f.sent.at(-1);
    return {id, documentId, async ack() {
      await f.emit({type: "response", id, documentId, value: {ok: true, selectionId: id}});
      assert.equal((await result).selectionId, id);
    }};
  };
  const first = publish();
  await first.ack();
  const second = publish();
  const invoke = (selectionId, documentId = second.documentId) =>
    f.emit({type: "invoke", id: randomUUID(), name: "chat.edit", input: {text: "Set three"}, documentId, selectionId});
  // The host has not acknowledged the identically worded replacement yet.
  await invoke(first.id);
  assert.match(f.sent.at(-1).error, /selection changed/);
  await second.ack();
  await invoke(second.id, "another document");
  assert.equal(calls.length, 0);
  await invoke(second.id);
  assert.equal(f.sent.at(-1).value.text, "Applied");
  assert.equal(calls[0].reviewed.id, second.id);
  assert.equal(calls[0].reviewed.text, "Two chapters");
  assert.equal(calls[0].reviewed.label, "Two");
  assert.ok(Object.isFrozen(calls[0].reviewed));
  await invoke(second.id);
  assert.equal(calls.length, 1);
  await invoke(undefined);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].reviewed, undefined);
  const draft = publish({ editable: false });
  assert.equal(f.sent.at(-1).params.editable, false);
  await draft.ack();
  await invoke(draft.id);
  assert.match(f.sent.at(-1).error, /selection changed/);
  assert.equal(calls.length, 2);
  const confirmed = publish({ editable: true });
  await confirmed.ack();
  await invoke(confirmed.id);
  assert.equal(calls[2].reviewed.id, confirmed.id);
});

test("only the container acknowledges delivery of a reviewed edit to its intended document", async () => {
  const source = await readFile(new URL("../services/local-service/internal/appruntime/assets/container.js", import.meta.url), "utf8");
  const events = [];
  const origin = "http://127.0.0.1:19520";
  const parent = {postMessage: data => events.push(data)};
  const contentWindow = {postMessage: data => events.push(data)};
  const frame = {contentWindow, addEventListener() {}};
  const document = {querySelector: () => frame, documentElement: {dataset: {}}};
  let onMessage;
  vm.runInNewContext(source, {performance, document, location: {origin}, parent, addEventListener: (_, listener) => { onMessage = listener; }});
  const message = (source, data) => onMessage({source, origin: source === parent ? origin : "null", data: {namespace: "cove-spike", ...data}});
  message(contentWindow, {type: "sdk-ready", documentId: "active"});
  events.length = 0;
  message(contentWindow, {type: "chat-dispatched", id: "forged"});
  assert.equal(events.length, 0);
  const edit = {type: "invoke", name: "chat.edit", id: "edit", documentId: "active", dispatchId: "hold", selectionId: "publication", expires: Date.now() + 2000, monotonicExpires: performance.timeOrigin + performance.now() + 2000};
  message(parent, {...edit, documentId: "replaced"});
  message(parent, {...edit, expires: Date.now() - 1});
  // Wall time still allows delivery after a rollback, elapsed time does not.
  message(parent, {...edit, expires: Date.now() + 60000, monotonicExpires: performance.timeOrigin + performance.now() - 1});
  message(parent, {...edit, monotonicExpires: undefined});
  assert.deepEqual(events.map(x => x.rejected), [true, true, true, true]);
  events.length = 0;
  message(parent, edit);
  assert.deepEqual(events.map(x => x.type), ["invoke", "chat-dispatched"]);
  assert.equal(events[0].selectionId, edit.selectionId);
  assert.equal("dispatchId" in events[0] || "expires" in events[0] || "monotonicExpires" in events[0], false);
  assert.equal(events[1].dispatchId, edit.dispatchId);
  assert.equal(events[1].rejected, false);
});

test("SDK ignores foreign messages and reports no user content from uncaught errors",async()=>{
 const f=await fixture();await f.emit({type:"host-context",value:{methods:["sql.query"]}},{});
 assert.equal(f.cove.supports("sql.query"),false);
 f.listeners.get("error")({message:"PRIVATE_USER_CONTENT"});
 f.listeners.get("unhandledrejection")({reason:{secret:"PRIVATE_KEY"}});
 assert.deepEqual(f.sent.slice(-2).map(x=>x.kind),["script_error","promise_rejection"]);
 assert(!JSON.stringify(f.sent).includes("PRIVATE"));
});
test("SDK startup without a host times out without replaying writes",async()=>{
 const f=await fixture();for(let i=0;i<41;i++)f.tick();
 await assert.rejects(f.cove.ready,/Reopen it/);
 assert(!f.sent.some(x=>x.type==="request"));
});

test("SDK captures resource errors without forwarding resource URLs",async()=>{
 const f=await fixture();
 assert.equal(f.listenerOptions.get("error"),true);
 f.listeners.get("error")({target:{tagName:"SCRIPT",src:"PRIVATE_RESOURCE_URL"}});
 assert.equal(f.sent.at(-1).kind,"resource_error");
 f.listeners.get("error")({target:f.window,message:"PRIVATE_EXCEPTION"});
 assert.equal(f.sent.at(-1).kind,"script_error");
 assert(!JSON.stringify(f.sent).includes("PRIVATE"));
});

test("SDK host tools preserve the RPC envelope and return user choices",async()=>{
 const f=await fixture();
 for(const [method,call,params,value] of [
  ["ui.confirm",()=>f.cove.ui.confirm({title:"Remove?",message:"Remove this note?"}),{title:"Remove?",message:"Remove this note?"},{confirmed:false}],
  ["ui.toast",()=>f.cove.ui.toast("Saved"),{message:"Saved"},{ok:true}],
  ["files.open",()=>f.cove.files.open(),{},null],
  ["files.save",()=>f.cove.files.save({name:"notes.txt",text:"text"}),{name:"notes.txt",text:"text"},{downloaded:true}],
  ["speech.speak",()=>f.cove.speech.speak({text:"test",language:"en-US"}),{text:"test",language:"en-US"},{started:true}],
  ["speech.stop",()=>f.cove.speech.stop(),{},{stopped:true}],
 ]) {
  const result=call();
  assert.equal(f.sent.at(-1).method,method);
  assert.equal(f.sent.at(-1).documentId,f.sent[0].documentId);
  assert.equal(JSON.stringify(f.sent.at(-1).params),JSON.stringify(params));
  await f.emit({type:"response",id:f.sent.at(-1).id,value});
  assert.equal(await result,value);
 }
});

test("audio file requests bind raw bytes and cancellation to a live Mac document", async () => {
  const deadlines = [];
  const f = await fixture(false, (_, delay) => { deadlines.push(delay); });
  const documentId = f.sent[0].documentId;
  const methods = ["audio.open", "audio.save"];
  await f.emit({type:"host-context", value:{surface:"panel", methods}});
  for (const method of methods) assert.equal(f.cove.supports(method), true);
  const selected = {name:"take.wav", mime:"audio/wav", bytes:new ArrayBuffer(46)};
  const opened = f.cove.audio.open();
  const request = f.sent.at(-1);
  assert.equal(request.documentId, documentId);
  assert.deepEqual(Object.keys(request.params), []);
  await f.emit({type:"response", id:request.id, value:null});
  await f.emit({type:"response", id:request.id, documentId:"another", value:null});
  await f.emit({type:"response", id:request.id, documentId, value:selected});
  assert.equal(await opened, selected);
  const saved = f.cove.audio.save(selected);
  const saveRequest = f.sent.at(-1);
  assert.equal(saveRequest.documentId, documentId);
  assert.deepEqual({...saveRequest.params}, {name:selected.name, bytes:selected.bytes});
  await f.emit({type:"response", id:saveRequest.id, documentId, value:{downloaded:false}});
  assert.equal((await saved).downloaded, false);
  const cancelled = f.cove.audio.open();
  await f.emit({type:"response", id:f.sent.at(-1).id, documentId, value:null});
  assert.equal(await cancelled, null);
  assert.deepEqual(deadlines, [120000, 120000, 120000]);
  const pending = f.cove.audio.save(selected);
  f.listeners.get("pagehide")();
  await assert.rejects(pending, /cancelled/);
});

test("audio stays unavailable in unsupported surfaces and rejects invalid buffers before posting", async () => {
  const methods = ["audio.open", "audio.save"];
  for (const [phone, value] of [
    [false, {surface:"page", methods:[]}],
    [false, {surface:"inline", methods}],
    [false, {surface:"panel", readOnly:true, methods}],
    [false, {surface:"page", phone:true, methods}],
    [true, {surface:"page", methods}],
  ]) {
    const f = await fixture(phone);
    await f.emit({type:"host-context", value});
    for (const method of methods) assert.equal(f.cove.supports(method), false);
    await assert.rejects(f.cove.audio.open(), /Mac/);
    await assert.rejects(f.cove.audio.save({name:"a.wav",bytes:new ArrayBuffer(46)}), /Mac/);
    assert.equal(f.sent.some(m => m.type === "request"), false);
  }
  const f = await fixture();
  await f.emit({type:"host-context", value:{surface:"page", methods:["audio.save"]}});
  await assert.rejects(f.cove.audio.open(), /Mac/);
  for (const bytes of [new Uint8Array(88), new ArrayBuffer(44), new ArrayBuffer(128 * 1024 * 1024 + 1)]) {
    await assert.rejects(f.cove.audio.save({name:"a.wav", bytes}), /128 MiB/);
  }
  assert.equal(f.sent.some(m => m.type === "request"), false);
});

test("media transfer uses bounded messages and reconstructs the original photo", async () => {
  const f = await fixture();
  await f.emit({type:"host-context",value:{methods:["media.put", "media.get"]}});
  const dataUrl = "data:image/jpeg;base64," + Buffer.alloc(168*1024+2, 255).toString("base64");
  const stored = f.cove.media.put({dataUrl});
  const head = f.sent.at(-1);
  assert.equal(head.method, "media.put");
  assert.ok(JSON.stringify(head).length < 256*1024);
  assert.equal(head.params.media.final, false);
  await f.emit({type:"response",id:head.id,value:{id:"upload"}});
  const tail = f.sent.at(-1);
  assert.equal(tail.params.media.id, "upload");
  assert.equal(tail.params.media.part, 1);
  assert.equal(tail.params.media.final, true);
  await f.emit({type:"response",id:tail.id,value:{id:"photo"}});
  assert.equal((await stored).id, "photo");
  const loaded = f.cove.media.get({id:"photo"});
  for (const {params:{media}} of [head, tail]) {
    const req = f.sent.at(-1);
    assert.equal(req.method, "media.get");
    assert.equal(req.params.media.id, "photo");
    assert.equal(req.params.media.part, media.part);
    await f.emit({type:"response",id:req.id,value:media});
  }
  assert.equal((await loaded).dataUrl, dataUrl);
});

test("large photo reads fit the shared 64 requests per second budget", async () => {
  let now = 1000;
  const f = await fixture(false,(fn,ms) => {
    if (ms >= 10000) return;
    now += ms;
    queueMicrotask(fn);
  },{now:()=>now});
  await f.emit({type:"host-context",value:{methods:["media.get"]}});
  const read = f.cove.media.get({id:"photo"});
  for (let part = 0; part < 65; part++) {
    await new Promise(setImmediate);
    const req = f.sent.at(-1);
    assert.equal(req.params.media.part,part);
    assert.equal(req.documentId,f.sent[0].documentId);
    await f.emit({type:"response",id:req.id,value:{mime:"image/jpeg",chunk:"AAAA",final:part===64}});
  }
  await read;
  assert.ok(now >= 2000);
});

test("a phone transfer cannot resume across a connection change", async () => {
  const f = await fixture(true);
  const connect = connected => f.emit({type:"host-context",value:{phone:true,methods:["media.put"],connected}});
  await connect(true);
  const upload = f.cove.media.put({dataUrl:"data:image/png;base64," + "A".repeat(224*1024+4)});
  const request = f.sent.at(-1);
  await connect(false);
  await connect(true);
  await f.emit({type:"response",id:request.id,value:{id:"upload"}});
  await assert.rejects(upload,/interrupted/);
  assert.equal(f.sent.at(-1),request);
});

test("partial context updates cannot shorten or restart an early native save", async () => {
  let now = 1000;
  const timers = [];
  const f = await fixture(false, (expire, ms) => timers.push({expire, ms}), {now:()=>now});
  const save = f.cove.files.save({name:"report.txt", text:"notes"});
  const request = f.sent.at(-1);
  assert.equal(request.method, "files.save");
  const context = {type:"host-context", documentId:request.documentId, value:{surface:"page", nativeFileDialogs:true}};
  await f.emit({...context, documentId:"stale"});
  for (const speechAutoplay of [false, true])
    await f.emit({...context, value:{speechAutoplay}});
  assert.equal(timers.length, 1);
  now += 35000;
  await f.emit(context);
  await f.emit({type:"theme", value:"light"});
  await f.cove.ready;
  await f.emit(context);
  await f.emit({...context, value:{nativeFileDialogs:false}});
  await f.emit(context);
  assert.deepEqual(timers.map(timer => timer.ms), [120000, 595000]);
  assert.equal(request.saveExpiresAt, 601000);
  timers[0].expire();
  await f.emit({type:"response", id:request.id, documentId:request.documentId, value:{downloaded:true}});
  assert.deepEqual(await save, {downloaded:true});
  assert.equal(f.sent.filter(message => message.type === "request").length, 1);
});

test("clock rollback before the Mac context arrives cannot extend the SDK reply timeout", async () => {
  let elapsed = 0, wall = 100000;
  const timers = [];
  const f = await fixture(false, (expire, ms) => timers.push({expire, ms}), {now:()=>elapsed}, {now:()=>wall});
  const save = f.cove.files.save({name:"report.txt", text:"notes"});
  assert.equal(f.sent.at(-1).saveExpiresAt, wall + 600000);
  elapsed += 35000;
  wall -= 60000;
  await f.emit({type:"host-context", value:{surface:"page", nativeFileDialogs:true}});
  assert.deepEqual(timers.map(timer => timer.ms), [120000, 595000]);
  timers[1].expire();
  await assert.rejects(save, /interrupted/);
});

test("a browser context keeps the original deadline of an early text save", async () => {
  const timers = [];
  const f = await fixture(false, (expire, ms) => timers.push({expire, ms}));
  const save = f.cove.files.save({name:"report.txt", text:"notes"});
  await f.emit({type:"host-context", value:{surface:"page"}});
  assert.deepEqual(timers.map(timer => timer.ms), [120000]);
  timers[0].expire();
  await assert.rejects(save, /interrupted/);
});

test("only reviewed Mac downloads wait for the ten-minute save sheet plus reply time", async () => {
  for (const nativeFileDialogs of [false, true]) {
    const delays = [];
    const f = await fixture(false, (_, ms) => { delays.push(ms); }, {now:()=>1000});
    await f.emit({type:"host-context", value:{surface:"page", nativeFileDialogs, methods:["media.export", "files.save", "audio.save", "audio.open", "files.open"]}});
    for (const [method, start] of [
      ["media.export", () => f.cove.media.export({name:"photo.png", dataUrl:"data:image/png;base64,iVBORw0KGgo="})],
      ["files.save", () => f.cove.files.save({name:"notes.txt", text:"notes"})],
      ["audio.save", () => f.cove.audio.save({name:"take.wav", bytes:new ArrayBuffer(46)})],
      ["audio.open", () => f.cove.audio.open()],
      ["files.open", () => f.cove.files.open()]
    ]) {
      const pending = start();
      const request = f.sent.at(-1);
      assert.equal(request.method, method);
      const opening = method.endsWith(".open");
      assert.equal(request.saveExpiresAt, opening ? undefined : 601000);
      const value = opening ? null : {downloaded:false};
      if (method === "audio.save") await f.emit({type:"response", id:request.id, value:{downloaded:true}});
      await f.emit({type:"response", id:request.id, documentId:request.documentId, value});
      assert.deepEqual(await pending, value);
    }
    const saveDelay = nativeFileDialogs ? 630000 : 120000;
    assert.deepEqual(delays, [saveDelay, saveDelay, saveDelay, 120000, 120000]);
  }
});

test("export format queries follow the active host without guessing from method support", async () => {
  for (const phone of [true, false]) {
    const {cove, emit, sent} = await fixture(phone);
    const update = value => emit({type:"host-context", value});
    const methods = ["media.export"];
    const supports = cove.media.supportsExport;
    assert.equal(supports("video/mp4"), false);
    await update({phone, connected:true, methods});
    await emit({type:"theme", value:"light"});
    await cove.ready;
    assert.equal(cove.supports("media.export"), true);
    assert.equal(cove.supports("media.supportsExport"), false);
    assert.equal(supports("video/mp4"), false);
    assert.equal(cove.ui.getContext().mediaExportFormats, undefined);
    const formats = ["image/png", "video/mp4"];
    await update({methods, mediaExportFormats:formats});
    formats.push("video/webm");
    const list = cove.ui.getContext().mediaExportFormats;
    assert.equal(cove.supports("media.supportsExport"), true);
    assert.ok(Object.isFrozen(list));
    assert.deepEqual([...list], ["image/png", "video/mp4"]);
    assert.equal(supports("image/png"), true);
    assert.equal(supports("VIDEO/MP4"), true);
    for (const value of ["video/webm", "mp4", "video/mp4;codecs=avc1", "video/", undefined]) {
      assert.equal(supports(value), false);
    }
    await update({speechPlayback:"idle"});
    assert.equal(supports("video/mp4"), true);
    if (phone) {
      await update({connected:false});
      assert.equal(supports("video/mp4"), false);
      await update({connected:true});
      assert.equal(supports("video/mp4"), true);
    }
    await update({methods});
    assert.equal(supports("video/mp4"), false);
    await update({methods, mediaExportFormats:"video/mp4"});
    assert.equal(supports("video/mp4"), false);
    await update({methods:[], mediaExportFormats:formats});
    assert.equal(cove.ui.getContext().mediaExportFormats, undefined);
    assert.equal(supports("video/mp4"), false);
    assert.equal(sent.some(message => message.type === "request"), false);
  }
});

test("SDK albums export only flat, matching photo entries under review", async () => {
  const f = await fixture(true);
  await f.emit({type:"host-context",value:{phone:true,connected:true,methods:["media.export"]}});
  const entry = {name:"one.png",dataUrl:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="};
  await assert.rejects(f.cove.media.export({name:"photos.zip",files:[entry,{...entry,name:"ONE.PNG"}]}),/distinct/);
  const promise = f.cove.media.export({name:"photos.zip",files:[entry,{...entry,name:"two.png"}]});
  await new Promise(setImmediate);
  const req = f.sent.at(-1);
  assert.equal(req.method,"media.export");
  assert.equal(req.documentId,f.sent[0].documentId);
  const result = parseMediaExport(req.params.name,req.params.dataUrl);
  assert.equal(result.file.type,"application/zip");
  const zip = Buffer.from(await result.file.arrayBuffer());
  assert.ok(zip.includes(Buffer.from(entry.dataUrl.split(",")[1],"base64")));
  zip[30] = "/".charCodeAt(0);
  const damaged = () => parseMediaExport("photos.zip","data:application/zip;base64,"+zip.toString("base64"));
  assert.throws(damaged,/match/);
  zip[zip.lastIndexOf("one.png")] = zip[30];
  assert.throws(damaged,/match/);
  assert.throws(() => parseMediaExport("../shot.png",entry.dataUrl),/filename/);
  assert.throws(() => parseMediaExport("shot.pdf",entry.dataUrl),/format/);
  await f.emit({type:"response",id:req.id,documentId:req.documentId,value:{downloaded:true}});
  assert.equal((await promise).downloaded,true);
});

test("a paired phone offers reference frames only with a live camera and a grant", async t => {
  const { JSDOM } = createRequire(new URL("../apps/web/package.json", import.meta.url))("jsdom");
  const asset = file => readFile(new URL("../services/local-service/internal/phoneweb/assets/" + file, import.meta.url), "utf8");
  const dom = new JSDOM(await asset("index.html"), { url: "https://phone.example/", runScripts: "outside-only" });
  t.after(() => dom.window.close());
  const context = dom.getInternalVMContext();
  context.TextEncoder = TextEncoder;
  vm.runInContext(await asset("phone.js"), context);
  const collect = vm.runInContext(`camera => {
    collectApps([{ id: "test", name: "Test", protocol: 2, camera, cameraReference: true }]);
    return copies.get("test");
  }`, context);
  Object.defineProperty(dom.window.navigator, "mediaDevices", { value: {} });
  const pickerOnly = collect(true);
  assert.equal(pickerOnly.camera, true);
  assert.equal(pickerOnly.cameraReference, undefined);
  dom.window.navigator.mediaDevices.getUserMedia = () => assert.fail("Grant detection opened the camera");
  assert.equal(collect(false).cameraReference, undefined);
  assert.equal(collect(true).cameraReference, true);
});

test("desktop and phone review matching MP4 and WebM containers only as single files", async () => {
  const asset = file => readFile(new URL("../services/local-service/internal/phoneweb/assets/"+file,import.meta.url),"utf8");
  // Compare both the advertised formats and the actual validators.
  const {exportFile: phone, formats} = vm.runInNewContext((await asset("tasks.js")) + "\n" +
    (await asset("apps.js")).replace("return {open,close,receive,", "return {exportFile,formats:mediaExportFormats,open,close,receive,") +
    "\nphoneApps", {File, TextEncoder, TextDecoder, atob});
  assert.deepEqual([...formats].sort(), [...mediaExportFormats].sort());
  const ftyp = "000000186674797069736f6d0000020069736f6d6d703431";
  const moov = "000000106d6f6f76000000086d766864";
  const mp4 = ftyp + moov + "000000096d64617401";
  const segment = "18538067ff1f43b6758100";
  const webm = "1a45dfa39f4286810142f7810142f2810442f381084282847765626d4287810442858102" + segment;
  const url = (format, hex) => "data:video/"+format+";base64,"+Buffer.from(hex,"hex").toString("base64");
  for (const [format, hex] of [
    ["mp4",mp4], ["mp4",ftyp + "000000016d646174000000000000001101" + moov],
    ["mp4",ftyp + moov + "000000006d64617401"],
    ...["iso2","iso3","iso4","iso5","iso6","iso7","iso8","iso9","mp41","mp42","avc1","M4V ","dash"]
      .map(brand => ["mp4",mp4.replace("69736f6d",Buffer.from(brand).toString("hex"))]),
    ["webm",webm],
    ["webm",webm.replace("a39f","a3a0").replace("428284","42824004")],
    ["webm","1a45dfa38dec804282847765626d42868101" + segment],
    // A wider size field is legal for both the header and DocType.
    ["webm","1a45dfa34008428240047765626d" + segment.replace("67ff","6786")],
  ]) {
    const name = "Tour." + format.toUpperCase(), dataUrl = url(format, hex);
    for (const file of [parseMediaExport(name, dataUrl).file, phone({name, dataUrl})]) {
      assert.equal(file.type, "video/"+format);
      assert.equal(Buffer.from(await file.arrayBuffer()).toString("hex"), hex);
    }
  }
  for (const [name, dataUrl] of [
    ["../tour.mp4",url("mp4",mp4)], ["tour.webm.html",url("webm",webm)],
    ["tour.webm",url("mp4",mp4)], ["tour.webm",url("webm",mp4)], ["tour.mp4",url("mp4",webm)],
    ["tour.mp4",url("mp4",mp4).replace(/=+$/, "")],
    ["tour.mp4",url("mp4",mp4).replace(",", ",    ")],
    ["tour.mp4",url("mp4",mp4).replace(";base64", ";codecs=avc1;base64")],
    ["tour.mp4",url("mp4",mp4.replace("69736f6d","68656963"))],
    ["tour.mp4",url("mp4",mp4.replace("00000018","ffffffff"))],
    ["tour.mp4",url("mp4",ftyp + moov)],
    ["tour.mp4",url("mp4",mp4.slice(0,-2))],
    ["tour.mp4",url("mp4",ftyp + "000000016d646174")],
    ["tour.mp4",url("mp4",ftyp + "0000000766726565" + moov)],
    ["tour.mp4",url("mp4",mp4.replace("6d6f6f76","66726565"))],
    ["tour.webm",url("webm",webm.replace("7765626d","00000000"))],
    ["tour.webm",url("webm",webm.slice(0,-12))],
    ["tour.webm",url("webm",webm.replace("67ff","6700"))],
    ["tour.webm",url("webm",webm.replace("67ff","6787"))],
    // A DocType-shaped payload inside a Void element is not a declaration.
    ["tour.webm",url("webm","1a45dfa389ec874282847765626d" + segment)],
    ["tour.webm",url("webm","1a45dfa38e4282847765626d4282847765626d" + segment)],
    ["tour.webm",url("webm","1a45dfa3894282847765626decff" + segment)],
    ["tour.webm",url("webm",webm.replace("a39f","a300"))],
  ]) {
    assert.throws(() => parseMediaExport(name, dataUrl));
    assert.equal(phone({name, dataUrl}), undefined);
  }
  const f = await fixture();
  await f.emit({type:"host-context",value:{methods:["media.export","media.put"]}});
  const clip = {name:"tour.webm",dataUrl:url("webm",webm)};
  await assert.rejects(f.cove.media.export({name:"tour.zip",files:[clip]}));
  await assert.rejects(f.cove.media.put(clip));
  const result = f.cove.media.export(clip);
  const req = f.sent.at(-1);
  assert.equal(req.method,"media.export");
  assert.equal(req.params.dataUrl,clip.dataUrl);
  await f.emit({type:"response",id:req.id,value:{downloaded:false}});
  assert.equal((await result).downloaded,false);
});

test("SDK cancels pending host tools on pagehide and starts a new host session after cache restoration", async () => {
 const f = await fixture();
 const documentId = f.sent[0].documentId;
 const pending = f.cove.files.save({name: "notes.txt", text: "Unsaved text"});
 f.listeners.get("pagehide")({persisted: true});
 await assert.rejects(pending, /cancelled/);
 assert.equal(f.sent.at(-1).type, "sdk-pagehide");
 assert.equal(f.sent.at(-1).documentId, documentId);
 f.listeners.get("pageshow")({persisted: true});
 assert.equal(f.sent.at(-1).type, "sdk-ready");
 assert.notEqual(f.sent.at(-1).documentId, documentId);
 assert.equal(f.sent.filter(message => message.type === "request").length, 1);
});

test("a cached desktop App cancels model and draft observations but retains service requests", async () => {
  for (const phone of [false, true]) {
    const f = await fixture(phone);
    const model = f.cove.ai.generate("Test");
    const draft = f.cove.chat.addToDraft("Test");
    const cancel = f.cove.ai.cancel();
    const sql = f.cove.sql.dataVersion();
    const requests = f.sent.filter(message => message.type === "request");
    assert.deepEqual(requests.map(request => request.method), ["ai.generate", "chat.addToDraft", "ai.cancel", "sql.dataVersion"]);
    assert.ok(requests.every(request => request.documentId === undefined));
    f.listeners.get("pagehide")({persisted: true});
    f.listeners.get("pageshow")({persisted: true});
    // Late replies must not complete stale desktop observations. The paired
    // phone retains its private port across cache restoration.
    for (const {id} of requests) await f.emit({type: "response", id, value: "done"});
    for (const pending of [model, draft]) {
      if (phone) assert.equal(await pending, "done");
      else await assert.rejects(pending, {code: "cancelled"});
    }
    assert.equal(await cancel, "done");
    assert.equal(await sql, "done");
  }
});

test("failed initial context delivery rolls back only a newly registered listener", async () => {
  const f = await fixture();
  let calls = 0, fail = true;
  function listener() {
    calls++;
    if (fail) throw new Error("Initial context rejected");
  }
  const subscribe = () => f.cove.ui.onContextChange(listener);
  assert.throws(subscribe, /Initial context rejected/);
  await f.emit({type: "host-context", value: {width: 100}});
  assert.equal(calls, 1);
  fail = false;
  const stop = subscribe();
  fail = true;
  assert.throws(subscribe, /Initial context rejected/);
  fail = false;
  await f.emit({type: "host-context", value: {width: 200}});
  assert.equal(calls, 4);
  stop();
  await f.emit({type: "host-context", value: {width: 300}});
  assert.equal(calls, 4);
});

test("SDK requests automatic speech only from a host that offers view approval", async () => {
 const f = await fixture();
 const options = {text: "A new reply", language: "en-US", autoplay: true};
 await assert.rejects(f.cove.speech.setAutoplay({enabled: true}), /automatic reading/);
 await assert.rejects(f.cove.speech.speak(options), /automatic reading/);
 await f.emit({type: "host-context", value: {methods: ["speech.setAutoplay", "speech.speak"], speechAutoplay: false}});
 const enable = f.cove.speech.setAutoplay({enabled: true});
 assert.equal(f.sent.at(-1).method, "speech.setAutoplay");
 assert.equal(f.sent.at(-1).documentId, f.sent[0].documentId);
 await f.emit({type: "host-context", value: {speechAutoplay: true}});
 await f.emit({type: "response", id: f.sent.at(-1).id, value: {enabled: true}});
 assert.equal((await enable).enabled, true);
 assert.equal(f.cove.ui.getContext().speechAutoplay, true);
 const pending = f.cove.speech.speak(options);
 assert.equal(f.sent.at(-1).params.autoplay, true);
 f.listeners.get("pagehide")();
 await assert.rejects(pending, /cancelled/);
});

test("camera capture stays off for inline views, old hosts and mismatched phone contexts", async () => {
  const method = "camera.capture";
  const f = await fixture();
  for (const value of [{surface: "page", methods: []}, {surface: "inline", methods: [method]},
    {surface: "page", phone: true, camera: true, connected: true, methods: [method]}]) {
    await f.emit({type: "host-context", value});
    assert.equal(f.cove.supports(method), false);
    await assert.rejects(f.cove.camera.capture(), /camera capture/);
  }
  const phone = await fixture(true);
  await phone.window.covePhonePort.onmessage({data: {
    namespace: "cove-spike", type: "host-context", value: {surface: "page", methods: [method]},
  }});
  assert.equal(phone.cove.supports(method), false);
  await assert.rejects(phone.cove.camera.capture(), /camera capture/);
  assert.equal([...f.sent, ...phone.sent].some(message => message.type === "request"), false);
});

test("a current, connected phone page can return one reviewed photo on its private port", async () => {
  const f = await fixture(true), documentId = f.sent[0].documentId;
  const receive = data => f.window.covePhonePort.onmessage({data: {namespace: "cove-spike", ...data}});
  const method = "camera.capture";
  const context = {surface: "page", phone: true, connected: true, camera: true, phoneCanEdit: false, methods: [method]};
  await receive({type: "host-context", value: context});
  assert.equal(f.cove.supports(method), false);
  for (const mismatch of [{phone: false}, {surface: "inline"}, {camera: false}, {methods: []}, {connected: false}]) {
    await receive({type: "host-context", documentId, value: {...context, ...mismatch}});
    assert.equal(f.cove.supports(method), false);
    await assert.rejects(f.cove.camera.capture({count: 1}), /camera capture/);
  }
  await receive({type: "host-context", documentId, value: context});
  assert.equal(f.cove.supports(method), true);
  assert.equal(f.cove.ui.getContext().phoneCanEdit, false);
  for (const options of [{count: 2}, {count: 1, cues: ["Smile"]}, null, []]) {
    await assert.rejects(f.cove.camera.capture(options), /one photo/);
  }
  assert.equal(f.sent.some(message => message.type === "request"), false);
  const pending = f.cove.camera.capture({count: 1});
  const request = f.sent.at(-1);
  assert.equal(request.documentId, documentId);
  assert.equal(request.method, method);
  assert.deepEqual(request.params, {count: 1});
  const value = {photos: [{dataUrl: "data:image/jpeg;base64,/9j/2Q==", mimeType: "image/jpeg", width: 320, height: 240}]};
  await receive({type: "response", id: request.id, value: null});
  await receive({type: "response", id: request.id, documentId: "other", value: null});
  await receive({type: "response", id: request.id, documentId, value});
  assert.equal(await pending, value);
  const cancelled = f.cove.camera.capture();
  await receive({type: "response", id: f.sent.at(-1).id, documentId, value: null});
  assert.equal(await cancelled, null);
  await receive({type: "host-context", value: {connected: false}});
  assert.equal(f.cove.supports(method), false);
  assert(!JSON.stringify(f.sent).includes("data:image/"));
});

test("phone camera looks require explicit capability negotiation and return on the requesting port", async () => {
  const f = await fixture(true), documentId = f.sent[0].documentId;
  const receive = data => f.window.covePhonePort.onmessage({data:{namespace:"cove-spike",documentId,...data}});
  const context = {surface:"page",phone:true,connected:true,camera:true,methods:["camera.capture"]};
  const options = {count:3,timerSeconds:3,look:{zoom:2},highResolution:true};
  await receive({type:"host-context",value:context});
  await assert.rejects(f.cove.camera.capture(options),/one photo/);
  await receive({type:"host-context",value:{...context,cameraLooks:true}});
  assert.equal(f.cove.ui.getContext().cameraLooks,true);
  for (const params of [{count:2},{count:4},{effect:"film"},{audio:true}])
    await assert.rejects(f.cove.camera.capture(params),/one or three/);
  const pending = f.cove.camera.capture(options);
  const request = f.sent.at(-1);
  assert.deepEqual(request.params,options);
  const value = {photos:Array(3).fill({dataUrl:"data:image/jpeg;base64,/9j/2Q=="}),look:{zoom:3}};
  await receive({type:"response",id:request.id,value});
  assert.equal(await pending,value);
});

test("reference frames require an advertised host feature on Mac and paired phone", async () => {
  for (const phone of [true,false]) {
    const f = await fixture(phone), documentId = f.sent[0].documentId;
    const context = {surface:"page",phone,connected:true,camera:true,cameraLooks:true,methods:["camera.capture"]};
    const params = {reference:{width:1,height:1,pixels:new Uint8ClampedArray(4),opacity:40}};
    await f.emit({type:"host-context",documentId,value:context});
    await assert.rejects(f.cove.camera.capture(params),/reference frames/);
    await f.emit({type:"host-context",documentId,value:{...context,cameraReference:true}});
    const pending = f.cove.camera.capture(params);
    const request = f.sent.at(-1);
    assert.deepEqual(request.params,params);
    assert.equal(request.documentId,documentId);
    await f.emit({type:"response",documentId,id:request.id,value:null});
    assert.equal(await pending,null);
  }
});

test("camera capture binds a single foreground burst to the requesting document for two minutes", async () => {
  let timer;
  const f = await fixture(false, (expire, ms) => { timer = {expire, ms}; });
  const method = "camera.capture", documentId = f.sent[0].documentId;
  await f.emit({type: "host-context", value: {surface: "panel", methods: [method]}});
  assert.equal(f.cove.supports(method), true);
  const options = {count: 2, intervalMs: 3000, mirror: true, cues: ["Smile", "Wave"],
    voiceLanguage: "en-US", voiceEngine: "local", faceMasks: [5, 14], sound: false, effect: "sakura",
    beauty: [[30, 20, 15, 10], [0, 0, 0, 0]]};
  const result = f.cove.camera.capture(options);
  const request = f.sent.at(-1);
  assert.equal(timer.ms, 120000);
  assert.equal(request.method, method);
  assert.equal(request.documentId, documentId);
  assert.deepEqual(request.params, options);
  const photo = {dataUrl: "data:image/jpeg;base64,/9j/2Q==", mimeType: "image/jpeg", width: 320, height: 240};
  const value = {photos: [photo, photo]};
  await f.emit({type: "response", id: request.id, documentId: "another", value: null});
  await f.emit({type: "response", id: request.id, documentId, value});
  assert.equal(await result, value);
  const cancelled = f.cove.camera.capture();
  assert.deepEqual(Object.keys(f.sent.at(-1).params), []);
  await f.emit({type: "response", id: f.sent.at(-1).id, documentId, value: null});
  assert.equal(await cancelled, null);
  const expired = f.cove.camera.capture();
  timer.expire();
  await assert.rejects(expired, /interrupted/);
  const pending = f.cove.camera.capture();
  f.listeners.get("pagehide")();
  await assert.rejects(pending, /cancelled/);
  assert(!JSON.stringify(f.sent).includes("data:image/"));
});

test("image methods require a foreground image host and bind results to the App document", async () => {
 const f = await fixture();
 const methods = ["images.recognize", "images.generate"];
 for (const method of methods) {
  await assert.rejects(f.cove.images[method.split(".")[1]]({prompt:"A boat"}), /local image tools/);
 }
 await f.emit({type:"host-context", value:{surface:"page", methods}});
 for (const method of methods) {
  const result = f.cove.images[method.split(".")[1]]({prompt:"A boat"});
  const request = f.sent.at(-1);
  assert.equal(request.method, method);
  assert.equal(request.documentId, f.sent[0].documentId);
  assert.deepEqual(Object.keys(request.params), ["prompt"]);
  await f.emit({type:"response", id:request.id, value:null});
  assert.equal(await result, null);
 }
});
test("role calls use the configured IDs for each speaker", async () => {
  const f = await fixture();
  await f.emit({type:"host-context", value:{methods:["ai.generate", "speech.read"], modelRoles:["pro", "con"]}});
  for (const role of f.cove.ui.getContext().modelRoles) {
    const generation = f.cove.ai.generate("Give your argument.", {role});
    const request = f.sent.at(-1);
    assert.equal(request.params.role, role);
    await f.emit({type:"response", id:request.id, value:"An argument."});
    const reading = f.cove.speech.read({text:await generation, role});
    assert.equal(f.sent.at(-1).params.role, role);
    await f.emit({type:"response", id:f.sent.at(-1).id, value:{accepted:true}});
    assert.equal((await reading).accepted, true);
  }
  await assert.rejects(f.cove.ai.generate("Hello.", {role:"missing"}), /Unknown model role/);
});
test("webpage reading uses the foreground host and passes its result to the App", async () => {
  const f = await fixture();
  const url = "https://example.org/article";
  await assert.rejects(f.cove.web.readPage({url}), /webpage reading/);
  await f.emit({type:"host-context", value:{methods:["web.readPage"]}});
  const promise = f.cove.web.readPage({url});
  const request = f.sent.at(-1);
  assert.equal(request.method, "web.readPage");
  assert.equal(request.params.url, url);
  assert.equal(request.documentId, f.sent[0].documentId);
  const page = {url, title:"Article", text:"Readable text"};
  await f.emit({type:"response", id:request.id, value:page});
  assert.deepEqual(await promise, page);
});

test("local-only generation requires an advertising host and sends a document-bound request", async () => {
  const f = await fixture();
  await assert.rejects(f.cove.ai.generateLocal("An Innkeeper"), /local-only text generation/);
  assert.ok(!f.sent.some(item => item.type === "request"));
  await f.emit({type: "host-context", value: {methods: ["ai.generateLocal"]}});
  const pending = f.cove.ai.generateLocal("An Innkeeper");
  assert.equal(f.sent.at(-1).method, "ai.generateLocal");
  assert.equal(f.sent.at(-1).params.prompt, "An Innkeeper");
  assert.equal(f.sent.at(-1).documentId, f.sent[0].documentId);
  await f.emit({type: "response", id: f.sent.at(-1).id, value: "A local reply"});
  assert.equal(await pending, "A local reply");
});

test("browser selection is observable on startup and changes, and acknowledgment belongs to the document", async () => {
  const f = await fixture();
  const s = {format: "cove.browser-selection/1", id: "delivery", text: "First\nSecond", domain: "example.test"};
  await assert.rejects(f.cove.ui.acceptBrowserSelection(s.id), /No browser selection/);
  const context = {surface: "panel", methods: ["ui.acceptBrowserSelection"], browserSelection: s};
  await f.emit({type: "host-context", value: context});
  assert.equal(f.cove.ui.getContext().browserSelection, undefined);
  await f.emit({type: "host-context", documentId: "previous-document", value: context});
  assert.equal(f.cove.ui.getContext().browserSelection, undefined);
  await f.emit({type: "host-context", documentId: f.sent[0].documentId, value: context});
  await f.emit({type: "theme", value: "light"});
  await f.cove.ready;
  const seen = [];
  f.cove.ui.onContextChange(context => seen.push(context.browserSelection?.id));
  assert.equal(f.cove.ui.getContext().browserSelection.text, s.text);
  const ack = f.cove.ui.acceptBrowserSelection(s.id);
  const request = f.sent.at(-1);
  assert.equal(request.documentId, f.sent[0].documentId);
  assert.notEqual(request.documentId, request.id);
  assert.equal(request.method, "ui.acceptBrowserSelection");
  assert.equal(request.params.id, s.id);
  await f.emit({type: "response", id: request.id, value: {ok: true}});
  await ack;
  await f.emit({type: "host-context", documentId: f.sent[0].documentId, value: {methods: [], browserSelection: undefined}});
  await f.emit({type: "host-context", value: {width: 320}});
  assert.deepEqual(seen, [s.id, undefined, undefined]);
  assert.equal(f.cove.supports("ui.acceptBrowserSelection"), false);
});

async function excerptFixture(t, seed) {
  const { DatabaseSync } = await import("node:sqlite");
  const database = new DatabaseSync(":memory:");
  t.after(() => database.close());
  const source = await readFile(new URL("../services/local-service/internal/appruntime/testdata/excerpt/shelf.js", import.meta.url), "utf8");
  let initialContext, deliver;
  const main = {replaceChildren(...articles) { this.articles = articles; }};
  const status = {};
  const document = {
    querySelector: selector => selector === "main" ? main : status,
    createElement: () => ({append(...children) { this.children = children; }}),
  };
  const cove = {
    ready: Promise.resolve(), supports: () => true,
    sql: {
      migrate(steps) {
        for (const step of steps.flat()) database.exec(step.sql);
        seed?.(database);
      },
      execute: (sql, args) => database.prepare(sql).run(...args),
      query(sql, args = []) {
        const rows = database.prepare(sql).all(...args);
        // Match the host's encoded row budget, including Go's JSON escaping.
        const bytes = rows.reduce((total, row) => total + Buffer.byteLength(
          JSON.stringify(row).replace(/[&<>\u2028\u2029]/gu, "\\u0000"),
        ), 0);
        if (bytes > 256 * 1024) throw new Error("App query result is too large");
        return rows;
      },
    },
    ui: {
      onContextChange(listener) { deliver = listener; listener(initialContext); },
    },
  };
  return {
    cove, database, main, status,
    start(context = {surface: "panel"}) {
      initialContext = context;
      return vm.runInNewContext(source, {cove, document});
    },
    deliver: context => deliver(context),
  };
}

test("the SDK only accepts suggested text addressed to its document", async () => {
  const f = await fixture();
  const documentId = f.sent[0].documentId;
  const suggestedText = {origin: "passage", text: "Selected meeting notes"};
  const value = {surface: "panel", suggestedText};
  await f.emit({type: "host-context", value});
  await f.emit({type: "host-context", documentId: "previous-document", value});
  assert.equal(f.cove.ui.getContext().suggestedText, undefined);
  await f.emit({type: "host-context", documentId, value});
  assert.equal(f.cove.ui.getContext().suggestedText, suggestedText);
  await f.emit({type: "host-context", value: {suggestedText: undefined}});
  assert.equal(f.cove.ui.getContext().suggestedText, suggestedText);
  await f.emit({type: "host-context", documentId, value: {suggestedText: undefined}});
  assert.equal(f.cove.ui.getContext().suggestedText, undefined);
});

for (const [kind, value] of Object.entries({
  suggestion: {suggestedText: {origin: "passage", text: "Selected meeting notes"}},
  selection: {handoff: {id: 1, snapshot: {text: "Saved"}, text: "Trial"}},
  browserSelection: {browserSelection: {id: "excerpt", text: "Selected text"}},
  browserTable: {browserTable: {id: "table", rows: [["Reviewed"]]}},
  browserSession: {browserSession: {id: "session", activeAnchor: "reviewed-row"}},
  browserReply: {rows: [["Picked"]], anchors: ["reviewed-row"]},
  capture: {photos: []},
})) test(`the container drops a queued ${kind} when its recipient navigates`, async () => {
  const source = await readFile(new URL("../services/local-service/internal/appruntime/assets/container.js", import.meta.url), "utf8");
  const received = [];
  let onMessage, onLoad;
  const origin = "http://127.0.0.1:19520";
  const parent = {postMessage() {}};
  const contentWindow = {postMessage: message => received.push(message)};
  const frame = {contentWindow, addEventListener: (_, listener) => { onLoad = listener; }};
  const document = {querySelector: () => frame, documentElement: {dataset: {}}};
  vm.runInNewContext(source, {performance, document, location: {origin}, parent, addEventListener: (_, listener) => { onMessage = listener; }});

  const message = (source, data) => onMessage({source, origin: source === parent ? origin : "null", data: {namespace: "cove-spike", ...data}});
  const handoff = {type: (kind === "browserReply" || kind === "capture") ? "response" : "host-context", documentId: "recipient", value};
  message(parent, handoff);
  message(contentWindow, {type: "sdk-ready", documentId: "recipient"});
  onLoad();
  message(parent, handoff);
  assert.equal(received.length, 1);
  assert.equal(received[0].value, value);
  message(contentWindow, {type: "sdk-pagehide", documentId: "recipient"});
  message(parent, handoff);
  onLoad();
  message(contentWindow, {type: "sdk-ready", documentId: "replacement"});
  message(parent, handoff);
  message(parent, {type: "host-context", documentId: "replacement", value: {surface: "panel"}});
  assert.equal(received.length, 2);
  assert.equal(received[1].value.surface, "panel");
});

test("excerpt fixture saves one row when contexts repeat or an acknowledgment is lost", async t => {
  const {cove, database, main, status, start, deliver} = await excerptFixture(t);
  const saved = {id: "same-delivery", format: "cove.browser-selection/1", text: "A\nB", domain: "example.test"};
  const context = {surface: "panel", browserSelection: saved};
  let acknowledgments = 0;
  const firstAck = Promise.withResolvers();
  cove.ui.acceptBrowserSelection = async id => {
    assert.equal(id, saved.id);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM excerpts").get().n, 1);
    if (++acknowledgments === 1) await firstAck.promise;
    if (acknowledgments === 2) throw new Error("Test retry interrupted");
  };
  await start(context);
  assert.equal(acknowledgments, 1);
  const repeated = [deliver(context), deliver(context)];
  firstAck.reject(new Error("Test acknowledgment lost"));
  await Promise.all(repeated);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(acknowledgments, 2);
  assert.equal(main.articles[0]?.children[0].textContent, saved.text);
  assert.equal(status.textContent, "Test retry interrupted");
  await deliver(context);
  assert.equal(acknowledgments, 3);
  assert.equal(status.textContent, "Saved excerpts");
  assert.equal(database.prepare("SELECT body FROM excerpts").get().body, saved.text);
});

test("excerpt fixture reads the newest 50 long selections in bounded queries", async t => {
  const body = index => String(index).padStart(2, "0") + "&".repeat(11998);
  const url = "https://example.test/" + "&".repeat(2500);
  const {database, main, status, start} = await excerptFixture(t, db => {
    const insert = db.prepare("INSERT INTO excerpts(id, body, domain, url) VALUES (?, ?, ?, ?)");
    for (let index = 1; index <= 52; index++) {
      insert.run(String(index), body(index), "example.test", url);
    }
  });
  await start();
  assert.equal(status.textContent, "Saved excerpts");
  assert.deepEqual(main.articles.map(article => article.children[0].textContent),
    Array.from({length: 50}, (_, index) => body(52 - index)));
  assert.equal(main.articles[0].children[1].textContent, url.slice(0, 2048) + "…");
  assert.equal(database.prepare("SELECT url FROM excerpts WHERE id = '52'").get().url, url);
});

test("excerpt fixture saves and acknowledges a selection while history reads fail", async t => {
  const {cove, database, status, start} = await excerptFixture(t);
  const saved = {id: "pending-delivery", format: "cove.browser-selection/1", text: "New excerpt", domain: "example.test"};
  const historyRead = Promise.withResolvers();
  cove.sql.query = () => historyRead.promise;
  const acknowledgments = [];
  cove.ui.acceptBrowserSelection = async id => {
    assert.equal(database.prepare("SELECT body FROM excerpts WHERE id = ?").get(id).body, saved.text);
    acknowledgments.push(id);
  };
  const started = start({surface: "panel", browserSelection: saved});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(acknowledgments, [saved.id]);
  historyRead.reject(new Error("History read failed"));
  await started;
  assert.equal(status.textContent, "History read failed");
});

test("saved view height and panel draft requests are tied to the SDK document", async () => {
  const f = await fixture();
  for (const [method, value, key] of [["reviewContext",undefined,"text"],["setInlineHeight",240,"height"],["openPanelWithDraft","trial","text"]]) {
    const pending = f.cove.ui[method](value);
    const message = f.sent.at(-1);
    assert.equal(message.documentId, f.sent[0].documentId);
    assert.equal(message.method,"ui."+method);
    assert.equal(message.params[key],value);
    await f.emit({type:"response",id:message.id,value:{ok:true}});
    assert.equal((await pending).ok,true);
  }
});

test("panel handoffs require the intended SDK document", async () => {
  const f = await fixture();
  const handoff = {id: 1, snapshot: {text: "Saved"}, text: "Trial"};
  const context = {type: "host-context", value: {surface: "panel", handoff}};
  await f.emit(context);
  await f.emit({...context, documentId: "different"});
  assert.equal(f.cove.ui.getContext().handoff, undefined);
  await f.emit({...context, documentId: f.sent[0].documentId});
  assert.equal(f.cove.ui.getContext().handoff, handoff);
});

test("host SDK functions and author declarations match the method registry", async () => {
  const { sdkMethods } = await import("../apps/web/src/lib/browser-app-contract.ts");
  const { cove } = await fixture();
  function publicMethods(group, prefix) {
    return Object.entries(group).flatMap(([key, value]) => {
      const name = prefix + "." + key;
      if (typeof value === "function") return [name];
      return value && typeof value === "object" ? publicMethods(value, name) : [];
    });
  }
  const methods = Object.entries(cove).flatMap(([group, members]) =>
    members && typeof members === "object" ? publicMethods(members, group) : []);
  assert.equal(cove.sdkVersion, "1.26.0");
  assert.deepEqual(methods.sort(), Object.keys(sdkMethods).sort());

  // Parse the author kit separately so its global `cove` never enters the host's type environment.
  const { createRequire } = await import("node:module");
  const ts = createRequire(new URL("../apps/web/package.json", import.meta.url))("typescript");
  const source = await readFile(new URL("../docs/cove-sdk.d.ts", import.meta.url), "utf8");
  const file = ts.createSourceFile("cove-sdk.d.ts", source, ts.ScriptTarget.Latest);
  const sdk = file.statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === "CoveSDK");
  const declared = [];
  function collectDeclarations(members, prefix) {
    for (const method of members) {
      const name = prefix + method.name.text;
      if (ts.isPropertySignature(method) && method.type && ts.isTypeLiteralNode(method.type))
        collectDeclarations(method.type.members, name + ".");
      if (!prefix || !ts.isMethodSignature(method)) continue;
      declared.push(name);
      const options = method.parameters[0]?.type;
      if (sdkMethods[name]?.route === "tool" && options && ts.isTypeLiteralNode(options)) {
        assert.deepEqual(options.members.map(field => field.name.text).sort(), [...sdkMethods[name].params].sort(), name);
      }
    }
  }
  collectDeclarations(sdk.members, "");
  assert.deepEqual(declared.sort(), methods);
});

test("each SDK request uses its registered wire name and document binding", async () => {
  const { sdkMethods } = await import("../apps/web/src/lib/browser-app-contract.ts");
  const f = await fixture();
  const documentId = f.sent[0].documentId;
  await f.emit({ type: "host-context", documentId, value: { surface: "panel", methods: Object.keys(sdkMethods) } });
  for (const [name, entry] of Object.entries(sdkMethods)) {
    if (entry.route === "context" || entry.route === "action") continue;
    const path = name.split(".");
    const method = path.pop();
    const group = path.reduce((parent, key) => parent[key], f.cove);
    const params = name === "media.put" ? {dataUrl:"data:image/jpeg;base64,/9j/"} :
      name === "audio.save" ? {name:"take.wav", bytes:new ArrayBuffer(46)} : {};
    const response = group[method](params);
    const message = f.sent.at(-1);
    assert.equal(message.type, "request", name);
    assert.equal(message.method, name);
    const bound = ["tool", "extension", "review", "inline", "transfer"].includes(entry.route) || name.startsWith("media.") || name === "ai.generateLocal" || name === "chat.updateReply" || name === "ui.openChromeSetup";
    assert.equal(message.documentId, bound ? documentId : undefined, name);
    if (entry.route === "service") {
      assert.deepEqual(Object.keys(message.params), entry.service.fields, name);
    }
    await f.emit({ type: "response", id: message.id, documentId:message.documentId, value: name === "media.get" ? null : {} });
    await response;
  }
});

test("browser tools require a live document and bind replies to the requesting frame", async () => {
  const f = await fixture();
  const {documentId} = f.sent[0];
  await assert.rejects(f.cove.browser.requestSession({purpose:"Offers"}), /side panel/);
  await assert.rejects(f.cove.browser.openSource({}), /side panel/);
  const value = {surface:"panel", methods:["browser.openSource","browser.requestSession","browser.pick","browser.nextPage","browser.extend","browser.highlight","browser.close"]};
  await f.emit({type:"host-context", documentId:"wrong", value});
  assert.equal(f.cove.supports("browser.pick"),false);
  await f.emit({type:"host-context",documentId,value});
  const source = {url:"https://books.example/",quote:"A book",captured:1,proof:"test"};
  const opened = f.cove.browser.openSource(source);
  const sent = f.sent.at(-1);
  assert.equal(sent.method,"browser.openSource");
  assert.equal(sent.documentId,documentId);
  assert.deepEqual({...sent.params},{source});
  await f.emit({type:"response",id:sent.id,documentId,value:{ok:true}});
  assert.equal((await opened).ok,true);
  const pending = f.cove.browser.requestSession({purpose:"Offers"});
  const request = f.sent.at(-1);
  await f.emit({type:"response",id:request.id,documentId:"wrong",value:{id:"wrong"}});
  await f.emit({type:"response",id:request.id,documentId,value:{id:"test",domain:"example.test"}});
  const session = await pending;
  assert.equal(session.id,"test");
  for (const [method,params] of [["highlight",{id:"test",anchor:"row"}],["highlight",{id:"test",anchor:null}],["extend",{id:"test"}]]) {
    const task = session[method](params.anchor, "ignored");
    const msg = f.sent.at(-1);
    assert.equal(msg.documentId,documentId);
    assert.equal(msg.method,"browser." + method);
    assert.deepEqual({...msg.params},params);
    await f.emit({type:"response",id:msg.id,documentId,value:null});
    await task;
  }
  const navigation = session.nextPage("https://ignored.test/");
  const next = f.sent.at(-1);
  assert.equal(next.method, "browser.nextPage");
  assert.equal(next.documentId,documentId);
  assert.deepEqual(Object.keys(next.params),["id"]);
  assert.equal(next.params.id,"test");
  await f.emit({type:"response",id:next.id,documentId,value:null});
  assert.equal(await navigation,null);
  const pick = session.pick();
  assert.equal(f.sent.at(-1).params.id, "test");
  f.listeners.get("pagehide")({});
  await assert.rejects(pick, /cancelled/);
});

test("tab tools require explicit support in the paired panel document", async () => {
  const methods = ["browser.tabs.list", "browser.tabs.prepare", "browser.tabs.commit"];
  for (const [surface, phone, readOnly] of [["page", false], ["inline", false], ["panel", true], ["panel", false, true]]) {
    const f = await fixture(phone);
    await f.emit({type:"host-context", documentId:f.sent[0].documentId, value:{surface, methods, readOnly}});
    for (const method of methods) assert.equal(f.cove.supports(method), false);
    await assert.rejects(f.cove.browser.tabs.list(), /side panel/);
    assert.equal(f.sent.length, 1);
  }
  const f = await fixture();
  const {documentId} = f.sent[0];
  const value = {surface:"panel", methods};
  await f.emit({type:"host-context", value:{surface:"panel", methods:"browser.tabs.list"}});
  assert.equal(f.cove.supports("browser.tabs.list"), false);
  for (const id of [undefined, "other"]) {
    await f.emit({type:"host-context", documentId:id, value});
    await assert.rejects(f.cove.browser.tabs.list(), /side panel/);
  }
  await f.emit({type:"host-context", documentId, value:{...value, methods:methods.slice(0,1)}});
  await assert.rejects(f.cove.browser.tabs.commit({approval:"unused"}), /side panel/);
  await f.emit({type:"host-context", documentId, value});
  for (const [name, params] of [
    ["list", {}],
    ["prepare", {action:"pull", token:"snapshot", ids:["a","b"]}],
    ["commit", {approval:"once"}],
  ]) {
    const method = "browser.tabs." + name;
    assert.equal(f.cove.supports(method), true);
    const result = f.cove.browser.tabs[name](name === "list" ? {ignored:true} : params);
    const request = f.sent.at(-1);
    assert.equal(request.method, method);
    assert.equal(request.documentId, documentId);
    assert.deepEqual({...request.params}, params);
    await f.emit({type:"response", id:request.id, value:"missing"});
    await f.emit({type:"response", id:request.id, documentId:"other", value:"stale"});
    await f.emit({type:"response", id:request.id, documentId, value:"ok"});
    assert.equal(await result, "ok");
  }
  const pending = f.cove.browser.tabs.prepare({action:"restore"});
  f.listeners.get("pagehide")({});
  await assert.rejects(pending, /cancelled/);
  await assert.rejects(f.cove.browser.tabs.list(), /side panel/);
});

test("tab return notifications require the current document even without a method list", async () => {
  const f = await fixture();
  const {documentId} = f.sent[0];
  const notice = {type:"host-context", value:{endedTabReturn:"return-1"}};
  await f.emit(notice);
  await f.emit({...notice, documentId:"other"});
  assert.equal(f.cove.ui.getContext().endedTabReturn, undefined);
  await f.emit({...notice, documentId});
  assert.equal(f.cove.ui.getContext().endedTabReturn, "return-1");
});

test("a panel cached before its first tab announcement rejects the delayed announcement on restore", async () => {
  for (const partial of [false, true]) {
    const f = await fixture();
    const {documentId} = f.sent[0];
    if (partial) await f.emit({type:"host-context", documentId, value:{width:320}});
    f.listeners.get("pagehide")({persisted:true});
    f.tick();
    assert.equal(f.sent.at(-1).type, "sdk-pagehide");
    f.listeners.get("pageshow")({persisted:true});
    const restored = f.sent.at(-1);
    const value = {surface:"panel", methods:["browser.tabs.list"]};
    await f.emit({type:"host-context", documentId, value:{...value, endedTabReturn:"old"}});
    assert.equal(f.cove.supports("browser.tabs.list"), false);
    assert.equal(f.cove.ui.getContext().endedTabReturn, undefined);
    await assert.rejects(f.cove.browser.tabs.list(), /Ask Cove/);
    await f.emit({type:"host-context", documentId:restored.documentId, value});
    assert.equal(f.cove.supports("browser.tabs.list"), true);
  }
});

test("a cached panel drops tab state and waits for a fresh host announcement", async () => {
  const f = await fixture();
  const {documentId} = f.sent[0];
  const methods = ["sql.query", "browser.tabs.list"];
  const context = {type:"host-context", documentId, value:{surface:"panel", methods}};
  const previous = {...context, value:{...context.value, endedTabReturn:"old"}};
  await f.emit(previous);
  assert.equal(f.cove.supports("browser.tabs.list"), true);
  f.listeners.get("pagehide")({persisted:true});
  assert.equal(f.sent.at(-1).documentId, documentId);
  assert.equal(f.cove.ui.getContext().endedTabReturn, undefined);
  assert.equal(f.cove.supports("sql.query"), true);
  await f.emit(previous);
  f.listeners.get("pageshow")({persisted:true});
  const restored = f.sent.at(-1);
  assert.equal(restored.type, "sdk-ready");
  // A message queued before pagehide can arrive only after pageshow.
  await f.emit(previous);
  assert.equal(f.cove.supports("browser.tabs.list"), false);
  assert.equal(f.cove.ui.getContext().endedTabReturn, undefined);
  assert.notEqual(restored.documentId, documentId);
  await f.emit({...context, documentId:restored.documentId});
  assert.equal(f.cove.supports("browser.tabs.list"), true);
  await f.emit(previous);
  assert.equal(f.cove.ui.getContext().endedTabReturn, undefined);
  const list = f.cove.browser.tabs.list();
  const request = f.sent.at(-1);
  assert.equal(request.documentId, restored.documentId);
  await f.emit({type:"response", id:request.id, documentId, value:"stale"});
  await f.emit({type:"response", id:request.id, documentId:restored.documentId, value:"current"});
  assert.equal(await list, "current");
});

test("only unacknowledged tab commits report an unknown outcome on pagehide or timeout", async () => {
  for (const reason of ["pagehide", "timeout"]) {
    const timers = [];
    const f = await fixture(false, expire => timers.push(expire));
    const {documentId} = f.sent[0];
    const methods = ["browser.tabs.list", "browser.tabs.prepare", "browser.tabs.commit"];
    await f.emit({type:"host-context", documentId, value:{surface:"panel", methods}});
    const tabs = f.cove.browser.tabs;
    const list = tabs.list();
    const review = tabs.prepare({action:"restore", token:"snapshot", ids:["a"]});
    const commit = tabs.commit({approval:"once"});
    const {id} = f.sent.at(-1);
    await f.emit({type:"response", id, documentId:"other", value:{ok:true}});
    if (reason === "pagehide") f.listeners.get("pagehide")({persisted:true});
    else for (const expire of timers) expire();
    const expected = reason === "pagehide"
      ? {code:"cancelled", message:/cancelled/}
      : {code:"timeout", message:/interrupted/};
    await assert.rejects(list, expected);
    await assert.rejects(review, expected);
    await assert.rejects(commit, {code:"tab_commit_unknown", message:/unknown.*this copy.*pending return/});
    await f.emit({type:"response", id, documentId, value:{ok:true}});
    if (reason === "pagehide") f.listeners.get("pageshow")({persisted:true});
    assert.equal(f.sent.filter(message => message.method === "browser.tabs.commit").length, 1);
  }
});

test("database change tokens are read without parameters or a copy identifier", async()=>{
 const f=await fixture();
 const version=f.cove.sql.dataVersion();
 const request=f.sent.at(-1);
 assert.equal(request.method,"sql.dataVersion");
 assert.deepEqual(Object.keys(request.params),[]);
 await f.emit({type:"response",id:request.id,value:"session-2"});
 assert.equal(await version,"session-2");
});

test("phone SDK preserves the same port and pending host request across cache restoration", async()=>{
 const f=await fixture(true);
 const pending=f.cove.ui.confirm({title:"Continue?"});
 const request=f.sent.at(-1);
 f.listeners.get("pagehide")({persisted:true});
 f.listeners.get("pageshow")({persisted:true});
 await f.window.covePhonePort.onmessage({data:{namespace:"cove-spike",type:"response",id:request.id,value:true}});
 assert.equal(await pending,true);
 assert.deepEqual(f.sent.map(x=>x.type),["sdk-ready","request","sdk-ready"]);
 assert.equal(f.sent.at(-1).documentId, f.sent[0].documentId);
});

test("the host container limits requests and suspends only the noisy document", async () => {
  const code = await readFile(new URL("../services/local-service/internal/appruntime/assets/container.js", import.meta.url), "utf8");
  const sent = [];
  let receive, stopped = 0;
  const frame = { contentWindow: {}, addEventListener() {}, remove() { stopped++; } };
  const document = { querySelector: () => frame, documentElement: { dataset: {} } };
  vm.runInNewContext(code, { performance: { now: () => 0 }, document, location: { origin: "https://host.example" },
    parent: { postMessage: msg => sent.push(msg.type) }, addEventListener: (_, fn) => { receive = fn; } });
  const event = { source: frame.contentWindow, origin: "null", data: { namespace: "cove-spike", type: "request" } };
  receive({ ...event, source: {} });
  assert.equal(sent.length, 0);
  for (let i = 0; i < 300; i++) receive(event);
  assert.equal(stopped, 1);
  assert.equal(sent.filter(x => x === "request").length, 240);
  assert.equal(sent.at(-1), "host-suspended");
});

test("local tools compose reviewed results and stay bound to the active App", async () => {
  const f = await fixture();
  const methods = ["local.orient", "local.table", "local.denoise", "local.segments"];
  const documentId = f.sent[0].documentId;
  for (const surface of ["inline", "page"]) {
    await f.emit({type: "host-context", value: {surface, methods, phone: surface === "page"}});
    assert.equal(f.cove.supports("local.orient"), false);
    await assert.rejects(f.cove.local.orient(), /Mac/);
  }
  await f.emit({type: "host-context", value: {surface: "panel", methods, phone: false}});
  assert.equal(f.cove.supports("local.orient"), true);
  await assert.rejects(f.cove.local.depth(), /Mac/);
  const pending = f.cove.local.orient();
  const first = f.sent.at(-1);
  assert.equal(first.documentId, documentId);
  assert.equal(first.method, "local.orient");
  const image = "data:image/png;base64,AAAA";
  await f.emit({type: "response", id: first.id, documentId: "stale", value: null});
  await f.emit({type: "response", id: first.id, documentId, value: {dataUrl: image, angle: 90}});
  const second = f.cove.local.table({image: (await pending).dataUrl, readText: true});
  const request = f.sent.at(-1);
  assert.equal(request.documentId, documentId);
  assert.equal(request.method, "local.table");
  assert.deepEqual(request.params, {image, readText:true});
  await f.emit({type: "response", id:request.id, documentId, value: null});
  assert.equal(await second, null);
  const audio = f.cove.local.denoise();
  f.listeners.get("pagehide")();
  await assert.rejects(audio, /cancelled/);
});
