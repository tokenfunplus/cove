import { expect, test } from "vitest";
import { parseHostTool } from "./browser-app-host-tools";
import { hostGrant } from "./browser-app-contract";
import { localModelCatalog } from "./local-model-catalog";
import { localTools, methods, tableCSV, toolForModel } from "./local-tools";

test("each local tool has its own grant and one integrated model", () => {
  expect(methods).toHaveLength(10);
  for (const method of methods) {
    const model = localModelCatalog.find(m => m.id === localTools[method].id);
    expect(model?.availability).toBe("ready");
    expect(hostGrant(method)).toBe(method);
    expect(toolForModel(localTools[method].id)).toBe(method);
    const options = method === "local.rerank" ? {query:"q",passages:["a"]} : {};
    expect(parseHostTool(method,options)).toEqual({method,...options});
  }
});

test("the host accepts bounded literals and rejects foreign inputs, paths and invalid options", () => {
  const image = "data:image/png;base64,AAAA";
  expect(parseHostTool("local.table",{image,readText:true})).toEqual({method:"local.table",image,readText:true});
  expect(parseHostTool("local.segments",{audio:"data:audio/wav;base64,AAAA",transcribe:true})).toMatchObject({transcribe:true});
  for (const bad of ["file:///private/photo.png","https://example.org/1.jpg","data:image/svg+xml;base64,AAAA","data:image/png;base64,!"]) {
    expect(() => parseHostTool("local.orient",{image:bad})).toThrow();
  }
  expect(() => parseHostTool("local.embed",{image,query:"test"})).toThrow();
  expect(() => parseHostTool("local.depth",{readText:true})).toThrow();
  expect(() => parseHostTool("local.segments",{transcriber:"whisper-tiny"})).toThrow();
  expect(() => parseHostTool("local.rerank",{query:"q",passages:Array(21).fill("item")})).toThrow();
  expect(() => parseHostTool("local.rerank",{query:"q",passages:["x".repeat(1025)]})).toThrow();
  for (const points of [[{x:-1,y:0}],[{x:0,y:1,exclude:true}],Array(17).fill({x:1,y:0})]) {
    expect(() => parseHostTool("local.cutout",{image,points})).toThrow();
  }
});

test("CSV leaves spanned cells empty, escapes quotes and protects formula prefixes", () => {
  const cell = {row:0, column:0, rowSpan:1, columnSpan:2, box:[0,0,1,1] as [number,number,number,number], text:'001"3'};
  expect(tableCSV([cell,{...cell,row:1,text:"  =SUM(1,2)"}])).toBe('"001""3",""\r\n"\'  =SUM(1,2)",""');
});
