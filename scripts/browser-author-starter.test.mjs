import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("public version schema rejects leading zeros and oversized components", async () => {
 const schema=JSON.parse(await readFile(new URL("../docs/browser-app-manifest.schema.json",import.meta.url),"utf8"));
 const pattern=new RegExp(schema.properties.version.pattern);
 for(const value of ["0.0.0","1.2.3","999999.0.1"])assert(pattern.test(value));
 for(const value of ["01.0.0","1000000.0.0","1x0x0","1.0"])assert(!pattern.test(value));
});

test("starter validates whitespace, bounds Chat results and preserves edits during save", async () => {
 const html=await readFile(new URL("../docs/browser-app-starter/index.html",import.meta.url),"utf8");
 const script=html.match(/<\/main><script>([\s\S]*?)<\/script>/)[1];
 const guide=await readFile(new URL("../docs/browser-app-authoring.md",import.meta.url),"utf8");
 assert(guide.includes(script));
 const elements=new Map();
 const element=()=>({value:"",disabled:false,textContent:"",append(){},replaceChildren(){}});
 const document={getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id)},createElement:element};
 const actions=new Map();let finishWrite,writeCount=0,noteText="\x01".repeat(2000);
 const cove={supports:()=>false,sql:{migrate:async()=>1,query:async()=>Array.from({length:16},(_,i)=>({id:i,text:noteText})),execute:async()=>{writeCount++;await new Promise(resolve=>{finishWrite=resolve})}},actions:{register:(name,handler)=>actions.set(name,handler)},chat:{addToDraft:async()=>{}}};
 vm.runInNewContext(script,{document,cove,TextEncoder,Error});
 for(let i=0;i<10&&!actions.size;i++)await new Promise(resolve=>setTimeout(resolve,0));
 await assert.rejects(actions.get("notes.add")({text:"   "}),/Enter a note/);
 assert.equal(writeCount,0);
 const selected=await actions.get("notes.list")();
 assert(Buffer.byteLength(JSON.stringify(selected))<=60*1024);
 assert(selected.items.length>0&&selected.items.length<16);
 noteText="a".repeat(2000);
 const candidates=await actions.get("notes.list")();
 assert.equal(candidates.items.length,16,"All individually selectable notes remain available");
 assert(Buffer.byteLength(JSON.stringify(candidates))>16*1024);
 assert(Buffer.byteLength(JSON.stringify({items:[candidates.items[15]]}))<16*1024);
 document.getElementById("text").value="Note A";
 const saving=document.getElementById("save").onclick();
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(document.getElementById("save").disabled,true);
 await document.getElementById("save").onclick();
 assert.equal(writeCount,1,"A second click while saving must not insert a duplicate");
 document.getElementById("text").value="Note B";
 finishWrite();await saving;
 assert.equal(document.getElementById("save").disabled,false);
 assert.equal(document.getElementById("text").value,"Note B");
});
