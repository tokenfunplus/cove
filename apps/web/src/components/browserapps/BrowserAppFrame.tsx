import { useState } from "react";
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
  actions = false,
  surface = "page",
  requestExpand, openChromeSetup,
  actionsOpen,
  onActionsClose,
  suggestedText,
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
  actions?: boolean;
  actionsOpen?: boolean;
  onActionsClose?: () => void;
}) {
  const [actionToolsOpen, setActionToolsOpen] = useState(false);
  const hasActions = actions && Boolean(app.manifest.actions?.length);
  const {
    frame, reload, setReload, approvalDialog, transferDialog, toolsView, startup, runtimeIssue,
    registered, invokeAction, attachReference, error, setError,
    reviewRequested, setReviewRequested,
  } = useBrowserAppSession({
    app, attach, surface, suggestedText, snapshot, requestExpand, openPanel, openChromeSetup,
    allowContextReview, handoff, setInlineHeight,
  });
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
        app={app}
        visible={hasActions && (surface !== "panel" || (actionsOpen ?? actionToolsOpen))}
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
