import { SavedVisualRecord } from "./SavedVisualRecord";
import { InkproofSavedCard, savedInkproofs } from "./InkproofSavedCard";
import { AppReferenceRecord } from "./AppReferenceRecord";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AppReference } from "@cove/api-contract";
import { browserApps } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { BrowserAppFrame } from "./BrowserAppFrame";
import { useAppDraftScope, useAppWorkspace } from "./AppWorkspaceContext";
import "./browser-apps.css";

export function BrowserAppReplyViews({
  references,
}: {
  references: AppReference[];
}) {
  return (
    <div className="my-4 space-y-3" aria-label="Saved App references">
      {references.map((reference, index) => (
        <ReplyView
          key={reference.instance + ":" + reference.capturedAt + ":" + index}
          reference={reference}
        />
      ))}
    </div>
  );
}

function ReplyView({ reference }: { reference: AppReference }) {
  const [active, setActive] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const bind = useAppDraftScope();
  const workspace = useAppWorkspace();
  const apps = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    staleTime: 30_000,
  });
  const current = apps.data?.apps.find(
    (app) => app.id === reference.instance && app.enabled,
  );
  const sameRelease = current?.releaseId === reference.release;
  const canRender = sameRelease && !!current?.manifest.views?.inline;
  function open() {
    if (current && workspace && bind) workspace.open(bind(), current.id);
  }
  if (!active || !canRender) {
    if (reference.result.items?.some(item => item.previews?.length)) {
      return <SavedVisualRecord reference={reference}
        onOpen={canRender ? () => setActive(true) : undefined}
        onPanel={current && bind && workspace ? open : undefined} />;
    }
    const proofs = savedInkproofs(reference);
    if (proofs)
      return (
        <InkproofSavedCard
          reference={reference}
          proofs={proofs}
          onOpen={canRender ? () => setActive(true) : undefined}
          onPanel={current && bind && workspace ? open : undefined}
          status={
            current && !sameRelease
              ? "Saved from an earlier version."
              : !current && apps.isSuccess
                ? "App unavailable · saved proof"
                : undefined
          }
        />
      );
  }
  return (
    <section
      className="overflow-hidden rounded-xl border border-border bg-card"
      aria-label={reference.name + " saved view"}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-sm">
        <div>
          <b>{reference.name}</b>
          <span className="ml-2 text-xs text-muted-foreground">
            Saved context · v{reference.version}
          </span>
        </div>
        <div className="flex gap-2">
          {canRender && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => setActive((value) => !value)}
            >
              {active ? "Close interactive view" : "Open interactive view"}
            </Button>
          )}
          {current && bind && workspace && (
            <Button variant="ghost" size="xs" onClick={open}>
              Open beside Chat
            </Button>
          )}
        </div>
      </header>
      {active && canRender && current ? (
        <div style={{ height: expanded ? 600 : 360 }}>
          <BrowserAppFrame
            key={current.id + ":" + current.generation}
            app={current}
            surface="inline"
            snapshot={reference}
            attach={() => {
              throw new Error("Open the App panel to add a new reference");
            }}
            requestExpand={() => setExpanded((value) => !value)}
            openPanel={open}
          />
        </div>
      ) : (
        <div className="space-y-3 p-4 text-sm">
          {reference.result.text !== undefined && (
            <p className="whitespace-pre-wrap break-words">
              {reference.result.text ||
                "App guide attached; no records selected."}
            </p>
          )}
          {reference.result.items?.length === 0 && <p>No records selected.</p>}
          {reference.result.items?.map((item, index) => (
            <div key={index}>
              <AppReferenceRecord item={item} />
            </div>
          ))}
        </div>
      )}
      <footer className="border-t px-4 py-2 text-xs text-muted-foreground">
        {current && !sameRelease
          ? "This app has changed. The original context is preserved above."
          : !current && apps.isSuccess
            ? "This app is unavailable. The saved context is still readable."
            : "This view uses the saved snapshot. Live data and changes are available in the App panel."}
      </footer>
    </section>
  );
}
