// Fault-inject only isolated App files. Ordinary Chat must remain usable, and
// repairing the test file must allow a later startup without a data reset.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { createInterface } from "node:readline";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { stopTestProcess } from "./test-process.mjs";

const binary = path.resolve(process.argv[2] ?? ".artifacts/cove-local-service");
const model = http.createServer((request,response) => {
  request.resume();
  if (request.url==="/v1/models") {
    response.setHeader("Content-Type","application/json");
    response.end(JSON.stringify({data:[{id:"startup-fixture",object:"model"}]}));
  } else if (request.url==="/v1/chat/completions") {
    response.setHeader("Content-Type","text/event-stream");
    response.end('data: {"choices":[{"delta":{"content":"Chat remains available."}}]}\n\ndata: [DONE]\n\n');
  } else { response.writeHead(404);response.end(); }
});
await new Promise(resolve=>model.listen(0,"127.0.0.1",resolve));
try {
for (const file of ["browser-apps/registry.json", "browser-app-tasks.sqlite", "browser-app-tasks.sqlite.pending/broken.json"]) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "cove-app-startup-"));
  let service;
  async function start() {
    service = spawn(binary, ["--data-dir", directory, "--port", "19530", "--control-token", randomUUID()], {
      env: {...process.env, COVE_DATA_DIR: directory}, stdio: ["ignore", "pipe", "pipe"],
    });
    service.stderr.resume();
    const lines = createInterface({input:service.stdout});
    const controller = new AbortController();
    let ready;
    try {
      ready = JSON.parse((await Promise.race([
        once(lines,"line",{signal:AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])}),
        once(service,"exit",{signal:controller.signal}).then(() => {throw new Error("Service exited before startup");}),
        once(service,"error",{signal:controller.signal}).then(() => {throw new Error("Service could not start");}),
      ]))[0]);
    } finally { controller.abort(); lines.close(); }
    const launch = await fetch(ready.url+"/launch?token="+encodeURIComponent(ready.launch_token),{redirect:"manual"});
    assert.equal(launch.status,303);
    const token = new URLSearchParams(launch.headers.get("location").split("#")[1]).get("cove-session");
    const headers = {"X-Cove-Session-Token":token};
    const session = await (await fetch(ready.url+"/api/session",{headers})).json();
    const call = (route,body,method=body===undefined?"GET":"POST") => fetch(ready.url+route,{method,headers:{...headers,"Content-Type":"application/json","X-Cove-CSRF-Token":session.csrf_token,Origin:ready.url},...(body===undefined?{}:{body:JSON.stringify(body)})});
    return call;
  }
  async function stop() {
    const forced = await stopTestProcess(service);
    service = undefined;
    assert.equal(forced,false,"Service required forced termination");
  }
  try {
    let call = await start();
    let response = await call("/api/conversations",{title:"Retained chat"});
    assert.equal(response.status,201);
    const conversation = await response.json();
    await stop();
    const target=path.join(directory,file);
    await mkdir(path.dirname(target),{recursive:true});
    const original=await readFile(target).catch(error=>{if(error.code==="ENOENT")return null;throw error;});
    await writeFile(target,"broken fixture");
    call = await start();
    response = await call("/api/browser-apps");
    assert.equal(response.status,503);
    assert.equal((await response.json()).error.code,"apps_unavailable");
    assert.equal((await call("/api/mini-apps/packages/install",{})).status,410);
    response = await call("/api/conversations/"+conversation.id);
    assert.equal(response.status,200);
    assert.ok((await response.text()).includes("Retained chat"));
    assert.equal((await call("/api/conversations",{title:"Chat during App failure"})).status,201);
    response = await call("/api/models", {kind:"openai_compatible",name:"Startup fixture (no inference)",endpoint:`http://127.0.0.1:${model.address().port}/v1`,auth_method:"none"});
    assert.equal(response.status,201);
    const profile=await response.json();
    const settings=await (await call("/api/settings")).json();
    assert.equal((await call("/api/settings",{...settings,active_model_set:[{provider_id:profile.id,model_id:"startup-fixture"}]},"PATCH")).status,200);
    response=await call(`/api/conversations/${conversation.id}/messages`,{client_request_id:randomUUID(),body:"Check Chat during an App storage failure"});
    assert.equal(response.status,201);
    const batch=await response.json();
    let state;
    for(let attempt=0;attempt<100;attempt++) {
      state=await (await call("/api/generation-batches/"+batch.id)).json();
      if(state.state!=="pending" && state.state!=="streaming")break;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.equal(state.state,"completed");
    assert.ok((await (await call("/api/conversations/"+conversation.id)).text()).includes("Chat remains available."));
    assert.equal(await readFile(target,"utf8"),"broken fixture");
    await stop();
    if(original)await writeFile(target,original);else await rm(target);
    call = await start();
    response = await call("/api/browser-apps");
    assert.equal(response.status,200);
    assert.equal((await response.json()).enabled,true);
    assert.ok((await (await call("/api/conversations")).text()).includes("Chat during App failure"));
    await stop();
    console.log("PASS: App startup fault isolation and repaired restart:",file);
  } finally {
    const forced=await stopTestProcess(service);
    await rm(directory,{recursive:true,force:true});
    if(forced)throw new Error("Startup acceptance cleanup required forced termination");
  }
}
} finally { await new Promise(resolve=>model.close(resolve)); }
