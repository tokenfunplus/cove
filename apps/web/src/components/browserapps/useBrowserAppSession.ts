import { usePhoneTransfer } from "./PhoneTransfer";
import { useCallback, useEffect, useRef, useState } from "react";
import { browserApps, describeSpeechRoles, type BrowserSpeechRole, type ActionResult } from "@/api/browser-apps";
import { getSpeechConfiguration } from "@/api/speech";
import { useConfirmation } from "@/components/ui/use-confirmation";
import { BrowserAppActions } from "@/lib/browser-app-actions";
import type { SuggestedText } from "@/lib/chat/app-suggestions";
import { useBrowserAppHostTools } from "./BrowserAppHostTools";
import { attachAppReference, createAppRpcDispatcher } from "./browser-app-dispatcher";
import { appMethodContext, canReviewContext, publishAppContext, type AppSessionProps } from "./browser-app-context";

export function useBrowserAppSession(props: AppSessionProps) {
  const { app, attach, surface, suggestedText } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const { receive: receivePhone, transferDialog } = usePhoneTransfer(app);
  const { ask, cancel: cancelApproval, dialog: approvalDialog } = useConfirmation();
  useEffect(() => cancelApproval, [app.revision, cancelApproval]);
  useEffect(() => {
    if (props.localOnly) cancelApproval();
  }, [props.localOnly, cancelApproval]);
  const [reload, setReload] = useState(0);
  const hostDocument = useRef<string | undefined>(undefined);
  // Undefined awaits the first SDK document. Null closes the handoff on navigation.
  const panelDocument = useRef<string | null | undefined>(undefined);
  const canSendPanelContext = useCallback(
    () => hostDocument.current !== undefined && panelDocument.current === hostDocument.current,
    [],
  );
  const documentProps = useCallback(() => {
    const current = latest.current;
    return current.updateReply && !canSendPanelContext() ? { ...current, updateReply: undefined } : current;
  }, [canSendPanelContext]);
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
  const activation = props.handoff?.id;
  const takeSelection = useCallback(() => {
    const pending = latest.current.handoff;
    if (latest.current.surface !== "panel" || !canSendPanelContext() ||
        publishedHandoff.current === pending?.id) return {};
    publishedHandoff.current = pending?.id;
    if (!pending) return { handoff: undefined };
    const selection = pending.take();
    return selection ? { handoff: { id: pending.id, ...selection } } : {};
  }, [canSendPanelContext]);
  useEffect(() => {
    if (surface !== "panel" || publishedHandoff.current === activation) return;
    if (activation !== undefined && panelDocument.current === null) {
      // A new selection after navigation must start at the App's panel entry.
      setReload(value => value + 1);
      return;
    }
    const value = takeSelection();
    if ("handoff" in value) send({ type: "host-context", value });
  }, [activation, takeSelection, send, surface]);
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
  const [reviewRequested, setReviewRequested] = useState(false);
  const canReview = canReviewContext(props);
  useEffect(() => {
    if (!canReview) setReviewRequested(false);
    if (hostDocument.current)
      send({ type: "host-context", value: appMethodContext(documentProps()) });
  }, [canReview, !!props.updateReply, documentProps, send, surface]);
  const [registered, setRegistered] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [actionRequests] = useState(() => new BrowserAppActions());
  function attachReference(text: string) {
    const version = actionRequests.documentVersion;
    return attachAppReference(app, attach, text,
      () => version === actionRequests.documentVersion && !!frame.current);
  }

  useEffect(() => {
    panelDocument.current = undefined;
    const dispatcher = createAppRpcDispatcher({
      requestReview: () => setReviewRequested(true),
      current: documentProps,
      documentId: () => hostDocument.current,
      send, ask, receive: receivePhone, reportError: setError,
      handleTool: (method, params, saveExpiresAt) => currentHostTools.current.handle(method, params,
        open => actionRequests.setImageReviewOpen(open), saveExpiresAt),
    });
    let loadedDocument: string | undefined;
    let hasLoadedDocument = false;
    function replaceHostDocument(next?: string) {
      dispatcher.replaceDocument();
      actionRequests.closeDocument();
      cancelApproval();
      if (canSendPanelContext()) latest.current.onPanelReplaced?.();
      panelDocument.current = null;
      setReviewRequested(false);
      setRegistered([]);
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
      const saved = latest.current.surface === "panel" ? latest.current.handoff : undefined;
      // Resolve cove.ready with panel data only after the initial handshake.
      if ((suggestion || saved) && panelDocument.current === undefined) return;
      const includeSuggestion = canSendPanelContext() && (suggestion !== undefined || publishedSuggestion.current !== undefined);
      if (includeSuggestion) publishedSuggestion.current = suggestion;
      publishAppContext({
        frame: frame.current, props: documentProps(), tools: currentHostTools.current,
        speechRoles: speechRoles.current, send, includeSuggestion, selection: takeSelection(),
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
      if (data.type === "host-suspended") {
        clearTimeout(startupTimer);
        replaceHostDocument();
        setStartup("failed");
        setRuntimeIssue("Cove paused this App because it sent too many requests.");
        return;
      }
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
      if (data.type === "chat-dispatched" && typeof data.dispatchId === "string") {
        void browserApps.finishChatDispatch(app, data.dispatchId).catch(() => undefined);
        if (data.rejected) actionRequests.finish(data.id, undefined, "The reviewed selection expired.");
        return;
      }
      if (data.type === "action-result") {
        actionRequests.finish(data.id, data.value, data.error);
        return;
      }
      if (data.type === "request") {
        void dispatcher.dispatch(data);
      }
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
  }, [app.id, app.generation, reload, send, ask, receivePhone, cancelApproval, actionRequests, canSendPanelContext, documentProps, takeSelection]);
  async function invokeAction(
    name: string,
    values: Record<string, unknown>,
    beginDispatch?: () => boolean,
    chatRevision?: number,
    selectionId?: string,
  ): Promise<ActionResult> {
    if (surface === "inline")
      throw new Error("Saved App views cannot run actions");
    const version = actionRequests.documentVersion;
    // Reviewed chat edits must still have the grant and settings the user approved.
    const review = chatRevision === undefined ? {} : { chatRevision };
    // Time origins differ across frames. Compare monotonic timestamps on
    // the same timeline, retaining wall time for clocks paused during sleep.
    const started = Date.now();
    const startedAt = performance.timeOrigin + performance.now();
    const validated = await browserApps.action(app, name, { input: values, ...review });
    const dispatchId = validated?.dispatchId;
    // Start the deadline before the request so a delayed response cannot
    // outlive the service's reservation. The container checks it again.
    const budget = (validated?.windowMs ?? 0) - 100;
    const expires = started + budget;
    const monotonicExpires = startedAt + budget;
    const documentId = hostDocument.current;
    if (version !== actionRequests.documentVersion || !frame.current?.contentWindow ||
      (chatRevision !== undefined && (!dispatchId || !documentId || !selectionId ||
        !(Date.now() < expires && performance.timeOrigin + performance.now() < monotonicExpires))) ||
      (beginDispatch && (latest.current.app.revision !== app.revision || !beginDispatch()))) {
      if (dispatchId) void browserApps.finishChatDispatch(app, dispatchId).catch(() => undefined);
      throw new Error("App changed before action dispatch");
    }
    const id = crypto.randomUUID();
    const result = actionRequests.waitForResult(id);
    send({ type: "invoke", id, name, input: values,
      ...(dispatchId && { dispatchId, expires, monotonicExpires, documentId, selectionId }) });
    const value = await result;
    if (version !== actionRequests.documentVersion)
      throw new Error("App changed before action completion");
    if (chatRevision !== undefined)
      return browserApps.action(app, name, { result: value }, AbortSignal.timeout(10_000));
    return browserApps.action(app, name, { result: value });
  }
  return {
    frame, reload, setReload, approvalDialog, transferDialog, toolsView: hostTools.view,
    startup, runtimeIssue, registered, canSendPanelContext, invokeAction, attachReference, error, setError,
    reviewRequested: reviewRequested && canReview, setReviewRequested,
  };
}
