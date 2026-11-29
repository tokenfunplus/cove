import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { markVisibleAction } from "../apps/web/e2e/visible-action.mjs";

test("browser action labels and selectors remain CDP data across code and HTML delimiters", async () => {
  const label = "</script><script>injected=true</script>\"'\\\n\u2028\u2029end";
  const selector = 'button[data-label="quoted"]';
  const attributes = new Map();
  const environment = { injected: false, document: { querySelectorAll(value) {
    assert.equal(value, selector);
    return [{ textContent: label, getBoundingClientRect: () => ({ width: 20 }), setAttribute: (key, value) => attributes.set(key, value) }];
  } } };
  const calls = [];
  const cdp = async (method, params) => {
    calls.push(method);
    if (method === "Runtime.evaluate") return { result: { objectId: "fixture-window" } };
    if (method === "Runtime.releaseObject") return {};
    assert.equal(method, "Runtime.callFunctionOn");
    assert.equal(params.objectId, "fixture-window");
    assert(!params.functionDeclaration.includes(label));
    assert.deepEqual(params.arguments.map(argument => argument.value), [selector, label, "data-test-action"]);
    const fn = vm.runInNewContext(`(${params.functionDeclaration})`, environment);
    return { result: { value: fn(...params.arguments.map(argument => argument.value)) } };
  };
  assert.equal(await markVisibleAction(cdp, selector, label, "data-test-action"), true);
  assert.equal(environment.injected, false);
  assert.equal(attributes.get("data-test-action"), "true");
  assert.equal(calls.at(-1), "Runtime.releaseObject");
});

test("browser action lookup preserves a missing action and releases failed contexts", async () => {
  let released = 0;
  let fail = false;
  const cdp = async method => {
    if (method === "Runtime.evaluate") return { result: { objectId: "fixture-window" } };
    if (method === "Runtime.releaseObject") { released++; return {}; }
    return fail ? { exceptionDetails: {} } : { result: { value: false } };
  };
  assert.equal(await markVisibleAction(cdp, "button", "Missing", "data-test-action"), false);
  fail = true;
  await assert.rejects(markVisibleAction(cdp, "button", "Missing", "data-test-action"), /lookup failed/);
  assert.equal(released, 2);
});

import { debugPort, debuggerSocket, boundedCDP, callBrowserFunction, waitForBrowserState } from "./browser-test-transport.mjs";

test("test browser endpoints reject nonnumeric ports and foreign debugger hosts", () => {
 assert.equal(debugPort("12345\n/devtools/browser/id"),12345);
 for (const value of ["0","65536","12/x","1@evil","127.0.0.1:80",""]) assert.throws(()=>debugPort(value));
 assert.equal(debuggerSocket("ws://127.0.0.1:12345/devtools/page/ABC-123",12345),"ws://127.0.0.1:12345/devtools/page/ABC-123");
 for (const url of ["ws://example.org:12345/devtools/page/id","ws://127.0.0.1:80/devtools/page/id","ws://user@127.0.0.1:12345/devtools/page/id"]) assert.throws(()=>debuggerSocket(url,12345));
});
test("closed debugger rejects all pending commands rather than hanging the runner", async () => {
 class Socket extends EventTarget { readyState=1; send() {} }
 const socket = new Socket();
 const command = boundedCDP(socket,1000)("Runtime.evaluate");
 socket.readyState=3;socket.dispatchEvent(new Event("close"));
 await assert.rejects(command,/connection closed/);
});
test("overall readiness deadline bounds an unresponsive evaluation and preserves diagnostics", async () => {
 let calls=0;
 await assert.rejects(waitForBrowserState(async()=>{calls++;if(calls===1)throw new Error("iframe disconnected");return new Promise(()=>{});},"App not ready",30),/App not ready: iframe disconnected/);
});
test("browser function arguments stay data even with script delimiters", async () => {
 const payload='</script>";throw new Error("injected"); //\u2028';
 const fake=async(method,params)=>{
  if(method==="Runtime.evaluate")return {result:{objectId:"window"}};
  if(method==="Runtime.releaseObject")return {};
  assert(!params.functionDeclaration.includes(payload));
  const fn=vm.runInNewContext(`(${params.functionDeclaration})`);
  return {result:{value:fn(...params.arguments.map(item=>item.value))}};
 };
 assert.equal(await callBrowserFunction(fake,value=>value,[payload]),payload);
});
