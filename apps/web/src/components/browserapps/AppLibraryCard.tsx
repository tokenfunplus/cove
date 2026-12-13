import { useState, type DragEvent } from "react";
import { AppWindow, ArrowDown, ArrowUp, Database, Ellipsis, ExternalLink, Folder, MessageSquare, Pencil, Pin, PinOff, Settings2 } from "lucide-react";
import { browserApps, type AppUpdate, type BrowserApp, type LibraryStatus } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TextLink } from "@/components/ui/text-link";
import { appPath, miniAppWindowLink } from "@/lib/browser-app-workspace";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { AppIcon } from "./AppIcon";

export type CardAction = "rename" | "storage" | "group" | "updates";

export function AppLibraryCard({ app, pinned, group, status, update, updateFailed, pin, open, remember, show, error, move, dragStart, dragOver, dragEnd, drop, target }: {
  app: BrowserApp;
  pinned: boolean;
  group?: string;
  status?: LibraryStatus;
  update?: AppUpdate;
  updateFailed: boolean;
  pin: () => void;
  open: (settings?: boolean) => void;
  remember: () => void;
  show: (action: CardAction) => void;
  error: (error: string) => void;
  move?: { earlier?: () => void; later?: () => void };
  dragStart: (event: DragEvent) => void;
  dragOver: (event: DragEvent) => void;
  dragEnd: () => void;
  drop: (event: DragEvent) => void;
  target: boolean;
}) {
  const [menu, setMenu] = useState(false);
  function act(fn: () => void) {
    setMenu(false);
    fn();
  }
  const failed = updateFailed || (status?.failed && status.pendingUpgrade);
  const waitingToSave = (status?.waiting ?? 0) > 0;
  const attention = failed ? "Update failed"
    : status?.failed ? "Needs attention" : status?.pendingUpgrade ? "Check update" : "";
  const running = status?.background ? status.background + (status.background === 1 ? " task" : " tasks") : status?.running ? "Running" : "";
  const available = update && update.from === app.manifest.version;
  return (
    <article className="browser-app-card" data-target={target || undefined}
      draggable={!!move} onDragStart={dragStart} onDragOver={dragOver} onDragEnd={dragEnd} onDrop={drop}>
      <div className="browser-library-card-header">
        <AppIcon app={app} />
        <div className="min-w-0 flex-1">
          <h3>
            <TextLink className="browser-app-open" href={appPath(app.id)} title={app.name} draggable={false}
              onClick={event => {
                if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                open();
              }}>
              {app.name}
            </TextLink>
          </h3>
          <div className="browser-library-publisher">
            <span className="truncate">{app.manifest.publisher}{!app.enabled && " · Disabled"}</span>
            {group && <span className="truncate" title={group}>· {group}</span>}
          </div>
        </div>
        <Button size="icon-sm" variant="ghost" className="browser-library-pin" aria-pressed={pinned}
          aria-label={"Keep " + app.name + " pinned"} title={pinned ? "Unpin" : "Pin"} onClick={pin}>
          <Pin aria-hidden="true" fill={pinned ? "currentColor" : "none"} />
        </Button>
        <Popover open={menu} onOpenChange={setMenu}>
          <PopoverTrigger asChild>
            <Button size="icon-sm" variant="ghost" className="relative z-10 text-muted-foreground" aria-label={"Options for " + app.name}>
              <Ellipsis aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="grid w-56 gap-0.5 p-1.5 [&_button]:justify-start">
            <p className="truncate border-b border-border px-2 py-1.5 text-xs text-muted-foreground">v{app.manifest.version}{group && " · " + group}</p>
            <Button size="sm" variant="ghost" onClick={() => act(() => open(true))}><Settings2 />Manage</Button>
            <Button size="sm" variant="ghost" onClick={() => act(() => show("rename"))}><Pencil />Rename</Button>
            <Button size="sm" variant="ghost" onClick={() => act(pin)} aria-label={(pinned ? "Unpin " : "Pin ") + app.name}>
              {pinned ? <PinOff /> : <Pin />}{pinned ? "Unpin" : "Pin"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => act(() => show("group"))}><Folder />Move to group</Button>
            <Button size="sm" variant="ghost" onClick={() => act(() => show("storage"))}><Database />Storage and backups</Button>
            <Button size="sm" variant="ghost" onClick={() => act(() => {
              void browserApps.openTab(app).then(remember).catch(e => error(String(e)));
            })}><ExternalLink />Open in new tab</Button>
            {move && <div className="flex border-t border-border pt-1">
              <Button size="sm" variant="ghost" disabled={!move.earlier} onClick={() => move.earlier && act(move.earlier)}><ArrowUp />Earlier</Button>
              <Button size="sm" variant="ghost" disabled={!move.later} onClick={() => move.later && act(move.later)}><ArrowDown />Later</Button>
            </div>}
          </PopoverContent>
        </Popover>
      </div>
      <p title={app.manifest.description}>{app.manifest.description}</p>
      {(status?.approval || waitingToSave || attention || running || available) && <div className="browser-library-badges">
        {status?.approval && (
          <Popover>
            <PopoverTrigger asChild><Button size="sm" variant="ghost" className="text-primary">Waiting for approval</Button></PopoverTrigger>
            <PopoverContent className="text-sm">Return to the tab or Mac window that requested approval to review it.</PopoverContent>
          </Popover>
        )}
        {waitingToSave && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => open(true)}>Waiting to save</Button>}
        {attention && <Button size="sm" variant="ghost" className="text-destructive"
          onClick={() => failed && app.previousReleaseId ? show("storage") : open(failed)}>{attention}</Button>}
        {running && <Button size="sm" variant="ghost" onClick={() => open(!!status?.background)}>{running}</Button>}
        {available && <Button size="sm" variant="ghost" className="text-primary" onClick={() => show("updates")}>Update to v{update.version}</Button>}
      </div>}
      <div className="browser-library-card-actions">
        {app.enabled ? (
          <Button asChild size="sm" variant="ghost" className="text-primary">
            <TextLink href={miniAppWindowLink(app.id)} draggable={false} onClick={remember} title="Mac window">
              <AppWindow aria-hidden="true" />Mac window
            </TextLink>
          </Button>
        ) : (
          <Button size="sm" variant="ghost" title="Manage" onClick={() => open(true)}><Settings2 />Manage</Button>
        )}
        <Button size="sm" variant="ghost" title="Use in Chat" disabled={!app.enabled} onClick={() => {
          remember();
          navigateWorkspace("/?app=" + app.id);
        }}><MessageSquare aria-hidden="true" />Use in Chat</Button>
      </div>
    </article>
  );
}
