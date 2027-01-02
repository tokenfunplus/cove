(() => {
  "use strict";
  const pending = new Map(), actions = new Map();
  let documentId = crypto.randomUUID();
  const saveTimeoutMs = 600000;
  const longRequestTimeoutMs = 630000;
  const elapsedNow = () => globalThis.performance?.now() ?? Date.now();
  let latestSelection;
  const interactive = new Set(["local.orient", "local.table", "local.denoise", "local.segments", "local.cutout", "local.layout", "local.unwarp", "local.depth", "local.embed", "local.rerank", "browser.requestSession", "browser.pick", "browser.extend", "browser.nextPage", "browser.openSource", "health.receive", "camera.capture", "web.readPage", "ui.confirm", "files.open", "files.save", "speech.speak", "speech.read", "speech.setAutoplay", "speech.transcribe", "speech.record", "images.recognize", "images.generate", "images.generatePixel", "images.extractText", "images.removeBackground"]);
  interactive.add("media.export");
  interactive.add("audio.open");
  interactive.add("audio.save");
  const tabMethods = ["browser.tabs.list", "browser.tabs.prepare", "browser.tabs.commit"];
  for (const method of tabMethods) interactive.add(method);
  const hasTabContext = value => Object.hasOwn(value, "endedTabReturn") ||
    (Array.isArray(value.methods) && value.methods.some(method => tabMethods.includes(method)));
  let pageHidden = false;
  const hostTools = new Set([...interactive, "chat.updateReply", "ui.openChromeSetup", "browser.locate", "browser.highlight", "browser.annotate", "browser.close", "ui.acceptBrowserTable", "ui.reviewContext", "ui.openPanelWithDraft", "ui.setInlineHeight", "ui.acceptBrowserSelection", "ui.toast", "speech.stop", "speech.stopRecording", "speech.endCall", "images.clearPixelModel"]);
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
    if (method === "media.supportsExport") return hostContext.mediaExportFormats !== undefined;
    if (typeof method !== "string" || !Array.isArray(hostContext.methods) || !hostContext.methods.includes(method)) return false;
    if (method.startsWith("audio."))
      return !port && !hostContext.phone && !hostContext.readOnly &&
        (hostContext.surface === "page" || hostContext.surface === "panel");
    if (tabMethods.includes(method))
      return !port && !hostContext.phone && !hostContext.readOnly && hostContext.surface === "panel";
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
  function interruptionError(request, message, code) {
    if (request.method !== "browser.tabs.commit") return Object.assign(new Error(message), {code});
    // Chrome may have applied the approved action before the reply was lost.
    const error = new Error("The tab action's outcome is unknown. Refresh tabs in this copy and check for a pending return before retrying.");
    error.code = "tab_commit_unknown";
    return error;
  }
  addEventListener("pagehide", event => {
    // A cached phone document retains the same private port and host dialog.
    if (port && event.persisted) return;
    pageHidden = true;
    send({type: "sdk-pagehide", documentId});
    if (hasTabContext(hostContext)) {
      const {endedTabReturn, ...remaining} = hostContext;
      if (Array.isArray(remaining.methods)) remaining.methods = remaining.methods.filter(method => !tabMethods.includes(method));
      hostContext = Object.freeze(remaining);
    }
    for (const [id, request] of pending) {
      // The dispatcher stops observing these requests when the document
      // closes, even though their wire format omits the document ID.
      if (!request.hostTool && request.method !== "ai.generate" && request.method !== "chat.addToDraft") continue;
      pending.delete(id);
      clearTimeout(request.timer);
      request.reject(interruptionError(request, "App document closed; the host request was cancelled.", "cancelled"));
    }
  });
  addEventListener("pageshow", event => {
    if (!event.persisted) return;
    // Even the first context can be queued across pagehide. Only a phone
    // keeps its private port and host session while the document is cached.
    if (!port) documentId = crypto.randomUUID();
    pageHidden = false;
    announce();
  });
  function requestTimer(id, delay) {
    const timer = setTimeout(() => {
      const request = pending.get(id);
      if (!request || request.timer !== timer) return;
      pending.delete(id);
      request.reject(interruptionError(request, "Request interrupted. Inspect saved data before retrying.", "timeout"));
    }, delay);
    return timer;
  }
  function rpc(method, params = {}) {
    if ((method.startsWith("browser.") || method === "ui.acceptBrowserTable") && !supports(method))
      return Promise.reject(new Error("Open a compatible Mini App in the Ask Cove side panel."));
    if ((method === "ai.generate" || method === "speech.read") && params?.role !== undefined && !hostContext.modelRoles?.includes(params.role))
      return Promise.reject(new Error("Unknown model role. Review the roles in App settings."));
    if (method === "ai.generateLocal" && !hostContext.methods?.includes(method))
      return Promise.reject(new Error("Open this App in a Cove host with local-only text generation."));
    if (method === "web.readPage" && !hostContext.methods?.includes(method))
      return Promise.reject(new Error("Open this App in a Cove host with webpage reading."));
    const audio = method.startsWith("audio.");
    if (audio && !supports(method))
      return Promise.reject(new Error("Open this installed App on a Mac with audio file support."));
    // Bound the copy before postMessage. The trusted host validates the WAV and filename.
    if (method === "audio.save" && (!(params?.bytes instanceof ArrayBuffer) ||
        params.bytes.byteLength <= 44 || params.bytes.byteLength > 128 * 1024 * 1024))
      return Promise.reject(new Error("Provide a PCM WAV ArrayBuffer up to 128 MiB."));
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
    if (method === "camera.capture" && params?.reference !== undefined && hostContext.cameraReference !== true)
      return Promise.reject(new Error("This camera host does not support reference frames."));
    if (phoneCamera) {
      const looks = hostContext.cameraLooks === true;
      const keys = looks ? ["count","look","timerSeconds","highResolution"] : ["count"];
      if (hostContext.cameraReference === true) keys.push("reference");
      if (!params || typeof params !== "object" || Array.isArray(params) ||
          Object.keys(params).some(key => !keys.includes(key)) ||
          ("count" in params && params.count !== 1 && !(looks && params.count === 3)))
        return Promise.reject(new Error(looks
          ? "Use one or three photos and compatible phone options."
          : "The phone camera supports one photo per request. Use {count: 1}."));
    }
    if (pending.size >= 32) return Promise.reject(new Error("Too many pending App requests."));
    const id = crypto.randomUUID();
    if (method === "chat.updateReply") {
      const text = typeof params.text === "string" ? params.text.trim() : "";
      const label = typeof params.label === "string" ? params.label.trim() : "";
      latestSelection = params.editable === false ? undefined : Object.freeze({ id, text, label: label && text.includes(label) &&
        new TextEncoder().encode(label).length <= 480 ? label : undefined });
    }
    return new Promise((resolve, reject) => {
      const hostTool = hostTools.has(method) || method === "ai.generateLocal" || method.startsWith("media.");
      // Start the write deadline before transport and authorization, even before cove.ready.
      const save = !port && (method === "files.save" || method === "media.export" || method === "audio.save");
      const startedAt = save ? Date.now() : undefined;
      const nativeSave = save && hostContext.nativeFileDialogs === true;
      const timer = requestTimer(id, nativeSave || method.startsWith("local.") || method.startsWith("images.") || method === "speech.transcribe" || method === "speech.record" || method === "health.receive" ? longRequestTimeoutMs : method === "browser.nextPage" ? 210000 : (method === "ai.generate" || method === "ai.generateLocal") ? 180000 : interactive.has(method) ? 120000 : port && (method.startsWith("sql.") || method.startsWith("media.")) ? 50000 : 10000);
      pending.set(id, { resolve, reject, timer, method, hostTool, requireDocument: phoneCamera || audio || tabMethods.includes(method),
        ...(save && !nativeSave && {nativeReplyBy: elapsedNow() + longRequestTimeoutMs}) });
      send({ type: "request", id, method, params, ...(hostTool ? {documentId} : {}),
        ...(save && {saveExpiresAt: startedAt + saveTimeoutMs}) });
    });
  }
  const receive = async event => {
    const data = event.data;
    if ((!port && event.source !== parent) || !data || data.namespace !== "cove-spike") return;
    if (data.type === "host-context") {
      if (!data.value || typeof data.value !== "object") return;
      // A queued update from the old panel must not restore a closed tab session.
      const tabContext = hasTabContext(data.value);
      if (pageHidden && tabContext) return;
      const needsDocument = data.documentId !== undefined || tabContext ||
        (port && data.value.camera === true) ||
        Object.hasOwn(data.value, "browserTable") || Object.hasOwn(data.value, "browserSession") ||
        Object.hasOwn(data.value, "browserSelection") || Object.hasOwn(data.value, "suggestedText") ||
        Object.hasOwn(data.value, "handoff");
      if (needsDocument && data.documentId !== documentId) return;
      // Speech updates may precede the first capability announcement. Upgrade each
      // outstanding save once, without restarting its clock or replaying the request.
      if (!port && data.value.nativeFileDialogs === true && hostContext.nativeFileDialogs !== true) {
        for (const [id, request] of pending) {
          if (request.nativeReplyBy === undefined) continue;
          clearTimeout(request.timer);
          request.timer = requestTimer(id, Math.max(0, request.nativeReplyBy - elapsedNow()));
          delete request.nativeReplyBy;
        }
      }
      const next = {...hostContext, ...(data.value.speechPlayback && {speechError: undefined, speechVoice: undefined}), ...data.value};
      // A method announcement replaces the format list. Keep it across unrelated
      // updates such as playback and connection state, including on older hosts.
      if (Object.hasOwn(data.value, "methods") || Object.hasOwn(data.value, "mediaExportFormats")) {
        const formats = data.value.mediaExportFormats;
        if (Array.isArray(next.methods) && next.methods.includes("media.export") &&
            Array.isArray(formats) && formats.every(type => typeof type === "string")) {
          next.mediaExportFormats = Object.freeze([...formats]);
        } else {
          delete next.mediaExportFormats;
        }
      }
      hostContext = Object.freeze(next);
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
      try {
        const handler = actions.get(data.name);
        if (!handler) throw new Error("This action is not registered. Wait for app startup or reopen it.");
        let selection;
        if (data.selectionId !== undefined) {
          if (data.name !== "chat.edit" || data.documentId !== documentId ||
              !latestSelection || data.selectionId !== latestSelection.id)
            throw new Error("The selection changed. Review it again in Chat.");
          selection = latestSelection;
          latestSelection = undefined;
        }
        const value = await (selection ? handler(data.input, selection) : handler(data.input));
        send({ type: "action-result", id: data.id, value });
      } catch (error) {
        send({ type: "action-result", id: data.id, error: error instanceof Error ? error.message : "App action failed" });
      }
      return;
    }
    if (data.type !== "response" || typeof data.id !== "string") return;
    if (data.documentId !== undefined && data.documentId !== documentId) return;
    const request = pending.get(data.id); if (!request) return;
    if (request.requireDocument && data.documentId !== documentId) return;
    pending.delete(data.id); clearTimeout(request.timer);
    if (data.error) {const error=new Error(data.error);error.code=data.code;request.reject(error);} else request.resolve(data.value);
  };
  if (port) port.onmessage = receive;
  else addEventListener("message", receive);
  // Chunk both transports below the preview RPC and paired phone frame limits.
  // Do not resume an in-progress upload after a connection transition.
  const photoChunk = 224 * 1024;
  // Allow eight initial chunks then forty per second. The host admits 64
  // requests/second across all methods. Keep room for SQL and UI traffic.
  let photoSchedule = 0;
  function photoDelay() {
    if (port) return 0;
    const now = elapsedNow();
    photoSchedule = Math.max(photoSchedule, now - 200) + 25;
    return photoSchedule - now;
  }
  function mediaAccess(method) {
    if (!supports(method) || (port && !hostContext.connected))
      throw new Error("Open this Mini App in a compatible Cove workspace.");
  }
  async function putPhoto({dataUrl}) {
    mediaAccess("media.put");
    const mime = typeof dataUrl === "string" && /^data:(image\/(?:jpeg|png));base64,/.exec(dataUrl);
    if (!mime || dataUrl.length <= mime[0].length || dataUrl.length - mime[0].length > 32 * 1048576)
      throw new Error("Choose a JPEG or PNG up to 24 MiB.");
    let interrupted = false, id = "";
    const observe = context => { if (context.connected === false) interrupted = true; };
    if (port) contextListeners.add(observe);
    try {
      for (let offset = mime[0].length, part = 0; offset < dataUrl.length; offset += photoChunk, part++) {
        const delay = photoDelay();
        if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
        if (interrupted) throw new Error("Photo transfer interrupted. Check the Mac before retrying.");
        const final = offset + photoChunk >= dataUrl.length;
        const result = await rpc("media.put", {media:{id, part, mime:mime[1], final, chunk:dataUrl.slice(offset,offset+photoChunk)}});
        if (final) return result;
        id = result.id;
      }
    } finally { contextListeners.delete(observe); }
  }
  async function getPhoto({id}) {
    mediaAccess("media.get");
    const pieces = [];
    for (let part = 0; part * photoChunk < 32 * 1048576; part++) {
      const delay = photoDelay();
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
      mediaAccess("media.get");
      const item = await rpc("media.get",{media:{id,part}});
      if (!item && !part) return null;
      if (!item || !item.chunk) throw new Error("Photo transfer was interrupted.");
      if (!part) pieces.push("data:" + item.mime + ";base64,");
      pieces.push(item.chunk);
      if (item.final) return {dataUrl:pieces.join("")};
    }
    throw new Error("Photo is too large.");
  }
  // Flat ZIP with stored entries. Recompression cannot help JPEG and PNG.
  async function photoAlbum(files) {
    if (!Array.isArray(files) || files.length < 1 || files.length > 36) throw new Error("Choose 1–36 photos.");
    const crc = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let n = i;
      for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
      crc[i] = n;
    }
    const blocks = [], index = [], seen = new Set();
    let size = 0, offset = 0, indexBytes = 0;
    for (const {name,dataUrl} of files) {
      const normalized = typeof name === "string" && name.normalize("NFKC").toLowerCase();
      if (!normalized || /^[. ]|[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(normalized) ||
          !/\.(jpe?g|png)$/.test(normalized) || seen.has(normalized)) throw new Error("Choose distinct plain photo filenames.");
      seen.add(normalized);
      const filename = new TextEncoder().encode(name);
      const prefix = "data:image/" + (normalized.endsWith(".png") ? "png" : "jpeg") + ";base64,";
      if (filename.length > 180 || typeof dataUrl !== "string" || !dataUrl.startsWith(prefix) ||
          dataUrl.length - prefix.length > 44739244) throw new Error("Use PNG or JPEG files up to 32 MiB.");
      const binary = atob(dataUrl.slice(prefix.length));
      size += binary.length;
      if (binary.length > 32*1048576 || size > 96*1048576) throw new Error("Export a smaller album.");
      let sum = 0xffffffff;
      const bytes = new Uint8Array(binary.length);
      for (let j = 0; j < binary.length; j++) {
        bytes[j] = binary.charCodeAt(j);
        sum = (sum >>> 8) ^ crc[(sum ^ bytes[j]) & 255];
      }
      const entry = new Uint8Array(30 + filename.length), v = new DataView(entry.buffer);
      v.setUint32(0,0x04034b50,true); v.setUint16(4,20,true); v.setUint16(6,2048,true);
      v.setUint16(12,33,true); v.setUint32(14,~sum,true);
      v.setUint32(18,bytes.length,true); v.setUint32(22,bytes.length,true);
      v.setUint16(26,filename.length,true); entry.set(filename,30);
      const record = new Uint8Array(46 + filename.length), r = new DataView(record.buffer);
      r.setUint32(0,0x02014b50,true); r.setUint16(4,20,true); record.set(entry.subarray(4,30),6);
      r.setUint32(42,offset,true); record.set(filename,46);
      blocks.push(entry,bytes); index.push(record);
      offset += entry.length + bytes.length;
      indexBytes += record.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true);
    end.setUint16(8,index.length,true); end.setUint16(10,index.length,true);
    end.setUint32(12,indexBytes,true); end.setUint32(16,offset,true);
    return new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not prepare the album."));
      reader.readAsDataURL(new Blob([...blocks,...index,end],{type:"application/zip"}));
    });
  }
  const cove = {
    version: "__COVE_HOST_VERSION__",
    sdkVersion: "1.26.0",
    ready,
    supports,
    ui: Object.freeze({
      getContext: () => hostContext,
      onContextChange: listener => {
        if (typeof listener !== "function") throw new Error("Provide a host context listener");
        const alreadyRegistered = contextListeners.has(listener);
        contextListeners.add(listener);
        try { listener(hostContext); }
        catch (error) {
          if (!alreadyRegistered) contextListeners.delete(listener);
          throw error;
        }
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
      tabs: Object.freeze({
        list: () => rpc("browser.tabs.list", {}),
        prepare: options => rpc("browser.tabs.prepare", options),
        commit: options => rpc("browser.tabs.commit", options),
      }),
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
    media: Object.freeze({
      supportsExport: type => typeof type === "string" && supports("media.export") &&
        (!port || hostContext.connected === true) &&
        hostContext.mediaExportFormats?.includes(type.toLowerCase()) === true,
      usage: async () => { mediaAccess("media.usage"); return rpc("media.usage"); },
      put: putPhoto, get: getPhoto,
      remove: async ({id}) => { mediaAccess("media.remove"); return rpc("media.remove",{media:{id}}); },
      export: async ({name,dataUrl,files}) => {
        mediaAccess("media.export");
        if (files !== undefined) {
          if (dataUrl !== undefined) throw new Error("Use a single file or an album.");
          dataUrl = await photoAlbum(files);
          mediaAccess("media.export");
        }
        return rpc("media.export",{name,dataUrl});
      },
    }),
    audio: Object.freeze({
      open: () => rpc("audio.open"),
      save: options => rpc("audio.save", {name: options?.name, bytes: options?.bytes})
    }),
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
    chat: Object.freeze({
      addToDraft: text => rpc("chat.addToDraft", { text }),
      updateReply: (text, label, options) => supports("chat.updateReply")
        ? rpc("chat.updateReply", { text, label, editable: options?.editable })
        : Promise.reject(new Error("Open an authorized live reply in Chat.")),
    }),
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
    if (pageHidden || (contextReceived && themeReceived)) return;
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
