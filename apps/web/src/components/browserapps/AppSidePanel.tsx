import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, Maximize2, Minimize2, X } from "lucide-react";
import { browserApps } from "@/api/browser-apps";
import { useNarrowLayout } from "@/hooks/use-media-query";
import { findApps, readAppPreferences } from "@/lib/browser-app-workspace";
import { Button } from "@/components/ui/button";
import { BrowserAppFrame } from "./BrowserAppFrame";
import { useAppWorkspace } from "./AppWorkspaceContext";
import { AppIcon } from "./AppIcon";
import { useWorkspaceActive } from "@/lib/workspace-active";
import "./browser-apps.css";

export function AppSidePanel() {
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
        <div className="flex min-w-0 items-center gap-2">
          {panel.id && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Choose another app"
              onClick={() => workspace.open(panel.attach)}
            >
              <ArrowLeft />
            </Button>
          )}
          <h2
            ref={heading}
            tabIndex={-1}
            className="truncate font-semibold outline-none"
          >
            {current?.name ?? "Your apps"}
          </h2>
        </div>
        <div className="flex shrink-0 gap-1">
          {current && (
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
          )}
          {!narrow && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={expanded ? "Restore app panel" : "Expand app panel"}
              onClick={() => expand(!expanded)}
            >
              {expanded ? <Minimize2 /> : <Maximize2 />}
            </Button>
          )}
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
            key={current.id + ":" + current.generation}
            app={current}
            surface="panel"
            attach={panel.attach}
            actions
            requestExpand={() => expand(true)}
          />
        ) : (
          <p role="status" className="p-4">
            This app copy is unavailable or disabled. Choose another app or
            manage it in My apps.
          </p>
        )
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <label className="grid gap-2 text-sm">
            Find an app
            <input
              className="rounded-lg border border-border bg-background p-2"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <p className="my-3 text-xs text-muted-foreground">
            Open an app, then choose what to add to this chat. Opening it does
            not share its data with a model.
          </p>
          <div className="grid gap-2">
            {findApps(
              apps.data?.apps ?? [],
              search,
              readAppPreferences().recent,
            ).map((app) => (
              <button
                key={app.id}
                type="button"
                className="app-picker-row"
                onClick={() => workspace.select(app.id)}
              >
                <AppIcon app={app} />
                <span className="min-w-0">
                  <b className="block truncate">{app.name}</b>
                  <small className="line-clamp-2 text-muted-foreground">
                    {app.manifest.description}
                  </small>
                </span>
              </button>
            ))}
            {!findApps(apps.data?.apps ?? [], search).length && (
              <p className="py-4 text-sm text-muted-foreground">
                {search
                  ? "No matching apps."
                  : "Import an app in My apps to get started."}
              </p>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
