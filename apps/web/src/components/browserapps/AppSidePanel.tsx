import { SearchField } from "@/components/ui/search-field";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Grid2X2,
  MessageSquarePlus,
  Maximize2,
  Minimize2,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { browserApps } from "@/api/browser-apps";
import { useNarrowLayout } from "@/hooks/use-media-query";
import { findApps, readAppPreferences } from "@/lib/browser-app-workspace";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { BrowserAppFrame } from "./BrowserAppFrame";
import { useAppWorkspace } from "./AppWorkspaceContext";
import { AppIcon } from "./AppIcon";
import { useWorkspaceActive } from "@/lib/workspace-active";
import "./browser-apps.css";

export function AppSidePanel({ localOnly }: { localOnly?: boolean } = {}) {
  const workspace = useAppWorkspace()!;
  const active = useWorkspaceActive();
  const panel = workspace.panel;
  const apps = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    enabled: !!panel && active,
  });
  const [search, setSearch] = useState("");
  const { expanded, expand } = workspace;
  const [width, setWidth] = useState(480);
  const [error, setError] = useState("");
  const [actionsFor, setActionsFor] = useState<string>();
  const narrow = useNarrowLayout("(width <= 900px)");
  const heading = useRef<HTMLHeadingElement>(null);
  const current = apps.data?.apps.find((app) => app.id === panel?.id);
  const overlay = expanded || narrow;
  useEffect(() => {
    if (panel) heading.current?.focus();
  }, [!!panel, panel?.id, panel?.activation]);
  if (!panel || !active) return null;
  return (
    <aside
      className={"app-side-panel" + (overlay ? " app-side-panel-expanded" : "")}
      style={overlay ? undefined : { width }}
      aria-label="App workspace"
    >
      {!overlay && (
        <div
          role="separator"
          aria-label="App panel width"
          aria-orientation="vertical"
          tabIndex={0}
          aria-valuemin={320}
          aria-valuemax={800}
          aria-valuenow={width}
          className="app-panel-resize"
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            setWidth((value) =>
              Math.min(
                800,
                Math.max(320, value + (event.key === "ArrowLeft" ? 24 : -24)),
              ),
            );
          }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            setWidth(
              Math.min(
                800,
                Math.max(
                  320,
                  event.currentTarget.parentElement!.getBoundingClientRect()
                    .right - event.clientX,
                ),
              ),
            );
          }}
          onPointerUp={(event) =>
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
        />
      )}
      <header className="app-panel-header">
        <div className="app-panel-identity">
          {current ? (
            <AppIcon app={current} />
          ) : (
            <span className="app-panel-mark">
              <Grid2X2 size={15} />
            </span>
          )}
          <h2 ref={heading} tabIndex={-1} className="app-panel-name">
            {current?.name ?? "Your apps"}
          </h2>
          {panel.id && (
            <Tooltip content="Switch app">
              <Button
                variant="ghost"
                size="icon-sm"
                className="app-panel-switch"
                aria-label="Choose another app"
                onClick={() => workspace.open(panel.attach)}
              >
                <ChevronDown />
              </Button>
            </Tooltip>
          )}
        </div>
        <div className="app-panel-controls">
          {current && (
            <Tooltip content="Review App context">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Review App context"
                onClick={() => workspace.review(true)}
              >
                <MessageSquarePlus />
              </Button>
            </Tooltip>
          )}
          {!!current?.manifest.actions?.length && (
            <Tooltip content="App actions">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="App actions"
                aria-expanded={actionsFor === current.id}
                aria-controls={"app-actions-" + current.id}
                onClick={() =>
                  setActionsFor((value) =>
                    value === current.id ? undefined : current.id,
                  )
                }
              >
                <SlidersHorizontal />
              </Button>
            </Tooltip>
          )}
          {current && (
            <Tooltip content="Open in a new tab">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Open app in new tab"
                onClick={() =>
                  void browserApps
                    .openTab(current)
                    .catch((e) => setError(String(e)))
                }
              >
                <ExternalLink />
              </Button>
            </Tooltip>
          )}
          {!narrow && (
            <Tooltip content={expanded ? "Restore panel" : "Expand"}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={expanded ? "Restore app panel" : "Expand app panel"}
                onClick={() => expand(!expanded)}
              >
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </Button>
            </Tooltip>
          )}
          <span className="app-panel-control-divider" aria-hidden="true" />
          <Tooltip content="Close app">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close app panel"
              onClick={() => {
                workspace.close();
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLTextAreaElement>("textarea")
                    ?.focus(),
                );
              }}
            >
              <X />
            </Button>
          </Tooltip>
        </div>
      </header>
      {error && (
        <p role="alert" className="p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {apps.isPending ? (
        <p role="status" className="p-4">
          Opening apps…
        </p>
      ) : apps.isError && !apps.data ? (
        <div role="alert" className="p-4">
          <p>Apps could not load.</p>
          <Button onClick={() => void apps.refetch()}>Try again</Button>
        </div>
      ) : panel.id ? (
        current?.enabled ? (
          <BrowserAppFrame
            key={current.id + ":" + current.generation + ":" + (panel.handoff ? panel.activation : "manual")}
            app={current}
            surface="panel"
            localOnly={localOnly || panel.handoff?.localOnly}
            allowContextReview
            handoff={
              apps.data?.enabled &&
              panel.saved?.instance === current.id &&
              panel.saved.release === current.releaseId &&
              panel.saved.generation === current.generation &&
              (!apps.isError || panel.saved.delivered)
                ? { id: panel.activation, take: panel.saved.take }
                : undefined
            }
            attach={panel.attach}
            suggestedText={apps.data?.enabled && !apps.isError && current.manifest.views?.accepts?.includes("text/plain") &&
              panel.handoff?.instanceId === current.id && panel.handoff.releaseId === current.releaseId &&
              (panel.handoff.generation === undefined || panel.handoff.generation === current.generation) &&
              (panel.handoff.revision === undefined || panel.handoff.revision === current.revision)
                ? panel.handoff.source : undefined}
            actions
            contextOpen={panel.review}
            onContextClose={() => workspace.review(false)}
            actionsOpen={actionsFor === current.id}
            onActionsClose={() => setActionsFor(undefined)}
            requestExpand={() => expand(true)}
          />
        ) : (
          <p role="status" className="p-4">
            This app copy is unavailable or disabled. Choose another app or
            manage it in My apps.
          </p>
        )
      ) : (
        <div className="app-panel-library">
          <div className="app-panel-library-intro">
            <h3>A little room for your apps.</h3>
            <p>Open a workspace beside your conversation.</p>
          </div>
          <div className="app-panel-search">
            <Search size={16} aria-hidden="true" />
            <SearchField label="Find an app" className="h-8 border-0 bg-transparent pl-0 focus-visible:ring-0"
              placeholder="Search your apps…"
              value={search}
              onValueChange={setSearch}
            />
          </div>
          <p className="app-panel-section-label">YOUR APPS</p>
          <div className="grid gap-1">
            {findApps(
              apps.data?.apps ?? [],
              search,
              readAppPreferences().recent,
            ).map((app) => (
              <Button variant="plain" size="none"
                key={app.id}
                type="button"
                className="app-picker-row"
                onClick={() => workspace.select(app.id)}
              >
                <AppIcon app={app} />
                <span className="min-w-0">
                  <b className="block truncate">{app.name}</b>
                  <small className="line-clamp-1 text-muted-foreground">
                    {app.manifest.description}
                  </small>
                </span>
                <ChevronRight
                  size={15}
                  className="app-panel-row-arrow"
                  aria-hidden="true"
                />
              </Button>
            ))}
            {!findApps(apps.data?.apps ?? [], search).length && (
              <p className="py-4 text-sm text-muted-foreground">
                {search
                  ? "No matching apps."
                  : "Import an app in My apps to get started."}
              </p>
            )}
          </div>
          <p className="app-panel-library-note">
            Choose what to share. App data enters Chat only when you add it.
          </p>
        </div>
      )}
    </aside>
  );
}
