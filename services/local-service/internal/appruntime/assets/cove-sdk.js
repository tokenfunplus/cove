/*! Generated from tokenfunplus/cove-sdk @tokenfunplus/cove-sdk@0.1.0. Do not edit.
MIT License

Copyright (c) 2026 TokenFunPlus
Copyright (c) 2026 Cove contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
"use strict";
(() => {
  // src/methods.ts
  var api = { sdkVersion: "1.23.0" };
  var plain = { document: false, timeout: 1e4 };
  var bound = { document: true, timeout: 1e4 };
  var review = { document: true, timeout: 12e4 };
  var media = { document: true, timeout: 63e4 };
  var requests = {
    "ui.requestExpand": plain,
    "ui.openPanel": plain,
    "ui.reviewContext": bound,
    "ui.openPanelWithDraft": bound,
    "ui.setInlineHeight": bound,
    "ui.acceptBrowserSelection": bound,
    "ui.acceptBrowserTable": bound,
    "ui.openChromeSetup": bound,
    "ui.confirm": review,
    "ui.toast": bound,
    "chat.addToDraft": plain,
    "health.receive": media,
    "files.open": review,
    "files.save": review,
    "web.readPage": review,
    "camera.capture": review,
    "browser.openSource": review,
    "browser.requestSession": review,
    "browser.pick": review,
    "browser.nextPage": { document: true, timeout: 21e4 },
    "browser.extend": review,
    "browser.highlight": bound,
    "browser.annotate": bound,
    "browser.locate": bound,
    "browser.close": bound,
    "speech.speak": review,
    "speech.read": review,
    "speech.stop": bound,
    "speech.transcribe": media,
    "speech.record": media,
    "speech.stopRecording": bound,
    "speech.endCall": bound,
    "speech.setAutoplay": review,
    "images.recognize": media,
    "images.generate": media,
    "images.generatePixel": media,
    "images.clearPixelModel": media,
    "images.extractText": media,
    "images.removeBackground": media,
    "local.orient": media,
    "local.unwarp": media,
    "local.layout": media,
    "local.table": media,
    "local.cutout": media,
    "local.depth": media,
    "local.embed": media,
    "local.denoise": media,
    "local.segments": media,
    "local.rerank": media,
    "sql.query": plain,
    "sql.execute": plain,
    "sql.transaction": plain,
    "sql.migrate": plain,
    "sql.dataVersion": plain,
    "ai.generate": { document: false, timeout: 18e4 },
    "ai.generateLocal": { document: true, timeout: 18e4 },
    "ai.cancel": plain
  };

  // src/modules/browser.ts
  function createBrowser(rpc) {
    const browser = {
      async requestSession(options) {
        const session = await rpc("browser.requestSession", options);
        if (!session) return null;
        const { id, domain } = session;
        return Object.freeze({
          id,
          domain,
          pick: () => browser.pick(id),
          extend: () => browser.extend(id),
          highlight: (anchor) => browser.highlight(id, anchor),
          nextPage: () => browser.nextPage(id),
          annotate: (marks) => browser.annotate(id, marks),
          locate: (anchor) => browser.locate(id, anchor),
          close: () => browser.close(id)
        });
      },
      pick: (id) => rpc("browser.pick", { id }),
      extend: (id) => rpc("browser.extend", { id }),
      highlight: (id, anchor) => rpc("browser.highlight", { id, anchor }),
      nextPage: (id) => rpc("browser.nextPage", { id }),
      annotate: (id, marks) => rpc("browser.annotate", { id, marks }),
      openSource: (source) => rpc("browser.openSource", { source }),
      locate: (id, anchor) => rpc("browser.locate", { id, anchor }),
      close: (id) => rpc("browser.close", { id })
    };
    return Object.freeze(browser);
  }

  // src/modules/media.ts
  function createMedia(rpc, phone) {
    return {
      camera: Object.freeze({
        capture: (options) => rpc("camera.capture", options)
      }),
      local: Object.freeze({
        orient: (options) => rpc("local.orient", options),
        table: (options) => rpc("local.table", options),
        denoise: (options) => rpc("local.denoise", options),
        segments: (options) => rpc("local.segments", options),
        cutout: (options) => rpc("local.cutout", options),
        layout: (options) => rpc("local.layout", options),
        unwarp: (options) => rpc("local.unwarp", options),
        depth: (options) => rpc("local.depth", options),
        embed: (options) => rpc("local.embed", options),
        rerank: (options) => rpc("local.rerank", options)
      }),
      images: Object.freeze({
        recognize: (options) => rpc("images.recognize", options),
        generate: (options) => rpc("images.generate", options),
        generatePixel: (options) => rpc("images.generatePixel", options),
        clearPixelModel: () => rpc("images.clearPixelModel"),
        // A desktop request must always use the reviewed host picker.
        extractText: (options) => rpc("images.extractText", phone ? options : void 0),
        removeBackground: () => rpc("images.removeBackground")
      }),
      speech: Object.freeze({
        speak: (options) => rpc("speech.speak", options),
        read: (options) => rpc("speech.read", options),
        stop: () => rpc("speech.stop"),
        setAutoplay: (options) => rpc("speech.setAutoplay", options),
        record: (options) => rpc("speech.record", options),
        stopRecording: () => rpc("speech.stopRecording"),
        endCall: () => rpc("speech.endCall"),
        transcribe: () => rpc("speech.transcribe")
      })
    };
  }

  // src/modules/index.ts
  function createModules(rpc, context2, phone) {
    return {
      ...createMedia(rpc, phone),
      browser: createBrowser(rpc),
      ui: Object.freeze({
        getContext: context2.getContext,
        onContextChange: context2.onContextChange,
        acceptBrowserTable: (id) => rpc("ui.acceptBrowserTable", { id }),
        acceptBrowserSelection: (id) => rpc("ui.acceptBrowserSelection", { id }),
        openChromeSetup: () => rpc("ui.openChromeSetup"),
        requestExpand: () => rpc("ui.requestExpand"),
        openPanel: () => rpc("ui.openPanel"),
        reviewContext: () => rpc("ui.reviewContext"),
        openPanelWithDraft: (text) => rpc("ui.openPanelWithDraft", { text }),
        setInlineHeight: (height) => rpc("ui.setInlineHeight", { height }),
        confirm: (options) => rpc("ui.confirm", options),
        toast: (message) => rpc("ui.toast", { message })
      }),
      health: Object.freeze({ receive: () => rpc("health.receive") }),
      web: Object.freeze({ readPage: (options) => rpc("web.readPage", options) }),
      files: Object.freeze({
        open: () => rpc("files.open"),
        save: (options) => rpc("files.save", options)
      }),
      sql: Object.freeze({
        dataVersion: () => rpc("sql.dataVersion"),
        query: (sql, params = []) => rpc("sql.query", { statement: { sql, params } }).then((result) => result.rows ?? []),
        execute: (sql, params = []) => rpc("sql.execute", { statement: { sql, params } }),
        transaction: (statements) => rpc("sql.transaction", { statements }),
        migrate: (steps) => rpc("sql.migrate", { steps })
      }),
      ai: Object.freeze({
        generate: (prompt, options) => rpc("ai.generate", { prompt, ...options?.role !== void 0 && { role: options.role } }),
        generateLocal: (prompt) => rpc("ai.generateLocal", { prompt }),
        cancel: () => rpc("ai.cancel")
      }),
      chat: Object.freeze({ addToDraft: (text) => rpc("chat.addToDraft", { text }) })
    };
  }

  // src/phone.ts
  function phoneBindings(sdk2) {
    return Object.freeze({
      ...sdk2,
      ui: Object.freeze({
        ...sdk2.ui,
        async toast(message) {
          const result = await sdk2.ui.toast(message);
          return typeof result === "boolean" ? { ok: result } : result;
        }
      }),
      speech: Object.freeze({
        ...sdk2.speech,
        async stop() {
          const result = await sdk2.speech.stop();
          return typeof result === "boolean" ? { stopped: result } : result;
        }
      })
    });
  }

  // src/state.ts
  function createContext(phone) {
    let current = Object.freeze({ surface: "page", width: 0, height: 0 });
    const listeners = /* @__PURE__ */ new Set();
    function update(value) {
      current = Object.freeze({
        ...current,
        ...value.speechPlayback && { speechError: void 0, speechVoice: void 0 },
        ...value
      });
      for (const listener of listeners) {
        try {
          listener(current);
        } catch {
        }
      }
    }
    function onContextChange(listener) {
      if (typeof listener !== "function") throw new Error("Provide a host context listener");
      const alreadyRegistered = listeners.has(listener);
      listeners.add(listener);
      try {
        listener(current);
      } catch (error) {
        if (!alreadyRegistered) listeners.delete(listener);
        throw error;
      }
      return () => listeners.delete(listener);
    }
    function supports(method) {
      if (typeof method !== "string" || !current.methods?.includes(method)) return false;
      if (method === "camera.capture" || method.startsWith("local.")) {
        return !phone && !current.phone && current.surface !== "inline";
      }
      return true;
    }
    return { update, supports, onContextChange, getContext: () => current };
  }
  function createActions(onChange) {
    const handlers = /* @__PURE__ */ new Map();
    const announce2 = () => onChange([...handlers.keys()]);
    const actions2 = {
      thumbnailLimits: Object.freeze({
        maxBytes: 49152,
        maxSide: 768,
        totalURLBytes: 163840,
        maxPreviews: 2,
        maxPreviewBytes: 163840,
        maxPreviewSide: 2560,
        totalPreviewURLBytes: 917504,
        totalPixels: 25165824
      }),
      register(name, handler) {
        if (typeof name !== "string" || typeof handler !== "function" || handlers.has(name)) {
          throw new Error("Register each action once with a function");
        }
        handlers.set(name, handler);
        announce2();
      }
    };
    async function invoke(name, input) {
      const handler = handlers.get(name);
      if (!handler) throw new Error("This action is not registered. Wait for app startup or reopen it.");
      return handler(input);
    }
    return { actions: Object.freeze(actions2), invoke, announce: announce2 };
  }

  // src/request-options.ts
  function checkOptions(method, options, { getContext, supports }) {
    const context2 = getContext();
    if (context2.phone && context2.connected === false) {
      throw new Error("Connection interrupted. Wait for Wi-Fi and try again.");
    }
    if (!options || typeof options !== "object") return;
    if ((method === "ai.generate" || method === "speech.read") && "role" in options && options.role !== void 0 && (typeof options.role !== "string" || !context2.modelRoles?.includes(options.role))) {
      throw new Error("Unknown model role. Review the roles in App settings.");
    }
    if ((method === "speech.speak" || method === "speech.read") && "autoplay" in options && options.autoplay === true && !supports("speech.setAutoplay")) {
      throw new Error("Open this App in a Cove host with automatic reading.");
    }
  }

  // src/host/requests.ts
  function createRequests(send2, documentId2, phone, context2) {
    const pending = /* @__PURE__ */ new Map();
    function take(id) {
      const request = pending.get(id);
      if (request) {
        pending.delete(id);
        clearTimeout(request.timer);
      }
      return request;
    }
    async function rpc(method, params = {}) {
      checkOptions(method, params, context2);
      const error = unavailable(method, context2);
      if (error) throw new Error(error);
      if (pending.size >= 32) throw new Error("Too many pending App requests.");
      const id = crypto.randomUUID();
      const { document: bound2, timeout } = requests[method];
      const ms = phone && method.startsWith("sql.") ? 5e4 : timeout;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          take(id)?.reject(new Error("Request interrupted. Inspect saved data before retrying."));
        }, ms);
        pending.set(id, { resolve: (value) => resolve(value), reject, timer, bound: bound2 });
        try {
          send2({ type: "request", id, method, params, ...bound2 && { documentId: documentId2 } });
        } catch (error2) {
          take(id)?.reject(error2);
        }
      });
    }
    function receive2(data) {
      const request = take(data.id);
      if (!request) return;
      if (data.error) request.reject(Object.assign(new Error(data.error), { code: data.code }));
      else request.resolve(data.value);
    }
    function cancelDocument() {
      for (const [id, request] of pending) {
        if (request.bound) take(id)?.reject(new Error("App document closed; the host request was cancelled."));
      }
    }
    return { rpc, receive: receive2, cancelDocument };
  }
  function unavailable(method, { supports }) {
    if (supports(method)) return;
    if (method.startsWith("browser.") || method === "ui.acceptBrowserTable") {
      return "Open a compatible Mini App in the Ask Cove side panel.";
    }
    if (method.startsWith("local.")) return "Open this App on a Mac with support for this local tool.";
    if (method.startsWith("images.")) return "Open this App in a Cove host with local image tools.";
    switch (method) {
      case "ui.acceptBrowserSelection":
        return "No browser selection is awaiting acceptance.";
      case "ui.openChromeSetup":
        return "Open Chrome extension settings in Cove.";
      case "ai.generateLocal":
        return "Open this App in a Cove host with local-only text generation.";
      case "camera.capture":
        return "Open this App in a Cove host with camera capture.";
      case "health.receive":
        return "Open this App on a Mac with phone transfers.";
      case "web.readPage":
        return "Open this App in a Cove host with webpage reading.";
      case "speech.read":
      case "speech.transcribe":
        return "Open this App in a Cove host with managed speech.";
      case "speech.setAutoplay":
        return "Open this App in a Cove host with automatic reading.";
      case "speech.record":
      case "speech.stopRecording":
      case "speech.endCall":
        return "Open this App in a Cove host with microphone recording.";
    }
  }

  // src/host/index.ts
  var namespace = "cove-spike";
  var documentId = crypto.randomUUID();
  var candidate = window.covePhonePort;
  var port = typeof MessagePort !== "undefined" && candidate instanceof MessagePort ? candidate : null;
  var send = (data) => {
    const message = { namespace, ...data };
    if (port) port.postMessage(message);
    else parent.postMessage(message, "*");
  };
  var context = createContext(!!port);
  var actions = createActions((names) => send({ type: "registered", names }));
  var requests2 = createRequests(send, documentId, !!port, context);
  var announce = () => send({ type: "sdk-ready", documentId });
  var contextReceived = false;
  var themeReceived = false;
  var resolveReady;
  var rejectReady;
  var ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  ready.catch(() => {
  });
  function finishReady() {
    if (contextReceived && themeReceived) {
      clearInterval(greeting);
      resolveReady();
    }
  }
  var documentFields = ["browserTable", "browserSession", "browserSelection", "suggestedText", "handoff"];
  async function receive(event) {
    const data = event.data;
    if (!port && event.source !== parent || !data || data.namespace !== namespace) return;
    switch (data.type) {
      case "host-context": {
        if (!data.value || typeof data.value !== "object") return;
        const scoped = data.documentId !== void 0 || documentFields.some((key) => Object.hasOwn(data.value, key));
        if (scoped && data.documentId !== documentId) return;
        contextReceived = true;
        finishReady();
        document.documentElement.dataset.coveSurface = data.value.surface ?? context.getContext().surface;
        context.update(data.value);
        break;
      }
      case "theme":
        document.documentElement.dataset.coveTheme = data.value;
        for (const [name, value] of Object.entries(data.tokens ?? {})) {
          if (name.startsWith("--cove-") && typeof value === "string") {
            document.documentElement.style.setProperty(name, value);
          }
        }
        themeReceived = true;
        finishReady();
        actions.announce();
        break;
      case "invoke":
        try {
          const value = await actions.invoke(data.name, data.input);
          send({ type: "action-result", id: data.id, value });
        } catch (error) {
          send({
            type: "action-result",
            id: data.id,
            error: error instanceof Error ? error.message : "App action failed"
          });
        }
        break;
      case "response":
        if (typeof data.id !== "string" || data.documentId !== void 0 && data.documentId !== documentId)
          return;
        requests2.receive(data);
    }
  }
  if (port) port.onmessage = receive;
  else addEventListener("message", receive);
  addEventListener("pagehide", (event) => {
    if (port && event.persisted) return;
    send({ type: "sdk-pagehide", documentId });
    requests2.cancelDocument();
  });
  addEventListener("pageshow", (event) => {
    if (event.persisted) announce();
  });
  addEventListener(
    "error",
    (event) => {
      send({
        type: "sdk-error",
        kind: event.target && event.target !== window ? "resource_error" : "script_error"
      });
    },
    true
  );
  addEventListener("unhandledrejection", () => send({ type: "sdk-error", kind: "promise_rejection" }));
  var sdk = {
    version: "__COVE_HOST_VERSION__",
    ...api,
    ready,
    supports: context.supports,
    ...createModules(requests2.rpc, context, !!port),
    actions: actions.actions
  };
  Object.defineProperty(window, "cove", {
    value: port ? phoneBindings(sdk) : Object.freeze(sdk),
    writable: false
  });
  var attempts = 0;
  function greet() {
    if (contextReceived && themeReceived) return;
    if (++attempts > 40) {
      clearInterval(greeting);
      rejectReady(new Error("Cove did not initialize this App. Reopen it in a compatible Cove build."));
      return;
    }
    announce();
  }
  var greeting = setInterval(greet, 250);
  greet();
})();
