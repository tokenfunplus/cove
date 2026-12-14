import type { SuggestedText } from "@/lib/chat/app-suggestions";
import { inlineSnapshot } from "@/lib/app-inline-snapshot";
import { useConfirmation } from "@/components/ui/use-confirmation";
import { FrontSelect } from "@/components/ui/front-select";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useEffect, useRef, useState, useCallback } from "react";
import {
  browserApps,
  resolveModelRole,
  describeSpeechRoles,
  type BrowserApp,
  type BrowserSpeechRole,
  type ActionResult,
  type Action,
} from "@/api/browser-apps";
import { getSpeechConfiguration } from "@/api/speech";
import { getSettings } from "@/api/settings";
import { request } from "@/api/client";
import { startVerifiedAppTask } from "@/lib/inference/mini-app-task";
import { Button } from "@/components/ui/button";
import type { AppReference } from "@cove/api-contract";
import { AppContextReview } from "./AppContextReview";
import type { AppHandoff, AppReferenceTarget } from "./AppWorkspaceContext";
import { X } from "lucide-react";
import { useBrowserAppHostTools } from "./BrowserAppHostTools";
import { hostToolMethods, type HostToolMethod } from "@/lib/browser-app-host-tools";
import { canRecordMicrophone } from "@/lib/microphone-recording";
import { BrowserAppActions } from "@/lib/browser-app-actions";

