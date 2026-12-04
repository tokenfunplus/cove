import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";

test("public version schema rejects leading zeros and oversized components", async () => {
 const schema=JSON.parse(await readFile(new URL("../docs/browser-app-manifest.schema.json",import.meta.url),"utf8"));
 const pattern=new RegExp(schema.properties.version.pattern);
 for(const value of ["0.0.0","1.2.3","999999.0.1"])assert(pattern.test(value));
 for(const value of ["01.0.0","1000000.0.0","1x0x0","1.0"])assert(!pattern.test(value));
});

async function openStarter(sql) {
 const html=await readFile(new URL("../docs/browser-app-starter/index.html",import.meta.url),"utf8");
 const script=html.match(/<\/main><script>([\s\S]*?)<\/script>/)[1];
 const guide=await readFile(new URL("../docs/browser-app-authoring.md",import.meta.url),"utf8");
 assert(guide.includes(script));
 const elements=new Map();
 const element=()=>({value:"",disabled:false,textContent:"",append(){},replaceChildren(){}});
 const document={getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id)},createElement:element};
 const actions=new Map();
 const cove={supports:()=>false,sql,actions:{register:(name,handler)=>actions.set(name,handler)},chat:{addToDraft:async()=>{}}};
 vm.runInNewContext(script,{document,cove,crypto,TextEncoder,Error});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(document.getElementById("status").textContent,"Ready.");
 return { actions, document };
}

test("starter validates whitespace, bounds Chat results and preserves edits during save", async () => {
 let finishWrite,writeCount=0,noteText="\x01".repeat(2000);
 const {actions, document}=await openStarter({migrate:async()=>1,query:async()=>Array.from({length:16},(_,i)=>({id:i,text:noteText})),execute:async()=>{writeCount++;await new Promise(resolve=>{finishWrite=resolve})}});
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

test("an unacknowledged save can be retried, and a fresh save may repeat the text", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const firstMigration = "CREATE TABLE notes(id INTEGER PRIMARY KEY,text TEXT NOT NULL)";
  db.exec(firstMigration);
  db.prepare("INSERT INTO notes(text) VALUES (?)").run("Existing note");
  let loseReply = true;
  const { actions, document } = await openStarter({
    migrate(steps) {
      assert.equal(steps[0][0].sql, firstMigration);
      for (const step of steps.slice(1)) for (const { sql } of step) db.exec(sql);
    },
    query(sql) { return db.prepare(sql).all(); },
    execute(sql, params) {
      db.prepare(sql).run(...params);
      if (loseReply) {
        loseReply = false;
        throw new Error("Write acknowledgement lost");
      }
    },
  });
  const texts = () => db.prepare("SELECT text FROM notes ORDER BY id").all().map(row => row.text);
  const input = document.getElementById("text");
  const save = document.getElementById("save");
  input.value = "A note";
  await save.onclick();
  assert.equal(input.value, "A note");
  assert.deepEqual(texts(), ["Existing note", "A note"]);
  await actions.get("notes.add")({ text: "A note" });
  await save.onclick();
  assert.equal(input.value, "");
  assert.deepEqual(texts(), ["Existing note", "A note", "A note"]);
  input.value = "A note";
  await save.onclick();
  assert.deepEqual(texts(), ["Existing note", "A note", "A note", "A note"]);
});

test("refreshing after a committed save never repeats the write or clears new input", async () => {
  let writes = 0;
  let refreshFails = false;
  const { document } = await openStarter({
    migrate() {},
    execute() { writes++; },
    query() {
      if (refreshFails) throw new Error("List unavailable");
      return [];
    },
  });
  const input = document.getElementById("text");
  const refresh = document.getElementById("refresh");
  const status = document.getElementById("status");
  refreshFails = true;
  input.value = "Saved note";
  await document.getElementById("save").onclick();
  assert.equal(input.value, "");
  assert.match(status.textContent, /Note saved/);
  assert.equal(refresh.hidden, false);
  input.value = "New draft";
  await refresh.onclick();
  refreshFails = false;
  await refresh.onclick();
  assert.equal(refresh.hidden, true);
  assert.equal(writes, 1);
  assert.equal(input.value, "New draft");
});
