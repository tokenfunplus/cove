import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {exportAuthorKit,digest} from "./export-app-author-kit.mjs";

test("stable author kit is reproducible from a release tag and ignores workspace changes",async t=>{
 const dir=await mkdtemp(join(tmpdir(),"cove-kit-"));t.after(()=>rm(dir,{recursive:true,force:true}));
 const kit=await exportAuthorKit({output:dir,ref:"v0.1.0-beta.15"});
 assert.equal(kit.host_version,"0.1.0-beta.15");assert.equal(kit.channel,"stable");assert.equal(kit.source_dirty,false);
 for(const [file,hash] of Object.entries(kit.files))assert.equal(digest(await readFile(join(dir,file))),hash);
 assert(!(await readFile(join(dir,"browser-authoring.md"),"utf8")).includes("## Host and author kit compatibility"));
 assert.equal((await exportAuthorKit({output:dir,ref:"v0.1.0-beta.15"})).snapshot,kit.snapshot);
 await assert.rejects(exportAuthorKit({output:dir,ref:"HEAD"}),/exact release tag/);
});
