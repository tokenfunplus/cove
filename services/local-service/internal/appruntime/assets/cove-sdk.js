(() => {
  "use strict";
  const pending = new Map(), actions = new Map();
  const documentId = crypto.randomUUID();
  const interactive = new Set(["local.orient", "local.table", "local.denoise", "local.segments", "local.cutout", "local.layout", "local.unwarp", "local.depth", "local.embed", "local.rerank", "browser.requestSession", "browser.pick", "browser.extend", "browser.nextPage", "browser.openSource", "health.receive", "camera.capture", "web.readPage", "ui.confirm", "files.open", "files.save", "speech.speak", "speech.read", "speech.setAutoplay", "speech.transcribe", "speech.record", "images.recognize", "images.generate", "images.generatePixel", "images.extractText", "images.removeBackground"]);
  const hostTools = new Set([...interactive, "ui.openChromeSetup", "browser.locate", "browser.highlight", "browser.annotate", "browser.close", "ui.acceptBrowserTable", "ui.reviewContext", "ui.openPanelWithDraft", "ui.setInlineHeight", "ui.acceptBrowserSelection", "ui.toast", "speech.stop", "speech.stopRecording", "speech.endCall", "images.clearPixelModel"]);
  let hostContext = Object.freeze({surface: "page", width: 0, height: 0});
  const contextListeners = new Set();
  let contextReceived = false, themeReceived = false, attempts = 0;
  let resolveReady, rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  // A page using only the older API does not need to consume this promise.
  ready.catch(() => {});
  const finishReady = () => {
    if (contextReceived && themeReceived) { clearInterval(greeting); resolveReady(); }
  };
  // A phone view owns a private port that disappears on document navigation.
  const port = typeof MessagePort !== "undefined" && window.covePhonePort instanceof MessagePort ? window.covePhonePort : null;
  const supports = method => {
    if (typeof method !== "string" || !(hostContext.methods ?? []).includes(method)) return false;
    if (port && method === "camera.capture") {
      // Older pairing pages have no foreground camera review.
      return hostContext.surface === "page" && hostContext.phone === true &&
        hostContext.connected === true && hostContext.camera === true;
    }
    if (method === "camera.capture" || method.startsWith("local."))
      return !port && !hostContext.phone && hostContext.surface !== "inline";
    return true;
  };
  const send = data => {
    const message = { namespace: "cove-spike", ...data };
    if (port) port.postMessage(message);
    else parent.postMessage(message, "*");
  };
  const announce = () => send({type: "sdk-ready", documentId});
  addEventListener("pagehide", event => {
    // A cached phone document retains the same private port and host dialog.
    if (port && event.persisted) return;
    send({type: "sdk-pagehide", documentId});
    for (const [id, request] of pending) {
      if (!request.hostTool) continue;
      pending.delete(id);
      clearTimeout(request.timer);
      request.reject(new Error("App document closed; the host request was cancelled."));
    }
  });
  addEventListener("pageshow", event => { if (event.persisted) announce(); });
  function rpc(method, params = {}) {
    if ((method.startsWith("browser.") || method === "ui.acceptBrowserTable") && !hostContext.methods?.includes(method))
      return Promise.reject(new Error("Open a compatible Mini App in the Ask Cove side panel."));
    if ((method === "ai.generate" || method === "speech.read") && params?.role !== undefined && !hostContext.modelRoles?.includes(params.role))
      return Promise.reject(new Error("Unknown model role. Review the roles in App settings."));
    if (method === "ai.generateLocal" && !hostContext.methods?.includes(method))
      return Promise.reject(new Error("Open this App in a Cove host with local-only text generation."));
    if (method === "web.readPage" && !hostContext.methods?.includes(method))
      return Promise.reject(new Error("Open this App in a Cove host with webpage reading."));
    if (method.startsWith("local.") && !supports(method))
      return Promise.reject(new Error("Open this App on a Mac with support for this local tool."));
    if (method.startsWith("images.") && !hostContext.methods?.includes(method))
      return Promise.reject(new Error("Open this App in a Cove host with local image tools."));
    if ((method === "speech.read" || method === "speech.transcribe") && !hostContext.methods?.includes(method))
      return Promise.reject(new Error("Open this App in a Cove host with managed speech."));
    if ((method === "speech.setAutoplay" || (method === "speech.read" || method === "speech.speak") && params?.autoplay === true) && !hostContext.methods?.includes("speech.setAutoplay"))
      return Promise.reject(new Error("Open this App in a Cove host with automatic reading."));
    if ((method === "speech.record" || method === "speech.stopRecording" || method === "speech.endCall") && !hostContext.methods?.includes(method))
      return Promise.reject(new Error("Open this App in a Cove host with microphone recording."));
    const phoneCamera = port && method === "camera.capture";
    if (phoneCamera && (!params || typeof params !== "object" || Array.isArray(params) ||
        Object.keys(params).some(key => key !== "count" || params.count !== 1)))
      return Promise.reject(new Error("The phone camera supports one photo per request. Use {count: 1}."));
    if (pending.size >= 32) return Promise.reject(new Error("Too many pending App requests."));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const hostTool = hostTools.has(method) || method === "ai.generateLocal";
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("Request interrupted. Inspect saved data before retrying.")); }, method.startsWith("local.") || method.startsWith("images.") || method === "speech.transcribe" || method === "speech.record" || method === "health.receive" ? 630000 : method === "browser.nextPage" ? 210000 : (method === "ai.generate" || method === "ai.generateLocal") ? 180000 : interactive.has(method) ? 120000 : port && method.startsWith("sql.") ? 50000 : 10000);
      pending.set(id, { resolve, reject, timer, hostTool, phoneCamera });
      send({ type: "request", id, method, params, ...(hostTool ? {documentId} : {}) });
    });
  }
  const receive = async event => {
    const data = event.data;
    if ((!port && event.source !== parent) || !data || data.namespace !== "cove-spike") return;
    if (data.type === "host-context") {
      if (!data.value || typeof data.value !== "object") return;
      const needsDocument = data.documentId !== undefined ||
        (port && data.value.camera === true) ||
        Object.hasOwn(data.value, "browserTable") || Object.hasOwn(data.value, "browserSession") ||
        Object.hasOwn(data.value, "browserSelection") || Object.hasOwn(data.value, "suggestedText") ||
        Object.hasOwn(data.value, "handoff");
      if (needsDocument && data.documentId !== documentId) return;
      hostContext = Object.freeze({...hostContext, ...(data.value.speechPlayback && {speechError: undefined, speechVoice: undefined}), ...data.value});
      contextReceived = true; finishReady();
      document.documentElement.dataset.coveSurface = hostContext.surface;
      for (const listener of contextListeners) { try { listener(hostContext); } catch { /* One listener cannot block protocol responses. */ } }
      return;
    }
    if (data.type === "theme") {
      document.documentElement.dataset.coveTheme = data.value;
      for (const [name, value] of Object.entries(data.tokens ?? {})) if (name.startsWith("--cove-") && typeof value === "string") document.documentElement.style.setProperty(name, value);
      themeReceived = true; finishReady();
      send({ type: "registered", names: [...actions.keys()] }); return;
    }
    if (data.type === "invoke") {
      try { const handler=actions.get(data.name);if (!handler) throw new Error("This action is not registered. Wait for app startup or reopen it."); const value=await handler(data.input);send({type:"action-result",id:data.id,value}); }
      catch(error) { send({type:"action-result",id:data.id,error:error instanceof Error?error.message:"App action failed"}); } return;
    }
    if (data.type !== "response" || typeof data.id !== "string") return;
    if (data.documentId !== undefined && data.documentId !== documentId) return;
    const request = pending.get(data.id); if (!request) return;
    if (request.phoneCamera && data.documentId !== documentId) return;
    pending.delete(data.id); clearTimeout(request.timer);
    if (data.error) {const error=new Error(data.error);error.code=data.code;request.reject(error);} else request.resolve(data.value);
  };
  if (port) port.onmessage = receive;
  else addEventListener("message", receive);
  const cove = {
    version: "__COVE_HOST_VERSION__",
    sdkVersion: "1.23.0",
    ready,
    supports,
    ui: Object.freeze({
      getContext: () => hostContext,
      onContextChange: listener => {
        if (typeof listener !== "function") throw new Error("Provide a host context listener");
        contextListeners.add(listener); listener(hostContext);
        return () => contextListeners.delete(listener);
      },
      acceptBrowserTable: id => rpc("ui.acceptBrowserTable", {id}),
      acceptBrowserSelection: id => hostContext.methods?.includes("ui.acceptBrowserSelection")
        ? rpc("ui.acceptBrowserSelection", {id})
        : Promise.reject(new Error("No browser selection is awaiting acceptance.")),
      openChromeSetup: () => hostContext.methods?.includes("ui.openChromeSetup")
        ? rpc("ui.openChromeSetup")
        : Promise.reject(new Error("Open Chrome extension settings in Cove.")),
      requestExpand: () => rpc("ui.requestExpand"),
      openPanel: () => rpc("ui.openPanel"),
      reviewContext: () => rpc("ui.reviewContext"),
      openPanelWithDraft: text => rpc("ui.openPanelWithDraft", {text}),
      setInlineHeight: height => rpc("ui.setInlineHeight", {height}),
      confirm: options => rpc("ui.confirm", options),
      toast: message => rpc("ui.toast", {message}),
    }),
    health: Object.freeze({receive: () => hostContext.methods?.includes("health.receive")
      ? rpc("health.receive") : Promise.reject(new Error("Open this App on a Mac with phone transfers."))}),
    browser: Object.freeze({
      async requestSession(options) {
        const session = await rpc("browser.requestSession", options);
        if (!session) return null;
        const {id, domain} = session;
        return Object.freeze({
          id, domain,
          pick: () => cove.browser.pick(id),
          extend: () => cove.browser.extend(id),
          highlight: anchor => cove.browser.highlight(id, anchor),
          nextPage: () => cove.browser.nextPage(id),
          annotate: marks => cove.browser.annotate(id, marks),
          locate: anchor => cove.browser.locate(id, anchor),
          close: () => cove.browser.close(id),
        });
      },
      pick: id => rpc("browser.pick", {id}),
      extend: id => rpc("browser.extend", {id}),
      highlight: (id, anchor) => rpc("browser.highlight", {id, anchor}),
      nextPage: id => rpc("browser.nextPage", {id}),
      annotate: (id, marks) => rpc("browser.annotate", {id, marks}),
      openSource: source => rpc("browser.openSource", {source}),
      locate: (id, anchor) => rpc("browser.locate", {id, anchor}),
      close: id => rpc("browser.close", {id}),
    }),
    web: Object.freeze({readPage: options => rpc("web.readPage", options)}),
    files: Object.freeze({open: () => rpc("files.open"), save: options => rpc("files.save", options)}),
    camera: Object.freeze({capture: options => supports("camera.capture")
      ? rpc("camera.capture", options) : Promise.reject(new Error("Open this App in a Cove host with camera capture."))}),
    local: Object.freeze({
      orient: options => rpc("local.orient", options),
      table: options => rpc("local.table", options),
      denoise: options => rpc("local.denoise", options),
      segments: options => rpc("local.segments", options),
      cutout: options => rpc("local.cutout", options),
      layout: options => rpc("local.layout", options),
      unwarp: options => rpc("local.unwarp", options),
      depth: options => rpc("local.depth", options),
      embed: options => rpc("local.embed", options),
      rerank: options => rpc("local.rerank", options),
    }),
    images: Object.freeze({
      recognize: options => rpc("images.recognize", options),
      generate: options => rpc("images.generate", options),
      generatePixel: options => rpc("images.generatePixel", options),
      clearPixelModel: () => rpc("images.clearPixelModel"),
      extractText: options => rpc("images.extractText", port ? options : undefined),
      removeBackground: () => rpc("images.removeBackground")
    }),
    speech: Object.freeze({
      speak: options => rpc("speech.speak", options),
      read: options => rpc("speech.read", options),
      stop: () => rpc("speech.stop"),
      setAutoplay: options => rpc("speech.setAutoplay", options),
      record: options => rpc("speech.record", options),
      stopRecording: () => rpc("speech.stopRecording"),
      endCall: () => rpc("speech.endCall"),
      transcribe: () => rpc("speech.transcribe")
    }),
    sql: Object.freeze({
      dataVersion: () => rpc("sql.dataVersion"),
      query: (sql, params = []) => rpc("sql.query", { statement: { sql, params } }).then(result => result.rows ?? []),
      execute: (sql, params = []) => rpc("sql.execute", { statement: { sql, params } }),
      transaction: statements => rpc("sql.transaction", { statements }),
      migrate: steps => rpc("sql.migrate", { steps }),
    }),
    ai: Object.freeze({ generate: (prompt, options) => rpc("ai.generate", { prompt, ...(options?.role !== undefined && {role: options.role}) }), generateLocal: prompt => rpc("ai.generateLocal", {prompt}), cancel: () => rpc("ai.cancel") }),
    chat: Object.freeze({ addToDraft: text => rpc("chat.addToDraft", { text }) }),
    actions: Object.freeze({
      thumbnailLimits: Object.freeze({ maxBytes: 49152, maxSide: 768, totalURLBytes: 163840, maxPreviews: 2, maxPreviewBytes: 163840, maxPreviewSide: 2560, totalPreviewURLBytes: 917504, totalPixels: 25165824 }),
      register(name,handler) {if (typeof name!=="string"||typeof handler!=="function"||actions.has(name)) throw new Error("Register each action once with a function");actions.set(name,handler);send({type:"registered",names:[...actions.keys()]});}}),
  };
  Object.defineProperty(window, "cove", { value: Object.freeze(cove), writable: false });
  const report = kind => send({ type: "sdk-error", kind });
  // Resource errors do not bubble. Capture them without forwarding URLs or text.
  addEventListener("error", event => report(event.target && event.target !== window ? "resource_error" : "script_error"), true);
  addEventListener("unhandledrejection", () => report("promise_rejection"));
  const greet = () => {
    if (contextReceived && themeReceived) return;
    if (++attempts > 40) {
      clearInterval(greeting);
      rejectReady(new Error("Cove did not initialize this App. Reopen it in a compatible Cove build."));
      return;
    }
    announce();
  };
  const greeting = setInterval(greet, 250);
  greet();
})();