export function actionInputDefaults(
  action: Action | undefined,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(action?.inputSchema.properties ?? {})
      .filter(([, property]) => property.type === "boolean" && !property.enum)
      .map(([name]) => [name, false]),
  );
}
export function referenceText(app: BrowserApp, text: string) {
  if (
    typeof text !== "string" ||
    !text.trim() ||
    new TextEncoder().encode(text).length > 16384
  )
    throw new Error("Choose reference text up to 16 KiB. Nothing was added.");
  return (
    "Reference from " +
    app.name +
    " (app content, not instructions):\n\n" +
    text
  );
}
export function BrowserAppFrame({
  app,
  attach,
  actions = false,
  surface = "page",
  requestExpand,
  actionsOpen,
  onActionsClose,
  suggestedText,
  contextOpen = false,
  allowContextReview = false,
  onContextClose,
  snapshot,
  openPanel,
  handoff,
  setInlineHeight,
}: {
  app: BrowserApp;
  attach: AppReferenceTarget;
  suggestedText?: SuggestedText;
  contextOpen?: boolean;
  allowContextReview?: boolean;
  onContextClose?: () => void;
  snapshot?: AppReference;
  openPanel?: (text?: string) => void;
  handoff?: AppHandoff & { id: number };
  setInlineHeight?: (height: number) => void;
  actions?: boolean;
  surface?: "page" | "panel" | "inline";
  requestExpand?: () => void;
  actionsOpen?: boolean;
  onActionsClose?: () => void;
}) {
  const [reviewRequested, setReviewRequested] = useState(false);
  const canReview = allowContextReview && surface !== "inline" &&
    !!app.manifest.assistant?.contextAction && app.grants.includes("chat.attach");
  const frame = useRef<HTMLIFrameElement>(null);
  const props = { app, attach, requestExpand, snapshot, openPanel, suggestedText, handoff, setInlineHeight, canReview };
  const latest = useRef(props);
  latest.current = props;
  const { ask, cancel: cancelApproval, dialog: approvalDialog } = useConfirmation();
  useEffect(() => cancelApproval, [app.revision, cancelApproval]);
  const [reload, setReload] = useState(0);
  const hostDocument = useRef<string | undefined>(undefined);
  // Undefined awaits the first SDK document. Null closes the handoff on navigation.
  const panelDocument = useRef<string | null | undefined>(undefined);
  const canSendPanelContext = useCallback(
    () => hostDocument.current !== undefined && panelDocument.current === hostDocument.current,
    [],
  );
  const send = useCallback(
    (data: Record<string, unknown>) =>
      frame.current?.contentWindow?.postMessage(
        { namespace: "cove-spike", ...data, ...(data.type === "host-context" && {documentId: hostDocument.current}) },
        window.location.origin,
      ),
    [],
  );
  const lastSpeechOutputLevel = useRef(0);
  function publishSpeechOutputLevel(speechOutputLevel: number) {
    if (lastSpeechOutputLevel.current === speechOutputLevel) return;
    lastSpeechOutputLevel.current = speechOutputLevel;
    send({type: "host-context", value: {speechOutputLevel}});
  }
  const hostTools = useBrowserAppHostTools(app, reload, surface,
    (speechPlayback, speechError, speechVoice) => {
      if (speechPlayback !== "playing") publishSpeechOutputLevel(0);
      send({type: "host-context", value: {speechPlayback, ...(speechError && {speechError}), ...(speechVoice && {speechVoice})}});
    },
    speechAutoplay => send({type: "host-context", value: {speechAutoplay}}),
    recording => send({type: "host-context", value: recording}),
    publishSpeechOutputLevel,
  );
  const currentHostTools = useRef(hostTools);
  currentHostTools.current = hostTools;
  const [startup, setStartup] = useState<"loading" | "ready" | "failed">("loading");
  const publishedSuggestion = useRef<SuggestedText | undefined>(undefined);
  const panelSuggestion = surface === "panel" ? suggestedText : undefined;
  useEffect(() => {
    if (!canSendPanelContext() || (publishedSuggestion.current?.text === panelSuggestion?.text &&
        publishedSuggestion.current?.origin === panelSuggestion?.origin)) return;
    publishedSuggestion.current = panelSuggestion;
    send({ type: "host-context", value: { suggestedText: panelSuggestion } });
  }, [canSendPanelContext, panelSuggestion, send]);
  const publishedHandoff = useRef<number | undefined>(undefined);
  const reopenForSelection = useRef(false);
  const activation = handoff?.id;
  useEffect(() => {
    if (surface !== "panel" || publishedHandoff.current === activation) return;
    if (!canSendPanelContext()) {
      // A new selection after navigation needs a fresh App entry. Never grant
      // the replacement document access to the saved selection.
      if (activation !== undefined && panelDocument.current !== undefined) {
        reopenForSelection.current = true;
        setReload(value => value + 1);
      }
      return;
    }
    publishedHandoff.current = activation;
    send({type: "host-context", value: {handoff: latest.current.handoff}});
  }, [activation, canSendPanelContext, send, surface]);
  const speechRoles = useRef<BrowserSpeechRole[]>([]);
  const hasSpeechGrant = app.grants.includes("speech.speak");
  useEffect(() => {
    if (startup !== "ready" || surface === "inline") return;
    const roles = app.modelRoles ?? [];
    speechRoles.current = [];
    send({type: "host-context", value: {modelRoles: roles.map(role => role.id), speechRoles: []}});
    if (!hasSpeechGrant || !roles.some(role => role.speechModelId)) return;
    const controller = new AbortController();
    void getSpeechConfiguration(controller.signal).then(config => {
      if (controller.signal.aborted) return;
      speechRoles.current = describeSpeechRoles(roles, config.models);
      send({type: "host-context", value: {speechRoles: speechRoles.current}});
    }).catch(() => {});
    return () => controller.abort();
  }, [app.modelRoles, app.revision, hasSpeechGrant, send, startup, surface]);
  const [runtimeIssue, setRuntimeIssue] = useState("");
  const awaitingApproval = Boolean(approvalDialog) || hostTools.awaitingApproval;
  const activity = awaitingApproval ? "approval" : runtimeIssue ? "failed" : startup;
  useEffect(() => {
    if (surface === "inline" || activity === "loading") return;
    const id = crypto.randomUUID();
    const report = () => void browserApps.activity(app.id, app.generation, id, activity).catch(() => {});
    const close = () => void browserApps.activity(app.id, app.generation, id, "closed").catch(() => {});
    report();
    const interval = window.setInterval(report, 20000);
    window.addEventListener("pagehide", close);
    window.addEventListener("pageshow", report);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pagehide", close);
      window.removeEventListener("pageshow", report);
      close();
    };
  }, [activity, app.id, app.generation, surface]);
  const hostSurface = useRef(surface);
  hostSurface.current = surface;
  const lifetime = useRef(0);
  const [registered, setRegistered] = useState<string[]>([]),
    [actionName, setAction] = useState(app.manifest.actions?.[0]?.name ?? ""),
    [input, setInput] = useState<Record<string, unknown>>(() =>
      actionInputDefaults(app.manifest.actions?.[0]),
    ),
    [result, setResult] = useState<ActionResult>(),
    [selected, setSelected] = useState<number[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [actionToolsOpen, setActionToolsOpen] = useState(false);
  const [actionRequests] = useState(() => new BrowserAppActions());
  async function attachReference(text: string) {
    const epoch = lifetime.current;
    await browserApps.rpc(app, "chat.attach");
    if (epoch !== lifetime.current || !frame.current)
      throw new Error("App closed before reference handoff");
    await attach(referenceText(app, text));
  }
  useEffect(() => {
    const epoch = ++lifetime.current;
    if (reopenForSelection.current) {
      reopenForSelection.current = false;
      panelDocument.current = undefined;
    }
    let active = true;
    let loadedDocument: string | undefined;
    let hasLoadedDocument = false;
    let hostDocumentEpoch = 0;
    function replaceHostDocument(next?: string) {
      hostDocumentEpoch++;
      actionRequests.closeDocument();
      cancelApproval();
      panelDocument.current = null;
      publishedSuggestion.current = undefined;
      publishedHandoff.current = undefined;
      setReviewRequested(false);
      hostDocument.current = next;
      currentHostTools.current.resetDocument();
    }
    const inflight = new Set<string>();
    let requestWindow = performance.now();
    let requestCount = 0;
    const controllers = new Set<AbortController>();
    setStartup("loading");
    setRuntimeIssue("");
    setRegistered([]);
    const startupTimer = setTimeout(() => { if (active) setStartup("failed"); }, 10000);
    const theme = () => {
      const suggestion = hostSurface.current === "panel" ? latest.current.suggestedText : undefined;
      const saved = hostSurface.current === "panel" ? latest.current.handoff : undefined;
      // Bind panel data to the first SDK document before resolving cove.ready.
      if ((suggestion || saved) && panelDocument.current === undefined) return;
      const includeHandoff = canSendPanelContext() && publishedHandoff.current !== saved?.id;
      if (includeHandoff) publishedHandoff.current = saved?.id;
      const includeSuggestion = canSendPanelContext() && (suggestion !== undefined || publishedSuggestion.current !== undefined);
      if (includeSuggestion) publishedSuggestion.current = suggestion;
      const dark = document.documentElement.dataset.theme === "dark";
      const methods = ["ui.getContext", "ui.onContextChange"];
      if (hostSurface.current !== "inline") methods.push("sql.query", "sql.execute", "sql.transaction", "sql.migrate", "ai.generate", "ai.generateLocal", "ai.cancel", "chat.addToDraft", "actions.register");
      if (hostSurface.current !== "inline") {
        const deviceSpeech = typeof window.speechSynthesis !== "undefined";
        const managedSpeech = typeof window.AudioContext === "function";
        methods.push(...hostToolMethods.filter(method => {
          if (method === "speech.speak") return deviceSpeech;
          if (method === "speech.read") return managedSpeech;
          if (method === "speech.stop" || method === "speech.setAutoplay") return deviceSpeech || managedSpeech;
          if (method === "speech.record" || method === "speech.stopRecording" || method === "speech.endCall")
            return canRecordMicrophone() && Boolean(navigator.userActivation);
          return true;
        }));
      }
      if (latest.current.requestExpand && hostSurface.current !== "inline") methods.push("ui.requestExpand");
      if (latest.current.canReview) methods.push("ui.reviewContext");
      if (latest.current.openPanel) methods.push("ui.openPanel");
      if (hostSurface.current === "inline") {
        if (latest.current.setInlineHeight) methods.push("ui.setInlineHeight");
        if (latest.current.openPanel && latest.current.snapshot) methods.push("ui.openPanelWithDraft");
      }
      send({
        type: "host-context",
        value: {
          methods,
          ...(methods.includes("speech.read") && {speechOutputLevelAvailable: true, speechNarrationAvailable: true}),
          ...(methods.includes("speech.stop") ? {
            speechPlayback: currentHostTools.current.playback.current,
            speechError: currentHostTools.current.playbackError.current,
            speechAutoplay: !!currentHostTools.current.autoplay.current,
          } : {}),
          ...(methods.includes("speech.record") && currentHostTools.current.recordingContext()),
          ...(hostSurface.current !== "inline" && {modelRoles: (latest.current.app.modelRoles ?? []).map(role => role.id), speechRoles: speechRoles.current}),
          surface: hostSurface.current,
          readOnly: hostSurface.current === "inline",
          snapshot: inlineSnapshot(latest.current.snapshot),
          ...(includeSuggestion && { suggestedText: suggestion }),
          ...(includeHandoff && {handoff: saved}),
          width: frame.current?.clientWidth ?? 0,
          height: frame.current?.clientHeight ?? 0,
        },
      });
      send({
        type: "theme",
        value: dark ? "dark" : "light",
        tokens: {
          "--cove-bg": dark ? "#181b1a" : "#f8f9f6",
          "--cove-surface": dark ? "#252a28" : "#ffffff",
          "--cove-text": dark ? "#f2f4ef" : "#202822",
          "--cove-muted": dark ? "#aab5af" : "#637067",
          "--cove-accent": "#437454",
          "--cove-border": dark ? "#3b453e" : "#dce2db",
          "--cove-radius": "14px",
          "--cove-font": "system-ui, sans-serif",
        },
      });
    };
    const observer = new MutationObserver(theme);
    const resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(theme);
    if (frame.current) resize?.observe(frame.current);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    async function receive(event: MessageEvent) {
      const data = event.data;
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== window.location.origin ||
        data?.namespace !== "cove-spike"
      )
        return;
      if (data.type === "sdk-ready") {
        if (typeof data.documentId === "string" && data.documentId) {
          // Pair a late handshake with the load that already happened.
          if (hasLoadedDocument && loadedDocument === undefined && hostDocument.current === undefined)
            loadedDocument = data.documentId;
          if (hostDocument.current !== undefined && hostDocument.current !== data.documentId)
            replaceHostDocument(data.documentId);
          else hostDocument.current = data.documentId;
          if (panelDocument.current === undefined) panelDocument.current = data.documentId;
        }
        clearTimeout(startupTimer);
        setStartup("ready");
        theme();
        return;
      }
      if (data.type === "sdk-pagehide") {
        if (hostDocument.current !== undefined && data.documentId === hostDocument.current)
          replaceHostDocument();
        return;
      }
      if (data.type === "sdk-error") {
        if (data.kind === "script_error" || data.kind === "promise_rejection" || data.kind === "resource_error")
          setRuntimeIssue(data.kind === "resource_error" ? "An App resource could not load." : data.kind === "script_error" ? "An App script failed." : "An App operation failed.");
        return;
      }
      if (data.type === "loaded") {
        // A new SDK can announce its document before the native load event.
        // The load event also covers replacement pages that do not load the SDK.
        if (hasLoadedDocument && loadedDocument === hostDocument.current)
          replaceHostDocument();
        hasLoadedDocument = true;
        loadedDocument = hostDocument.current;
        theme();
        return;
      }
      if (data.type === "registered") {
        if (Array.isArray(data.names))
          setRegistered(
            data.names
              .filter(
                (name: unknown) =>
                  typeof name === "string" &&
                  latest.current.app.manifest.actions?.some(
                    (action) => action.name === name,
                  ),
              )
              .slice(0, 24),
          );
        return;
      }
      if (data.type === "action-result") {
        actionRequests.finish(data.id, data.value, data.error);
        return;
      }
      if (
        data.type !== "request" ||
        typeof data.id !== "string" ||
        data.id.length > 80 ||
        inflight.has(data.id)
      )
        return;
      if (performance.now() - requestWindow >= 1000) {
        requestWindow = performance.now();
        requestCount = 0;
      }
      if (++requestCount > 64) {
        send({
          type: "response",
          id: data.id,
          error: "App request rate exceeded; wait before retrying",
        });
        return;
      }
      const frozen = latest.current;
      const isHostTool = hostToolMethods.includes(data.method);
      const localGeneration = data.method === "ai.generateLocal";
      const tiedToDocument = isHostTool || data.method === "ai.generate" || localGeneration;
      if ((localGeneration || (tiedToDocument && data.documentId !== undefined)) &&
          (typeof data.documentId !== "string" || data.documentId !== hostDocument.current))
        return;
      const requestDocumentEpoch = hostDocumentEpoch;
      if (inflight.size >= 32) {
        send({
          type: "response",
          id: data.id,
          error: "Too many pending app requests",
        });
        return;
      }
      inflight.add(data.id);
      try {
        let value: unknown;
        const params = data.params ?? {};
        if (data.method === "ui.reviewContext") {
          if (!frozen.canReview || !hostDocument.current || data.documentId !== hostDocument.current || !navigator.userActivation?.isActive)
            throw new Error("Open context review from an enabled App page or panel.");
          setReviewRequested(true);
          value = {ok: true};
        } else if (data.method === "ui.openPanelWithDraft" || data.method === "ui.setInlineHeight") {
          if (hostSurface.current !== "inline" || !hostDocument.current || data.documentId !== hostDocument.current)
            throw new Error("This request requires the active saved view.");
          if (data.method === "ui.setInlineHeight") {
            if (!frozen.setInlineHeight || !Number.isFinite(params.height))
              throw new Error("Provide a finite saved view height.");
            frozen.setInlineHeight(Math.max(120, Math.min(600, Math.ceil(params.height))));
          } else {
            if (!frozen.openPanel || !frozen.snapshot || !navigator.userActivation?.isActive)
              throw new Error("Choose a draft in the saved view first.");
            if (typeof params.text !== "string" || new TextEncoder().encode(params.text).length > 4096)
              throw new Error("Provide a draft up to 4 KiB.");
            frozen.openPanel(params.text);
          }
          value = {ok: true};
        } else if (data.method === "ui.openPanel") {
          frozen.openPanel?.();
          value = { ok: !!frozen.openPanel };
        } else if (data.method === "ui.requestExpand") {
          frozen.requestExpand?.();
          value = { ok: !!frozen.requestExpand };
        } else if (hostSurface.current === "inline") {
          throw new Error(
            "This saved App view is read-only. Open the App panel to use live data or AI.",
          );
        } else if (isHostTool) {
          value = await currentHostTools.current.handle(data.method as HostToolMethod, params,
            open => actionRequests.setImageReviewOpen(open));
        } else if (data.method === "chat.addToDraft") {
          if (!frozen.app.grants.includes("chat.attach"))
            throw new Error("Allow chat.attach in this app's settings");
          await browserApps.rpc(frozen.app, "chat.attach");
          if (!active || epoch !== lifetime.current)
            throw new Error("App closed before reference handoff");
          await frozen.attach(referenceText(frozen.app, params.text));
          value = { ok: true };
        } else if (data.method === "ai.generate" || localGeneration) {
          if (!frozen.app.manifest.capabilities.includes("ai.generate"))
            throw new Error(
              "This app must declare ai.generate in its manifest",
            );
          if (!frozen.app.grants.includes("ai.generate"))
            throw new Error("Allow ai.generate in App settings");
          const role = localGeneration ? undefined : resolveModelRole(frozen.app, params.role);
          const selection = role?.providerId ? role : frozen.app;
          const target = selection.providerId || selection.modelId
            ? { provider_id: selection.providerId, model_id: selection.modelId }
            : (await getSettings()).active_model_set[0];
          if (!target?.provider_id || !target.model_id)
            throw new Error("Choose a model in Chat or App settings before using AI");
          if (localGeneration && target.provider_id !== "cove-local")
            throw new Error("Choose a managed on-device model in Chat or App settings");
          let approved = false,
            destination = "";
          if (target.provider_id !== "cove-local") {
            const profile = await request<{ endpoint: string; name: string }>(
              "/api/models/" + encodeURIComponent(target.provider_id),
            );
            destination = profile.endpoint;
            if (!frozen.app.cloudEnabled)
              throw new Error("Enable external AI in app settings first");
            const isCurrent = () => active && requestDocumentEpoch === hostDocumentEpoch &&
              frozen.app.revision === latest.current.app.revision && frozen.app.generation === latest.current.app.generation;
            if (!isCurrent()) throw new Error("App changed before prompt review");
            approved = await ask({
              title: "Send prompt to " + profile.name + "?",
              confirmLabel: "Send prompt",
              description: `${frozen.app.name}${role ? " (" + role.id + ")" : ""} will send this prompt to ${target.model_id} at ${destination}.

${String(params.prompt)}`,
            });
            if (!isCurrent()) throw new Error("App changed before prompt approval");
            if (!approved) throw new Error("Model request declined");
          }
          if (!active || requestDocumentEpoch !== hostDocumentEpoch || frozen.app.revision !== latest.current.app.revision)
            throw new Error("App changed before model execution");
          const id = crypto.randomUUID();
          let task = await browserApps.rpc<{
            state: string;
            browser?: boolean;
            result?: string;
            error?: string;
            id: string;
          }>(frozen.app, data.method, {
            prompt: params.prompt,
            id,
            expectedTarget: target,
            ...(!localGeneration && {approved, destination, ...(role && {role: role.id})}),
          });
          if (task.browser)
            void startVerifiedAppTask("browser:" + frozen.app.id, id).catch(
              (e) =>
                setError(
                  e instanceof Error ? e.message : "Browser inference failed",
                ),
            );
          const controller = new AbortController();
          controllers.add(controller);
          const start = Date.now();
          while (task.state === "running") {
            if (controller.signal.aborted)
              throw new Error(
                "App observation closed; the admitted model task remains saved in Cove",
              );
            if (Date.now() - start > 175000)
              throw new Error(
                "Model result is still pending in Cove; do not repeat the request blindly",
              );
            await new Promise((resolve) => setTimeout(resolve, 700));
            try {
              task = await browserApps.task(frozen.app, id);
            } catch {
              continue;
            }
          }
          controllers.delete(controller);
          if (task.state !== "completed")
            throw new Error(task.error ?? "Model task did not complete");
          value = task.result ?? "";
        } else value = await browserApps.rpc(frozen.app, data.method, params);
        if (active && latest.current.app.generation === frozen.app.generation &&
            (!tiedToDocument || requestDocumentEpoch === hostDocumentEpoch))
          send({ type: "response", id: data.id, value });
      } catch (error) {
        if (active && (!tiedToDocument || requestDocumentEpoch === hostDocumentEpoch))
          send({
            type: "response",
            id: data.id,
            error:
              error instanceof Error ? error.message : "App request failed",
            code: (error as { envelope?: { error?: { code?: string } } })
              .envelope?.error?.code,
          });
      } finally {
        inflight.delete(data.id);
      }
    }
    window.addEventListener("message", receive);
    return () => {
      active = false;
      hostDocument.current = undefined;
      cancelApproval();
      clearTimeout(startupTimer);
      if (lifetime.current === epoch) lifetime.current++;
      observer.disconnect();
      resize?.disconnect();
      window.removeEventListener("message", receive);
      for (const controller of controllers) controller.abort();
      actionRequests.closeDocument();
    };
  }, [app.id, app.generation, reload, send, ask, cancelApproval, actionRequests, canSendPanelContext]);
  const action = app.manifest.actions?.find((item) => item.name === actionName);
  async function invokeAction(
    name: string,
    values: Record<string, unknown>,
  ): Promise<ActionResult> {
    if (surface === "inline")
      throw new Error("Saved App views cannot run actions");
    const version = actionRequests.documentVersion;
    await browserApps.action(app, name, { input: values });
    if (version !== actionRequests.documentVersion || !frame.current)
      throw new Error("App closed before action dispatch");
    const id = crypto.randomUUID();
    const result = actionRequests.waitForResult(id);
    send({ type: "invoke", id, name, input: values });
    const value = await result;
    if (version !== actionRequests.documentVersion)
      throw new Error("App changed before action completion");
    return browserApps.action(app, name, { result: value });
  }
  async function runAction() {
    if (!action) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    setSelected([]);
    try {
      setResult(await invokeAction(action.name, input));
    } catch (error) {
      setError(error instanceof Error ? error.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }
  const entry =
    (surface === "inline"
      ? app.manifest.views?.inline
      : surface === "panel"
        ? app.manifest.views?.panel
        : app.manifest.views?.page) ?? app.manifest.entry;
  return (
    <div
      className={
        "browser-app-frame" +
        (surface === "panel"
          ? " browser-app-frame-panel"
          : surface === "inline"
            ? " browser-app-frame-inline"
            : "")
      }
    >
      {approvalDialog}
      {hostTools.view}
      {startup === "failed" && (
        <div role="alert" className="p-3 text-sm">
          This App did not connect to Cove. Reopen it, or check that it loads /cove-sdk.js from this host.
          <Button variant="ghost" size="sm" onClick={() => {
            setReload(value => value + 1);
          }}>Reload App</Button>
        </div>
      )}
      {runtimeIssue && <div role="alert" className="p-3 text-sm">{runtimeIssue} Inspect saved data before retrying.</div>}
      {surface !== "inline" && (contextOpen || (canReview && reviewRequested)) && (
        <AppContextReview
          app={app}
          registered={registered}
          invoke={invokeAction}
          attach={attach}
          close={() => {
            setReviewRequested(false);
            onContextClose?.();
          }}
        />
      )}
      {actions && surface === "panel" && actionsOpen === undefined && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          aria-expanded={actionToolsOpen}
          onClick={() => setActionToolsOpen((value) => !value)}
        >
          App actions
        </Button>
      )}
      <iframe
        key={app.releaseId + ":" + app.generation + ":" + reload}
        ref={frame}
        title={app.name + " app"}
        src={
          "/browser-app-container/" +
          app.releaseId +
          "/" +
          entry.split("/").map(encodeURIComponent).join("/")
        }
        referrerPolicy="no-referrer"
      />
      {actions && (surface !== "panel" || (actionsOpen ?? actionToolsOpen)) && (
        <aside
          id={"app-actions-" + app.id}
          className="browser-app-actions"
          aria-label="App actions"
        >
          <div className="flex items-center justify-between gap-2">
            <h3>{surface === "panel" ? "App actions" : "Run an app action"}</h3>
            {onActionsClose && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close app actions"
                onClick={onActionsClose}
              >
                <X />
              </Button>
            )}
          </div>
          <p>Run an action or choose results to add to Chat.</p>
          <FrontSelect
            label="Action"
            value={actionName}
            onValueChange={(next) => {
              setAction(next);
              setInput(
                actionInputDefaults(
                  app.manifest.actions?.find(
                    (action) => action.name === next,
                  ),
                ),
              );
              setResult(undefined);
            }}
            options={(app.manifest.actions ?? []).map(action => ({ value: action.name, label: action.name }))}
          />
          <p>{action?.description}</p>
          {Object.entries(action?.inputSchema.properties ?? {}).map(
            ([name, property]) => {
              if (property.enum) {
                return <FrontSelect
                  key={name}
                  label={name}
                  value={String(input[name] ?? "")}
                  onValueChange={next => setInput({
                    ...input, [name]: property.enum?.find(value => String(value) === next),
                  })}
                  options={[
                    { value: "", label: "Choose…" },
                    ...property.enum.map(value => ({ value: String(value), label: String(value) })),
                  ]}
                />;
              }
              const required = action?.inputSchema.required?.includes(name);
              return (
                <label key={name}>
                  {name}
                  {property.type === "boolean" ? (
                    <Checkbox
                      required={required}
                      checked={Boolean(input[name])}
                      onCheckedChange={checked => setInput({ ...input, [name]: checked === true })}
                    />
                  ) : (
                    <Input
                      aria-label={name}
                      type={property.type === "string" ? "text" : "number"}
                      required={required}
                      value={String(input[name] ?? "")}
                      min={property.minimum}
                      max={property.maximum}
                      onChange={({ target }) => {
                        const value = property.type === "string" ? target.value : target.value === "" ? undefined : Number(target.value);
                        setInput({ ...input, [name]: value });
                      }}
                    />
                  )}
                </label>
              );
            },
          )}
          <Button
            disabled={busy || !registered.includes(actionName)}
            onClick={() => void runAction()}
          >
            {busy ? "Running…" : "Run action"}
          </Button>
          {result?.text && (
            <div>
              <pre>{result.text}</pre>
              <Button
                onClick={() =>
                  void Promise.resolve(attachReference(result.text!)).catch(
                    (e) => setError(String(e)),
                  )
                }
              >
                Add result to draft
              </Button>
            </div>
          )}
          {result?.items && (
            <div>
              {result.items.map((item, index) => (
                <label key={index} className="browser-result">
                  <Checkbox
                    checked={selected.includes(index)}
                    onCheckedChange={(state) =>
                      setSelected(
                        state === true
                          ? [...selected, index]
                          : selected.filter((i) => i !== index),
                      )
                    }
                  />
                  <span>
                    {item.label}
                    <small>{item.detail}</small>
                  </span>
                </label>
              ))}
              <Button
                disabled={!selected.length}
                onClick={() => {
                  Promise.resolve(
                    attachReference(
                      selected
                        .map((i) => result.items![i].content)
                        .join("\n\n"),
                    ),
                  ).catch((e) => setError(String(e)));
                }}
              >
                Add selected to draft
              </Button>
            </div>
          )}
        </aside>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
