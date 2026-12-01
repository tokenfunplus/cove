(() => {
  "use strict";
  const pending = new Map(), actions = new Map();
  let hostContext = Object.freeze({surface: "page", width: 0, height: 0});
  const contextListeners = new Set();
  const send = data => parent.postMessage({ namespace: "cove-spike", ...data }, "*");
  function rpc(method, params = {}) {
    if (pending.size >= 32) return Promise.reject(new Error("Too many pending App requests."));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("Request interrupted. Inspect saved data before retrying.")); }, method === "ai.generate" ? 180000 : 10000);
      pending.set(id, { resolve, reject, timer }); send({ type: "request", id, method, params });
    });
  }
  addEventListener("message", async event => {
    const data = event.data;
    if (event.source !== parent || !data || data.namespace !== "cove-spike") return;
    if (data.type === "host-context") {
      hostContext = Object.freeze({...hostContext, ...data.value});
      document.documentElement.dataset.coveSurface = hostContext.surface;
      for (const listener of contextListeners) { try { listener(hostContext); } catch { /* One listener cannot block protocol responses. */ } }
      return;
    }
    if (data.type === "theme") {
      document.documentElement.dataset.coveTheme = data.value;
      for (const [name, value] of Object.entries(data.tokens ?? {})) if (name.startsWith("--cove-") && typeof value === "string") document.documentElement.style.setProperty(name, value);
      send({ type: "registered", names: [...actions.keys()] }); return;
    }
    if (data.type === "invoke") {
      try { const handler=actions.get(data.name);if (!handler) throw new Error("This action is not registered. Wait for app startup or reopen it."); const value=await handler(data.input);send({type:"action-result",id:data.id,value}); }
      catch(error) { send({type:"action-result",id:data.id,error:error instanceof Error?error.message:"App action failed"}); } return;
    }
    if (data.type !== "response" || typeof data.id !== "string") return;
    const request = pending.get(data.id); if (!request) return;
    pending.delete(data.id); clearTimeout(request.timer);
    if (data.error) {const error=new Error(data.error);error.code=data.code;request.reject(error);} else request.resolve(data.value);
  });
  const cove = {
    version: "1",
    ui: Object.freeze({
      getContext: () => hostContext,
      onContextChange: listener => {
        if (typeof listener !== "function") throw new Error("Provide a host context listener");
        contextListeners.add(listener); listener(hostContext);
        return () => contextListeners.delete(listener);
      },
      requestExpand: () => rpc("ui.requestExpand"),
      openPanel: () => rpc("ui.openPanel"),
    }),
    sql: Object.freeze({
      query: (sql, params = []) => rpc("sql.query", { statement: { sql, params } }).then(result => result.rows ?? []),
      execute: (sql, params = []) => rpc("sql.execute", { statement: { sql, params } }),
      transaction: statements => rpc("sql.transaction", { statements }),
      migrate: steps => rpc("sql.migrate", { steps }),
    }),
    ai: Object.freeze({ generate: prompt => rpc("ai.generate", { prompt }), cancel: () => rpc("ai.cancel") }),
    chat: Object.freeze({ addToDraft: text => rpc("chat.addToDraft", { text }) }),
    actions: Object.freeze({register(name,handler) {if (typeof name!=="string"||typeof handler!=="function"||actions.has(name)) throw new Error("Register each action once with a function");actions.set(name,handler);send({type:"registered",names:[...actions.keys()]});}}),
  };
  Object.defineProperty(window, "cove", { value: Object.freeze(cove), writable: false });
})();
