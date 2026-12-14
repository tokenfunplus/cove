import { useCallback, useEffect, useRef, useState } from "react";
import { browserApps, describeSpeechRoles, type BrowserSpeechRole, type ActionResult } from "@/api/browser-apps";
import { getSpeechConfiguration } from "@/api/speech";
import { useConfirmation } from "@/components/ui/use-confirmation";
import { BrowserAppActions } from "@/lib/browser-app-actions";
import type { SuggestedText } from "@/lib/chat/app-suggestions";
import { useBrowserAppHostTools } from "./BrowserAppHostTools";
import { attachAppReference, createAppRpcDispatcher } from "./browser-app-dispatcher";
import { publishAppContext, type AppSessionProps } from "./browser-app-context";

export function useBrowserAppSession(props: AppSessionProps) {
  const { app, attach, surface, suggestedText } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const { ask, cancel: cancelApproval, dialog: approvalDialog } = useConfirmation();
  useEffect(() => cancelApproval, [app.revision, cancelApproval]);
  const [reload, setReload] = useState(0);
  const hostDocument = useRef<string | undefined>(undefined);
  // Undefined awaits the first SDK document. Null closes the handoff on navigation.
  const suggestionDocument = useRef<string | null | undefined>(undefined);
  const canSendSuggestion = useCallback(
    () => hostDocument.current !== undefined && suggestionDocument.current === hostDocument.current,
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
    if (!canSendSuggestion() || (publishedSuggestion.current?.text === panelSuggestion?.text &&
        publishedSuggestion.current?.origin === panelSuggestion?.origin)) return;
    publishedSuggestion.current = panelSuggestion;
    send({ type: "host-context", value: { suggestedText: panelSuggestion } });
  }, [canSendSuggestion, panelSuggestion, send]);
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
  const [registered, setRegistered] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [actionRequests] = useState(() => new BrowserAppActions());
  function attachReference(text: string) {
    const version = actionRequests.documentVersion;
    return attachAppReference(app, attach, text,
      () => version === actionRequests.documentVersion && !!frame.current);
  }

  useEffect(() => {
    const dispatcher = createAppRpcDispatcher({
      current: () => latest.current,
      documentId: () => hostDocument.current,
      send, ask, reportError: setError,
      handleTool: (method, params) => currentHostTools.current.handle(method, params,
        open => actionRequests.setImageReviewOpen(open)),
    });
    let loadedDocument: string | undefined;
    let hasLoadedDocument = false;
    function replaceHostDocument(next?: string) {
      dispatcher.replaceDocument();
      actionRequests.closeDocument();
      cancelApproval();
      suggestionDocument.current = null;
      publishedSuggestion.current = undefined;
      hostDocument.current = next;
      currentHostTools.current.resetDocument();
    }
    setStartup("loading");
    setRuntimeIssue("");
    setRegistered([]);
    const startupTimer = setTimeout(() => setStartup("failed"), 10_000);
    const publishContext = () => {
      const suggestion = latest.current.surface === "panel" ? latest.current.suggestedText : undefined;
      // Let cove.ready resolve with the shared text on the initial handshake.
      if (suggestion && suggestionDocument.current === undefined) return;
      const includeSuggestion = canSendSuggestion() && (suggestion !== undefined || publishedSuggestion.current !== undefined);
      if (includeSuggestion) publishedSuggestion.current = suggestion;
      publishAppContext({
        frame: frame.current, props: latest.current, tools: currentHostTools.current,
        speechRoles: speechRoles.current, send, includeSuggestion,
      });
    };
    const observer = new MutationObserver(publishContext);
    const resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(publishContext);
    if (frame.current) resize?.observe(frame.current);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    function receive(event: MessageEvent) {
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
          if (suggestionDocument.current === undefined) suggestionDocument.current = data.documentId;
        }
        clearTimeout(startupTimer);
        setStartup("ready");
        publishContext();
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
        publishContext();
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
      if (data.type === "request") void dispatcher.dispatch(data);
    }
    window.addEventListener("message", receive);
    return () => {
      hostDocument.current = undefined;
      cancelApproval();
      clearTimeout(startupTimer);
      dispatcher.close();
      observer.disconnect();
      resize?.disconnect();
      window.removeEventListener("message", receive);
      actionRequests.closeDocument();
    };
  }, [app.id, app.generation, reload, send, ask, cancelApproval, actionRequests, canSendSuggestion]);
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
  return {
    frame, reload, setReload, approvalDialog, toolsView: hostTools.view,
    startup, runtimeIssue, registered, invokeAction, attachReference, error, setError,
  };
}
