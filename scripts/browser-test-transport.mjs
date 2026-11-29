// Browser acceptance transports accept only the private Chrome process's
// numeric loopback endpoint. Data arguments never become JavaScript source.
export function debugPort(raw) {
  const text = String(raw).split("\n")[0];
  if (!/^[1-9][0-9]{0,4}$/.test(text)) throw new Error("Invalid Chrome debugging port");
  const port = Number(text);
  if (port > 65535) throw new Error("Invalid Chrome debugging port");
  return port;
}
export function debuggerSocket(raw, port) {
  const url = new URL(raw);
  if (url.protocol !== "ws:" || url.hostname !== "127.0.0.1" || url.port !== String(port) || url.username || url.password || url.search || url.hash || !/^\/devtools\/(page|browser)\/[a-zA-Z0-9-]+$/.test(url.pathname)) throw new Error("Unexpected Chrome debugger endpoint");
  return `ws://127.0.0.1:${port}${url.pathname}`;
}
export function boundedCDP(socket, timeout = 12000) {
  let sequence = 0;
  const pending = new Map();
  function closed() {
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error("Chrome debugger connection closed")); }
    pending.clear();
  }
  socket.addEventListener("close", closed);
  socket.addEventListener("error", closed);
  socket.addEventListener("message", ({data}) => {
    const message = JSON.parse(data), item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id); clearTimeout(item.timer);
    message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result);
  });
  return (method, params = {}) => new Promise((resolve, reject) => {
    if (socket.readyState !== 1) { reject(new Error("Chrome debugger connection is not open")); return; }
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("Chrome command timed out: " + method)); }, timeout);
    pending.set(id, { resolve, reject, timer });
    try { socket.send(JSON.stringify({id,method,params})); }
    catch (error) { clearTimeout(timer);pending.delete(id);reject(error); }
  });
}
export async function callBrowserFunction(cdp, fn, args = []) {
  const scope = await cdp("Runtime.evaluate", {expression:"window"});
  if (!scope.result?.objectId) throw new Error("Browser context unavailable");
  try {
    const value = await cdp("Runtime.callFunctionOn", {
      objectId: scope.result.objectId, functionDeclaration: fn.toString(),
      arguments: args.map(value=>({value})), returnByValue:true, awaitPromise:true, userGesture:true,
    });
    if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text);
    return value.result.value;
  } finally { await cdp("Runtime.releaseObject",{objectId:scope.result.objectId}); }
}
export async function waitForBrowserState(run, label, timeout = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let last = new Error("State is not ready");
  try {
    while (!controller.signal.aborted) {
      let onAbort;
      try {
        const aborted = new Promise((_, reject) => {
          onAbort = () => reject(new Error("Overall browser deadline expired"));
          controller.signal.addEventListener("abort", onAbort, {once:true});
        });
        if (await Promise.race([run(controller.signal), aborted])) return;
      } catch (error) { if (!controller.signal.aborted) last = error; }
      finally { controller.signal.removeEventListener("abort", onAbort); }
      if (!controller.signal.aborted) await new Promise(resolve => setTimeout(resolve, Math.min(100,timeout/4)));
    }
    throw new Error(label + ": " + last.message);
  } finally { clearTimeout(timer); controller.abort(); }
}
