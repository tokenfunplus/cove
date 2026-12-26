import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Check, FolderOpen, LayoutGrid, List, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { appListKey, visualStorage } from "@/api/visual-storage";
import { workspaceStyles } from "@/styles/workspace";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TextLink } from "@/components/ui/text-link";
import { useConfirmation } from "@/components/ui/use-confirmation";
import { libraryKey, moveApp, orderedApps, readLayout, type LibraryLayout, type LibraryView } from "@/lib/app-library";
import { readAppPreferences, rememberApp, saveAppPreferences } from "@/lib/browser-app-workspace";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { AppLibraryCard, type CardAction } from "./AppLibraryCard";
import { AppStorage } from "./AppStorage";
import { LibraryNavigation } from "./LibraryNavigation";
import { LibraryUpdates } from "./LibraryUpdates";
import { useLibraryInput } from "./useLibraryInput";
import "./app-library.css";

const VisualApps = lazy(() => import("../studio/VisualApps"));

type Panel = { kind: CardAction | "groups"; id?: string };
const titles = { rename: "Rename app", storage: "Storage and backups", updates: "App updates", groups: "Manage groups", group: "Move to group" };
const hour = 60 * 60 * 1000;

export function AppLibrary({ backLink, importMenu, installed, busy, view, setView, searchText, setSearchText, open, choose, drop, error, reload, failed }: {
  backLink: ReactNode;
  importMenu: ReactNode;
  installed: BrowserApp[];
  busy: boolean;
  view: LibraryView;
  setView: (view: LibraryView) => void;
  searchText: string;
  setSearchText: (text: string) => void;
  open: (app: BrowserApp, settings: boolean) => void;
  choose: () => void;
  drop: (file: File) => void;
  error: (message: string) => void;
  reload: () => Promise<void>;
  failed: Record<string, string>;
}) {
  const active = useWorkspaceActive();
  const results = useRef<HTMLDivElement>(null);
  const [prefs, setPrefs] = useState(readAppPreferences);
  const [layout, setLayout] = useState(readLayout);
  const [panel, setPanel] = useState<Panel>();
  const [name, setName] = useState("");
  const [edit, setEdit] = useState("");
  const [issue, setIssue] = useState("");
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState("");
  const [target, setTarget] = useState("");
  const { ask, dialog } = useConfirmation();
  const { search, grid, draggingFile } = useLibraryInput(drop, () => error("Drop one .coveapp file to review it."), busy || !!panel);
  const enabled = active && installed.length > 0;
  const status = useQuery({
    queryKey: ["browser-apps", "status"], queryFn: browserApps.status, enabled, refetchInterval: 5000, retry: false,
  });
  const updates = useQuery({
    queryKey: ["browser-app-updates", installed.map(app => app.id + ":" + app.releaseId).sort()],
    queryFn: browserApps.updates, enabled: enabled && layout.automatic,
    staleTime: hour, gcTime: hour, refetchInterval: hour, retry: false,
  });
  useEffect(() => {
    const refresh = () => { setPrefs(readAppPreferences()); setLayout(readLayout()); };
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  function save(patch: Partial<LibraryLayout>) {
    const next = { ...layout, ...patch };
    setLayout(next);
    try { localStorage.setItem(libraryKey, JSON.stringify(next)); }
    catch { error("Library preferences could not be saved on this device."); }
  }
  const all = orderedApps(installed, prefs, layout, "all");
  const selected = installed.find(app => app.id === panel?.id);
  const query = searchText.trim().toLocaleLowerCase();
  const current = typeof view === "object" && !layout.groups.includes(view.group) ? "all" : view;
  const visuals = useQuery({
    queryKey: appListKey, queryFn: ({ signal }) => visualStorage.list(signal), enabled: active, retry: false, gcTime: 0,
  });
  const saved = (visuals.data ?? []).filter(item => !installed.length || item.title.toLowerCase().includes(query));
  const savedApps = <Suspense fallback={null}><VisualApps list={visuals} items={saved} /></Suspense>;
  const matches = query ? all.filter(app =>
    [app.name, app.manifest.name, app.manifest.description, app.manifest.publisher, layout.membership[app.id]]
      .some(value => value?.toLocaleLowerCase().includes(query)),
  ) : all;
  const groupCounts = new Map(layout.groups.map(group => [group, 0]));
  for (const app of matches) {
    const group = layout.membership[app.id];
    if (group) groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1);
  }
  const counts = {
    updates: installed.filter(app => updates.data?.[app.id]?.from === app.manifest.version).length,
    all: matches.length + saved.length,
    pinned: matches.filter(app => prefs.pinned.includes(app.id)).length,
    recent: matches.filter(app => prefs.recent.includes(app.id)).length,
  };
  const listed = current === "all" ? matches : orderedApps(matches, prefs, layout, current);
  const display = layout.display ?? "grid";
  useLayoutEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [current, query, display]);
  const resultCount = listed.length + (current === "all" ? saved.length : 0);
  const summary = query ? resultCount + (resultCount === 1 ? " matching app" : " matching apps")
    : current === "all" ? installed.length + " installed on this Mac"
    : listed.length + (listed.length === 1 ? " app" : " apps");
  function clearSearch() {
    setSearchText("");
    search.current?.focus();
  }
  function pin(id: string) {
    const value = readAppPreferences();
    const pinned = value.pinned.includes(id);
    const next = { ...value, pinned: pinned ? value.pinned.filter(item => item !== id) : [id, ...value.pinned] };
    saveAppPreferences(next);
    setPrefs(next);
    if (!pinned && layout.order.length) save({ order: [id, ...layout.order.filter(item => item !== id)] });
  }
  function reorder(from: string, to: string) {
    const order = moveApp(all, listed, from, to);
    if (order) save({ order });
    setDrag("");
    setTarget("");
  }
  function show(kind: Panel["kind"], app?: BrowserApp) {
    setIssue("");
    setEdit("");
    setName(kind === "rename" && app ? app.name : "");
    setPanel({ kind, id: app?.id });
  }
  function moveTo(group: string, groups = layout.groups) {
    if (!selected) return;
    const membership = { ...layout.membership };
    if (group) membership[selected.id] = group;
    else delete membership[selected.id];
    save({ membership, groups });
    setPanel(undefined);
  }
  function changeGroup(from: string, to: string) {
    const groups = layout.groups.map(group => group === from ? to : group).filter(Boolean);
    const membership = Object.fromEntries(Object.entries(layout.membership)
      .map(([id, group]) => [id, group === from ? to : group]).filter(([, group]) => group));
    save({ groups, membership });
    if (typeof current === "object" && current.group === from) setView(to ? { group: to } : "all");
    setName("");
    setEdit("");
    setIssue("");
  }
  async function submit() {
    const value = name.trim();
    if (!value || saving) return;
    if (panel?.kind === "rename" && selected) {
      setSaving(true);
      try {
        await browserApps.configure({ ...selected, name: value });
        await reload();
        setPanel(undefined);
      } catch (e) { setIssue(String(e)); }
      finally { setSaving(false); }
      return;
    }
    if (layout.groups.some(group => group !== edit && group.toLocaleLowerCase() === value.toLocaleLowerCase())) {
      setIssue("Choose a different group name.");
      return;
    }
    if (edit) changeGroup(edit, value);
    else if (selected) moveTo(value, [...layout.groups, value]);
    else {
      save({ groups: [...layout.groups, value] });
      setName("");
      setIssue("");
    }
  }
  const emptyTitle = query ? "No matching apps" : current === "pinned" ? "No pinned apps yet"
    : current === "recent" ? "No recent apps yet" : "No apps in this group";
  return (
    <>
      {draggingFile && <div className="pointer-events-none fixed inset-4 z-50 flex items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-primary bg-card/95 text-lg font-semibold text-primary" role="status">
        <Upload />Drop a .coveapp file to review
      </div>}
      {!installed.length ? (
        <>
          <section className="browser-apps-library-header">
            <h1 className={workspaceStyles.pageTitle}>My apps</h1>
            <p>Open an app on its own or use it alongside Chat.</p>
            <div className="browser-library-links">
              <Button asChild size="sm" variant="secondary">
                <TextLink href="https://www.hicove.io/apps" target="_blank" rel="noreferrer">Browse app catalog <ArrowUpRight /></TextLink>
              </Button>
              <TextLink href="https://www.hicove.io/build" target="_blank" rel="noreferrer">Build an app <ArrowUpRight size={14} /></TextLink>
            </div>
          </section>
          {savedApps}
          <div className="browser-library-empty">
            <FolderOpen aria-hidden="true" />
            <h3>{saved.length ? "Import a packaged app" : "No installed apps yet"}</h3>
            <p>Drop a .coveapp file here or choose one to review its permissions.</p>
            <Button size="sm" variant="outline" disabled={busy} onClick={choose}>Choose .coveapp file</Button>
          </div>
        </>
      ) : (
        <section aria-label="Installed apps" className="browser-library">
          {backLink}
          <div className="browser-library-title">
            <h1 className={workspaceStyles.pageTitle}>{typeof current === "object" ? current.group :
              current === "all" ? "My apps" : current === "pinned" ? "Pinned" : "Recent"}</h1>
            <p aria-live="polite">{summary}</p>
          </div>
          <div className="browser-library-search">
            <Search size={16} aria-hidden="true" />
            <Input ref={search} type="text" inputMode="search" role="searchbox" autoComplete="off" aria-label="Find an installed app" aria-keyshortcuts="/" placeholder="Search apps, groups or publishers"
              value={searchText} onChange={event => setSearchText(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Escape" && searchText && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  clearSearch();
                }
              }} />
            {searchText ? (
              <Button variant="ghost" size="icon-xs" aria-label="Clear app search" onClick={clearSearch}><X /></Button>
            ) : <kbd aria-hidden="true">/</kbd>}
          </div>
          <div role="group" aria-label="App layout" className="browser-library-layout">
            {(["grid", "list"] as const).map(mode => {
              const Icon = mode === "grid" ? LayoutGrid : List;
              const label = mode === "grid" ? "Grid view" : "List view";
              return <Button key={mode} variant="ghost" size="icon-sm" title={label} aria-label={label}
                aria-pressed={mode === display} onClick={() => save({ display: mode })}
                className="size-8 rounded-lg aria-pressed:border-border/70 aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs"><Icon /></Button>;
            })}
          </div>
          {importMenu}
          <LibraryNavigation current={current} select={setView} counts={counts} groups={groupCounts}
            manage={() => show("groups")} updates={() => show("updates")} updateError={updates.isError} />
          <div ref={results} className="browser-library-results">
            {current === "all" && savedApps}
            {status.isError && <p className="mb-2 text-xs text-muted-foreground">Live app status is unavailable.</p>}
            <div ref={grid} className="browser-app-grid" data-display={display}>
              {listed.map((app, index) => <AppLibraryCard key={app.id} app={app} group={layout.membership[app.id]}
                clearNote={() => void status.refetch()} status={status.isError ? undefined : status.data?.[app.id]} update={updates.data?.[app.id]} updateFailed={failed[app.id] === app.releaseId}
                pinned={prefs.pinned.includes(app.id)} pin={() => pin(app.id)} open={settings => open(app, !!settings || !app.enabled)}
                remember={() => { rememberApp(app.id); setPrefs(readAppPreferences()); }}
                show={kind => show(kind, app)} error={error} target={target === app.id}
                move={current !== "recent" ? {
                  earlier: index > 0 ? () => reorder(app.id, listed[index - 1].id) : undefined,
                  later: index < listed.length - 1 ? () => reorder(app.id, listed[index + 1].id) : undefined,
                } : undefined}
                dragStart={event => {
                  if (current === "recent") return;
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("application/x-cove-library-app", app.id);
                  setDrag(app.id);
                }}
                dragOver={event => {
                  if (!drag) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setTarget(app.id);
                }}
                dragEnd={() => { setDrag(""); setTarget(""); }}
                drop={event => {
                  if (!drag) return;
                  event.preventDefault();
                  reorder(drag, app.id);
                }}
              />)}
            </div>
            {!listed.length && !(current === "all" && saved.length) && <div className="browser-library-empty">
              <Search aria-hidden="true" />
              <h3 role="status">{emptyTitle}</h3>
              <p>{query && matches.length ? "Matching apps are available outside this view." : query ? "Try another app name, group or publisher." : current === "recent" ? "Open an app to find it here." :
                current === "pinned" ? "Pin an app from All apps to find it here." : "Choose Move to group from an app’s options."}</p>
              <div className="flex flex-wrap justify-center gap-2">
                {query && <Button size="sm" variant="outline" onClick={clearSearch}>Clear search</Button>}
                {current !== "all" && <Button size="sm" variant="outline" onClick={() => setView("all")}>Show all apps</Button>}
              </div>
            </div>}
          </div>
        </section>
      )}
      {dialog}
      {panel && <Dialog open layer="app" onClose={() => !saving && setPanel(undefined)} className="fixed inset-0 flex items-center justify-center p-4">
        <DialogOverlay />
        <DialogContent className={"grid max-h-[85dvh] w-full grid-cols-1 gap-4 overflow-auto rounded-2xl p-5 text-sm " + (panel.kind === "updates" ? "max-w-xl" : "max-w-md")}>
          <div className="flex items-center justify-between">
            <DialogTitle className="text-lg font-semibold">{titles[panel.kind]}</DialogTitle>
            <Button size="icon-sm" variant="ghost" disabled={saving} aria-label="Close" onClick={() => setPanel(undefined)}><X /></Button>
          </div>
          {panel.kind === "updates" && <LibraryUpdates apps={selected ? [selected] : installed} updates={updates.data ?? {}}
            automatic={layout.automatic} change={automatic => save({ automatic })} checking={updates.isFetching}
            retry={() => void updates.refetch()} failed={updates.isError} checked={updates.dataUpdatedAt} />}
          {panel.kind === "storage" && selected && <AppStorage app={selected} restored={async () => { await reload(); setPanel(undefined); }} />}
          {panel.kind === "group" && selected && <>
            <p className="break-words text-muted-foreground">{selected.name}</p>
            <div className="grid gap-1">{["", ...layout.groups].map(group => (
              <Button key={group} variant="ghost" className="justify-start" onClick={() => moveTo(group)}>
                <span className="truncate">{group || "No group"}</span>
                {(layout.membership[selected.id] ?? "") === group && <Check className="ml-auto" />}
              </Button>
            ))}</div>
          </>}
          {panel.kind === "groups" && <div className="grid gap-1">
            {!!layout.order.length && <Button size="sm" variant="outline" onClick={() => save({ order: [] })}>Reset app order</Button>}
            {layout.groups.map(group => <div className="flex items-center gap-1" key={group}>
              <span className="mr-auto truncate">{group}</span>
              <Button variant="ghost" size="icon-sm" aria-label={"Rename " + group} onClick={() => { setEdit(group); setName(group); setIssue(""); }}><Pencil /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={"Delete " + group} onClick={async () => {
                if (await ask({ title: "Delete group?", description: "Remove “" + group + "” from My apps? Its apps and data will be kept.", confirmLabel: "Delete group", destructive: true })) changeGroup(group, "");
              }}><Trash2 /></Button>
            </div>)}
          </div>}
          {["rename", "groups", "group"].includes(panel.kind) && <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void submit(); }}>
            <Input aria-label={panel.kind === "rename" ? "App name" : "Group name"} value={name} maxLength={panel.kind === "rename" ? 120 : 48}
              placeholder={panel.kind === "rename" ? "App name" : "Group name"} onChange={event => { setName(event.target.value); setIssue(""); }} />
            <Button type="submit" disabled={!name.trim() || saving}>{panel.kind === "rename" || edit ? "Save" : <><Plus />New group</>}</Button>
          </form>}
          {issue && <p role="alert">{issue}</p>}
        </DialogContent>
      </Dialog>}
    </>
  );
}
