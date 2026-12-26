import { isReplyReference } from "@/hooks/chat/use-attachment-draft";
import { SavedVisualRecord } from "./SavedVisualRecord";
import { AppReferenceRecord } from "./AppReferenceRecord";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AppReference } from "@cove/api-contract";
import { getAttachmentSnapshot } from "@/api/generations";
import { browserApps } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import {
  Disclosure,
  DisclosureContent,
  DisclosureTrigger,
} from "@/components/ui/disclosure";
import { BrowserAppFrame } from "./BrowserAppFrame";
import { useAppDraftScope, useAppWorkspace } from "./AppWorkspaceContext";
import "./browser-apps.css";

type SavedReference = AppReference & { savedSource?: { batchId: string; documentId: string; selectionCandidate?: boolean } };

export function BrowserAppReplyViews({
  references,
}: {
  references: SavedReference[];
}) {
  return (
    <div className="my-4 space-y-3" aria-label="Saved App references">
      {references.map((reference, index) => (
        <SavedReferenceView
          key={reference.instance + ":" + reference.capturedAt + ":" + index}
          reference={reference}
        />
      ))}
    </div>
  );
}

// Only mounted answers need the local App result and its inline images.
// A comparison shares one read across all visible copies of the same reference.
function SavedReferenceView({ reference }: { reference: SavedReference }) {
  const source = reference.savedSource;
  const query = useQuery({
    queryKey: ["app-reference", source?.batchId, source?.documentId],
    enabled: !!source,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!source) throw new Error("Missing App source");
      const doc = await getAttachmentSnapshot(source.batchId, source.documentId, signal);
      const app = doc.app_context;
      if (!app || app.instance !== reference.instance || app.release !== reference.release)
        throw new Error("App reference unavailable");
      return app;
    },
  });
  if (!source) return <ReplyView reference={reference} />;
  if (query.data && source.selectionCandidate && isReplyReference(query.data)) return null;
  if (query.data) return <ReplyView reference={query.data} />;
  if (query.isError) return <p role="alert">Saved App view unavailable.{" "}
    <Button size="xs" variant="outline" onClick={() => void query.refetch()}>Retry</Button>
  </p>;
  return <p role="status">Loading saved App view…</p>;
}

function ReplyView({ reference }: { reference: AppReference }) {
  const [active, setActive] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [height, setHeight] = useState(360);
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
  const items = reference.result.items ?? [];
  const compact = items.length <= 3 && items.every((item) => item.detail && !item.thumbnail);
  function open(text?: string, includeSelection = true) {
    if (!current || !workspace || !bind) return;
    workspace.open(
      bind(),
      current.id,
      false,
      canRender && includeSelection
        ? {
            instance: reference.instance,
            release: reference.release,
            generation: current.generation,
            snapshot: reference.result,
            text,
          }
        : undefined,
    );
  }
  if (
    (!active || !canRender) &&
    reference.result.items?.some((item) => item.previews?.length)
  ) {
    return (
      <SavedVisualRecord
        reference={reference}
        onOpen={canRender ? () => setActive(true) : undefined}
        onPanel={current && bind && workspace ? () => open() : undefined}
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
        <div className="flex flex-wrap gap-1">
          {canRender && (
            <Button
              variant={active ? "outline" : "default"}
              size="xs"
              aria-expanded={active}
              onClick={() => {
                setExpanded(false);
                setActive((value) => !value);
              }}
            >
              {active ? "Close interactive view" : "Open interactive view"}
            </Button>
          )}
          {current && bind && workspace && (
            <Button variant="ghost" size="xs" onClick={() => open()}>
              {active && canRender
                ? "Open saved selection"
                : "Open beside Chat"}
            </Button>
          )}
        </div>
      </header>
      {active && canRender && current ? (
        <div style={{ height: expanded ? 600 : height }}>
          <BrowserAppFrame
            key={current.id + ":" + current.generation}
            app={current}
            surface="inline"
            snapshot={reference}
            attach={() => {
              throw new Error("Open the App panel to add a new reference");
            }}
            requestExpand={() => setExpanded((value) => !value)}
            openPanel={workspace && bind ? (text) => open(text, text !== undefined) : undefined}
            setInlineHeight={setHeight}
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
          <div className={compact ? "app-saved-items" : "space-y-3"}>
            {items.map((item, index) => (
              <div
                key={index}
                className="min-w-0 space-y-1 [overflow-wrap:anywhere]"
              >
                {item.detail && !item.thumbnail ? (
                  <>
                    <div className="text-sm font-medium">{item.label}</div>
                    <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground tabular-nums">
                      <strong className="block text-base font-semibold text-foreground">
                        {item.detail.split("\n", 1)[0]}
                      </strong>
                      {item.detail.split("\n").slice(1).join("\n")}
                    </p>
                    <Disclosure className="text-xs text-muted-foreground">
                      <DisclosureTrigger className="cursor-pointer py-1 hover:text-foreground">
                        View saved data
                      </DisclosureTrigger>
                      <DisclosureContent className="whitespace-pre-wrap py-2">
                        {item.content}
                      </DisclosureContent>
                    </Disclosure>
                  </>
                ) : (
                  <AppReferenceRecord item={item} showDetail />
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {((current && !sameRelease) || (!current && apps.isSuccess)) && (
        <footer className="border-t px-4 py-2 text-xs text-muted-foreground">
          {current
            ? "This app has changed. The original context is preserved above."
            : "This app is unavailable. The saved context is still readable."}
        </footer>
      )}
    </section>
  );
}
