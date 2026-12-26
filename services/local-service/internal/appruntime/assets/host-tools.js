"use strict";
// Developer-preview presentation. Production uses the React host dialog.
window.createCovePreviewTools = ({api, getConfig, onPlayback}) => {
  const methods = ["ui.confirm", "ui.toast", "files.open", "files.save", "speech.speak", "speech.stop"];
  let speechPlayback = "idle";
  function publishPlayback(state) { speechPlayback = state; if (!disposed) onPlayback(state); }
  let pending, disposed = false, playback, toastTimer, lastToast = -Infinity;
  const dialog = document.createElement("dialog"); dialog.setAttribute("aria-label", "App host request");
  const status = document.createElement("p"); status.setAttribute("role", "status");
  const stop = document.createElement("button"); stop.textContent = "Stop App reading"; stop.hidden = true;
  document.body.append(dialog, status, stop);
  const bytes = value => new TextEncoder().encode(value).length;
  const filename = value => {
    if (typeof value !== "string" || bytes(value) > 180 || !/^[^\\/\u0000-\u001f\u007f:]+\.(txt|md|csv|tsv|json)$/i.test(value) || value.startsWith(".")) throw new Error("Choose a plain .txt, .md, .csv, .tsv or .json filename.");
    return value;
  };
  const text = (value, limit) => {
    if (typeof value !== "string" || !value.trim() || value.includes("\0") || bytes(value) > limit) throw new Error("Text is empty, invalid or too large.");
    return value;
  };
  function finishSpeech(current, failure, cancel = false) {
    if (!current || playback !== current) return;
    playback = undefined;
    clearTimeout(current.timer);
    current.utterance.onstart = null; current.utterance.onend = null; current.utterance.onerror = null;
    stop.hidden = true;
    if (cancel) speechSynthesis.cancel();
    publishPlayback(failure ? "failed" : "idle");
    if (!current.started && pending === current.request)
      settle(undefined, new Error(failure ?? "Device speech was stopped before playback started."));
    if (failure && current.controls !== "app") status.textContent = failure;
  }
  function stopSpeech() { finishSpeech(playback, undefined, true); }
  stop.onclick = () => stopSpeech();
  function settle(value, error) {
    const item = pending; if (!item) return;
    pending = undefined; clearTimeout(item.timer); dialog.close(); dialog.replaceChildren();
    item.cancelVoiceWait?.();
    if (playback?.request === item && !playback.started) stopSpeech();
    if (error) item.reject(error); else item.resolve(value);
  }
  dialog.addEventListener("cancel", event => { event.preventDefault(); settle(pending?.cancel); });
  async function authorize(method) {
    if (disposed) throw new Error("App preview closed.");
    await api("/api/rpc", {method, generation: getConfig().generation});
    if (disposed) throw new Error("App preview changed.");
  }
  function localVoice(language) {
    const voices = window.speechSynthesis?.getVoices().filter(voice => voice.localService) ?? [];
    const requested = language.toLowerCase();
    return voices.find(voice => voice.lang.toLowerCase() === requested) ?? voices.find(voice => voice.lang.toLowerCase().split("-")[0] === requested.split("-")[0]);
  }
  async function prepareVoice(language, item) {
    if (!("speechSynthesis" in window) || localVoice(language)) return;
    const synthesis = window.speechSynthesis;
    await new Promise(resolve => {
      const finish = () => {
        clearInterval(poll); clearTimeout(timeout);
        item.cancelVoiceWait = undefined;
        synthesis.removeEventListener("voiceschanged", check); resolve();
      };
      const check = () => { if (localVoice(language)) finish(); };
      const poll = setInterval(check, 100), timeout = setTimeout(finish, 3000);
      item.cancelVoiceWait = finish;
      synthesis.addEventListener("voiceschanged", check); check();
    });
  }
  function startSpeech(request, params) {
    if (playback) throw new Error("Stop the current App reading first.");
    const voice = localVoice(params.language);
    if (!voice) throw new Error("No local voice for this language. Add a device voice in macOS System Settings, then reopen Cove.");
    const utterance = new SpeechSynthesisUtterance(params.text);
    utterance.voice = voice; utterance.lang = voice.lang; utterance.rate = params.rate ?? 1;
    const current = {utterance, request, controls: params.controls, started: false, timer: undefined};
    playback = current;
    utterance.onstart = () => {
      if (playback !== current || current.started || pending !== request) return;
      current.started = true;
      clearTimeout(current.timer);
      current.timer = setTimeout(() => {
        finishSpeech(current, "Reading timed out. Shorten the text and try again.", true);
      }, 180000);
      stop.hidden = params.controls === "app";
      publishPlayback("playing");
      settle({started: true});
    };
    utterance.onend = () => finishSpeech(current, current.started ? undefined : "Device speech could not start.");
    utterance.onerror = () => finishSpeech(current, current.started ? "Device speech could not finish." : "Device speech could not start.");
    current.timer = setTimeout(() => {
      if (playback === current && !current.started) {
        finishSpeech(current, "Device speech did not start. Try again or choose another installed language.", true);
      }
    }, 10000);
    try { speechSynthesis.speak(utterance); }
    catch { finishSpeech(current, "Device speech could not start.", true); }
  }
  async function handle(method, params = {}) {
    if (!params || typeof params !== "object" || Array.isArray(params)) throw new Error("Invalid host parameters.");
    const keys = {"ui.confirm": ["title", "message"], "ui.toast": ["message"], "files.open": [], "files.save": ["name", "text"], "speech.speak": ["text", "language", "rate", "controls"], "speech.stop": []}[method];
    if (!keys || Object.keys(params).some(key => !keys.includes(key))) throw new Error("Unexpected host parameter.");
    if (method === "ui.confirm") { text(params.title, 160); text(params.message, 4096); }
    if (method === "ui.toast") text(params.message, 512);
    if (method === "files.save") {
      filename(params.name);
      if (typeof params.text !== "string" || params.text.includes("\0") || bytes(params.text) > 1048576) throw new Error("Export UTF-8 text up to 1 MiB.");
    }
    if (method === "speech.speak") {
      if (params.controls !== undefined && params.controls !== "app") throw new Error("Unknown speech controls.");
      text(params.text, 16384); text(params.language, 35);
      if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(params.language) || params.rate !== undefined && (typeof params.rate !== "number" || !Number.isFinite(params.rate) || params.rate < 0.5 || params.rate > 2)) throw new Error("Use a language tag and a rate between 0.5 and 2.");
    }
    if (method === "speech.stop") {
      const item = pending;
      stopSpeech();
      if (pending === item && item?.method === "speech.speak" && item.busy)
        settle(undefined, new Error("Device speech was stopped before playback started."));
      await authorize(method);
      return {stopped: true};
    }
    await authorize(method);
    if (method === "ui.toast") {
      if (performance.now() - lastToast < 2000) throw new Error("Wait before showing another notice.");
      lastToast = performance.now(); clearTimeout(toastTimer); status.textContent = getConfig().manifest.name + ": " + params.message;
      toastTimer = setTimeout(() => { status.textContent = ""; }, 5000); return {ok: true};
    }
    if (pending) throw new Error("Finish or cancel the current App request first.");
    const cancel = method === "ui.confirm" ? {confirmed: false} : method === "files.open" ? null : method === "files.save" ? {downloaded: false} : {started: false};
    return new Promise((resolve, reject) => {
      const item = {method, resolve, reject, cancel, timer: setTimeout(() => settle(undefined, new Error("Host request expired; try again.")), 90000)};
      pending = item;
      const heading = document.createElement("h2"); heading.textContent = "Cove preview · " + getConfig().manifest.name;
      const message = document.createElement("p"); message.textContent = method === "ui.confirm" ? params.title + " — " + params.message : method === "files.open" ? "Choose UTF-8 text up to 1 MiB. Only its name and text are shared with this App." : method === "files.save" ? "Download " + params.name + ". Your browser chooses the save location." : "Read with a local device voice (" + params.language + "). Remote voices are not used.";
      const error = document.createElement("p"); error.setAttribute("role", "alert");
      const cancelButton = document.createElement("button"); cancelButton.textContent = "Cancel"; cancelButton.onclick = () => { if (pending === item) settle(cancel); };
      dialog.append(heading, message, error, cancelButton);
      async function act(effect) {
        if (pending !== item || item.busy) return;
        item.busy = true;
        try {
          if (method === "speech.speak") await prepareVoice(params.language, item);
          if (pending !== item) return;
          await authorize(method); if (pending !== item) return;
          const value = await effect(); if (pending !== item) return;
          if (method === "files.open") await authorize(method);
          if (pending === item && method !== "speech.speak") settle(value);
        }
        catch (failure) { if (pending === item) { item.busy = false; error.textContent = failure.message; } }
      }
      if (method === "files.open") {
        const input = document.createElement("input"); input.type = "file"; input.accept = ".txt,.md,.csv,.tsv,.json"; input.setAttribute("aria-label", "Text file for App");
        input.addEventListener("cancel", () => { if (pending === item) settle(null); });
        input.onchange = () => {
          const file = input.files[0]; input.value = ""; if (!file) return;
          void act(async () => {
            filename(file.name); if (file.size > 1048576) throw new Error("Choose a text file up to 1 MiB.");
            let value;
            try { value = new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(await file.arrayBuffer()); }
            catch { throw new Error("This file is not valid UTF-8 text."); }
            if (value.includes("\0")) throw new Error("Binary files are not supported.");
            return {name: file.name, text: value};
          });
        };
        input.hidden = true;
        const choose = document.createElement("button");
        choose.type = "button";
        choose.textContent = "Choose text file";
        choose.onclick = () => { if (pending === item && !item.busy) input.click(); };
        dialog.append(choose, input);
      } else {
        const button = document.createElement("button"); button.textContent = method === "ui.confirm" ? "Confirm" : method === "files.save" ? "Download file" : "Start reading";
        button.onclick = () => void act(() => {
          if (method === "ui.confirm") return {confirmed: true};
          if (method === "files.save") {
            const url = URL.createObjectURL(new Blob([params.text], {type: "text/plain;charset=utf-8"}));
            const link = document.createElement("a"); link.href = url; link.download = params.name;
            document.body.append(link); try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
            return {downloaded: true};
          }
          try { startSpeech(item, params); }
          catch (failure) {
            if (playback) throw failure;
            publishPlayback("failed");
            settle(undefined, failure);
            if (params.controls !== "app") status.textContent = failure.message;
          }
        });
        dialog.append(button);
      }
      dialog.showModal(); cancelButton.focus();
    });
  }
  return {methods, handle, get speechPlayback() { return speechPlayback; }, dispose() {
    disposed = true; settle(undefined, new Error("App preview closed; host request cancelled."));
    stopSpeech(); clearTimeout(toastTimer); dialog.remove(); status.remove(); stop.remove();
  }};
};
