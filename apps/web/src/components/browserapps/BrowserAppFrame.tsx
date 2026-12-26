import { createPortal } from "react-dom";
import type { ActionResult } from "@/api/browser-apps";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { AppContextReview } from "./AppContextReview";
import { BrowserAppActionPanel } from "./BrowserAppActionPanel";
import type { AppSessionProps } from "./browser-app-context";
import { useBrowserAppSession } from "./useBrowserAppSession";

export { actionInputDefaults } from "./BrowserAppActionPanel";
export { referenceText } from "./browser-app-dispatcher";

export function BrowserAppFrame({
  app,
  attach,
  taskAction,
  reviewedAction,
  actions = false,
  surface = "page",
  requestExpand, openChromeSetup,
  actionsOpen,
  onActionsClose,
  suggestedText, updateReply, onPanelReplaced, localOnly,
  contextOpen = false,
  allowContextReview,
  handoff,
  setInlineHeight,
  onContextClose,
  snapshot,
  openPanel,
}: Omit<AppSessionProps, "surface"> & {
  surface?: AppSessionProps["surface"];
  contextOpen?: boolean;
  onContextClose?: () => void;
  reviewedAction?: {
    name: string;
    chatRevision?: number;
    selectionId?: string;
    start: (invoke: (values: Record<string, string>, current: () => boolean) => Promise<ActionResult>) => void;
    cancel: () => void;
  };
  taskAction?: {
    actions: HTMLDivElement | null;
    name: string;
    values: Record<string, string>;
    confirmed: (result: ActionResult) => void;
    onBusy: (busy: boolean) => void;
    disabled: boolean;
  };
  actions?: boolean;
  actionsOpen?: boolean;
  onActionsClose?: () => void;
}) {
  const [actionToolsOpen, setActionToolsOpen] = useState(false);
  const hasActions = actions && Boolean(app.manifest.actions?.length);
  const {
    frame, reload, setReload, approvalDialog, transferDialog, toolsView, startup, runtimeIssue,
    registered, canSendPanelContext, invokeAction, attachReference, error, setError,
    reviewRequested, setReviewRequested,
  } = useBrowserAppSession({
    app, attach, surface, suggestedText, updateReply, onPanelReplaced, localOnly, snapshot, requestExpand, openPanel, openChromeSetup,
    allowContextReview, handoff, setInlineHeight,
  });
  // A composer confirmation opens the panel. Deliver it only to the first
  // visible SDK document, never to a reloaded or navigated App.
  useEffect(() => {
    if (!reviewedAction) return;
    const { name, start, cancel, chatRevision, selectionId } = reviewedAction;
    if (surface !== "panel" || reload || runtimeIssue || startup === "failed" || document.hidden) {
      cancel();
      return;
    }
    if (startup !== "ready" || !registered.includes(name)) return;
    const visible = () => canSendPanelContext() && !document.hidden && !!frame.current?.getClientRects().length;
    if (!visible()) {
      cancel();
      return;
    }
    start((values, current) => invokeAction(name, values, () => visible() && current(), chatRevision, selectionId));
  }, [reviewedAction, surface, reload, runtimeIssue, startup, registered, canSendPanelContext, frame, invokeAction]);
  const submitted = useRef(false);
  async function confirmTask() {
    if (!taskAction || submitted.current || taskAction.disabled) return;
    submitted.current = true;
    taskAction.onBusy(true);
    setError("");
    try {
      const result = await invokeAction(taskAction.name, taskAction.values);
      taskAction.confirmed(result);
    } catch (reason) {
      setError((reason instanceof Error ? reason.message : "Action did not finish.") +
        " Check the app before trying again. No automatic retry was made.");
      submitted.current = false;
    } finally {
      taskAction.onBusy(false);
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
      {transferDialog}
      {toolsView}
      {taskAction?.actions && surface !== "inline" && createPortal(
        <Button type="button" disabled={taskAction.disabled || !registered.includes(taskAction.name) || submitted.current}
          onClick={(event) => {
            // The review button occupied this position. Its double-click must not confirm.
            if (event.detail <= 1) void confirmTask();
          }}>
          {submitted.current ? "Submitted" : "Confirm in " + app.name}
        </Button>, taskAction.actions
      )}
      {startup === "failed" && (
        <div role="alert" className="p-3 text-sm">
          {!runtimeIssue && "This App did not connect to Cove. Reopen it, or check that it loads /cove-sdk.js from this host."}
          <Button variant="ghost" size="sm" onClick={() => {
            setReload(value => value + 1);
          }}>Reload App</Button>
        </div>
      )}
      {runtimeIssue && <div role="alert" className="p-3 text-sm">{runtimeIssue} Inspect saved data before retrying.</div>}
      {surface !== "inline" && (contextOpen || reviewRequested) && (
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
      {hasActions && surface === "panel" && actionsOpen === undefined && (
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
      <BrowserAppActionPanel
        key={[app.id, app.generation, reload].join(":")}
        app={app}
        visible={hasActions && (actionsOpen ?? (surface !== "panel" || actionToolsOpen))}
        surface={surface}
        registered={registered}
        invokeAction={invokeAction}
        attachReference={attachReference}
        onActionsClose={onActionsClose}
        setError={setError}
      />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
