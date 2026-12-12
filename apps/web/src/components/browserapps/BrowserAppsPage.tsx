import { useConfirmation } from "@/components/ui/use-confirmation";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FrontSelect } from "@/components/ui/front-select";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { FileInput, FilePicker } from "@/components/ui/file-input";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { TextLink } from "@/components/ui/text-link";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { installGrants } from "@/lib/mini-app-grants";
import { AppModelRoles } from "./AppModelRoles";
import { AppIcon } from "./AppIcon";
import {
  appPath,
  miniAppWindowLink,
  readAppRoute,
  subscribeAddress,
  readAppPreferences,
  saveAppPreferences,
  rememberApp,
} from "@/lib/browser-app-workspace";
import { ArrowLeft, ArrowUpRight, ChevronRight, Ellipsis, ExternalLink, FolderOpen, LayoutGrid, MessageSquare, Pin, Plus, Search, Settings2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  browserApps,
  type BrowserApp,
  type ImportPreview,
} from "@/api/browser-apps";
import { useLocalSession } from "@/api/hooks/useSession";
import { request, fetchLocalService } from "@/api/client";
import { BrowserAppFrame } from "./BrowserAppFrame";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogOverlay,
  DialogTitle,
} from "@/components/ui/dialog";
import "./browser-apps.css";

const capabilityLabels: Record<string, string> = {
  "chat.attach": "Add reference text to my Chat draft",
  "ai.generate": "Use Cove's selected AI model",
  "web.readPage": "Read public webpages I approve",
  "files.open": "Read a text file I choose",
  "images.recognize": "Receive a local model’s answer about a PNG I choose",
  "images.generate": "Request a local image and use the PNG I approve",
  "speech.transcribe": "Receive text from a recording I review",
  "speech.record": "Record microphone audio and transcribe it on this Mac",
  "images.extractText": "Receive text I approve from an image or PDF",
  "images.removeBackground": "Receive a transparent PNG I approve",
  "files.save": "Offer text files for me to download",
  "speech.speak": "Read text aloud on this Mac",
};

export function BrowserAppsPage({
  attach,
}: {
  attach: (body: string) => Promise<void>;
}) {
  const session = useLocalSession();
  const client = useQueryClient();
  const [settings, setSettings] = useState(false),
    [preview, setPreview] = useState<ImportPreview>(),
    [cloudEnabled, setCloudEnabled] = useState(false),
    [target, setTarget] = useState(""),
    [name, setName] = useState(""),
    [grants, setGrants] = useState<string[]>([]),
    [error, setError] = useState(""),
    [operationBusy, setBusy] = useState(false),
    [reviewLoading, setReviewLoading] = useState(false);
  const busy = operationBusy || reviewLoading;
  const path = useSyncExternalStore(
    subscribeAddress,
    () => window.location.pathname,
  );
  const route = readAppRoute(path);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function onThisPage() {
    return mounted.current && window.location.pathname === path;
  }
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [preferences, setPreferences] = useState(readAppPreferences);
  const archive = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null);
  const apps = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    enabled: session.status === "success",
  });
  const current = apps.data?.apps.find((app) => app.id === route.id);
  function setCurrent(app?: BrowserApp) {
    // Async completions retain the route of their originating render.
    if (!onThisPage()) return;
    if (app) {
      rememberApp(app.id);
      setPreferences(readAppPreferences());
    }
    navigateWorkspace(app ? appPath(app.id) : "/apps");
  }
  function pin(id: string) {
    const value = readAppPreferences();
    const next = {
      ...value,
      pinned: value.pinned.includes(id)
        ? value.pinned.filter((item) => item !== id)
        : [...value.pinned, id],
    };
    saveAppPreferences(next);
    setPreferences(next);
  }
  const installed = apps.data?.apps ?? [];
  const pinnedCount = installed.filter(app => preferences.pinned.includes(app.id)).length;
  const query = search.trim().toLocaleLowerCase();
  const listed = installed
    .filter(app => !pinnedOnly || preferences.pinned.includes(app.id))
    .filter(app =>
      [app.name, app.manifest.name, app.manifest.description, app.manifest.publisher]
        .some(value => value?.toLocaleLowerCase().includes(query)),
    )
    .sort(
      (a, b) =>
        Number(preferences.pinned.includes(b.id)) -
          Number(preferences.pinned.includes(a.id)) ||
        (preferences.recent.indexOf(a.id) < 0
          ? 100
          : preferences.recent.indexOf(a.id)) -
          (preferences.recent.indexOf(b.id) < 0
            ? 100
            : preferences.recent.indexOf(b.id)) ||
        a.name.localeCompare(b.name),
    );
  const reload = async () => {
    await client.invalidateQueries({ queryKey: ["browser-apps"] });
  };
  function chooseInstallTarget(preview: ImportPreview, copy?: BrowserApp) {
    setTarget(copy?.id ?? "");
    setGrants(installGrants(preview.manifest.capabilities, copy && {
      declared: copy.manifest.capabilities, grants: copy.grants,
    }));
    setCloudEnabled(copy?.manifest.capabilities.includes("ai.generate") ? copy.cloudEnabled : preview.manifest.capabilities.includes("ai.generate"));
  }
  function showImportReview(incoming: ImportPreview) {
    setPreview(incoming);
    chooseInstallTarget(incoming, incoming.matches[0]);
    setName(incoming.manifest.name);
  }
  useEffect(() => {
    const requestedReview = () => new URLSearchParams(window.location.search).get("review");
    const review = requestedReview();
    if (session.status !== "success" || path !== "/apps" || !review) return;
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && window.location.pathname === path && requestedReview() === review;
    setReviewLoading(true);
    setError("");
    void browserApps.importReview(review, controller.signal).then(incoming => {
      if (isCurrent()) showImportReview(incoming);
    }).catch(error => {
      if (isCurrent()) setError(String(error));
    }).finally(() => {
      if (!controller.signal.aborted) setReviewLoading(false);
      if (!isCurrent()) return;
      const address = new URL(window.location.href);
      address.searchParams.delete("review");
      window.history.replaceState(window.history.state, "", address);
    });
    return () => {
      controller.abort();
      setReviewLoading(false);
    };
  }, [path, session.status]);

  async function importFiles(files: FileList | null, isFolder: boolean) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      const preview = await browserApps.preview(files, isFolder);
      if (!onThisPage()) return;
      showImportReview(preview);
    } catch (e) {
      if (onThisPage()) setError(String(e));
    } finally {
      if (mounted.current) setBusy(false);
      if (archive.current) archive.current.value = "";
      if (folder.current) folder.current.value = "";
    }
  }
  async function install() {
    if (!preview) return;
    setBusy(true);
    try {
      const app = await browserApps.install(preview.id, target, name, grants, grants.includes("ai.generate") && cloudEnabled);
      await reload();
      if (!onThisPage()) return;
      setPreview(undefined);
      setCurrent(app);
      setSettings(false);
    } catch (e) {
      if (onThisPage()) setError(String(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  async function saveSettings(app: BrowserApp) {
    setBusy(true);
    try {
      const saved = await browserApps.configure(app);
      await reload();
      if (!onThisPage()) return;
      setCurrent(saved);
      setSettings(false);
    } catch (e) {
      if (onThisPage()) setError(String(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <main className={current ? "browser-apps-page browser-apps-detail" : "browser-apps-page"}>
      <header className="flex min-w-0 shrink-0 items-center gap-1.5 py-1.5">
        <TextLink
          className="inline-flex h-8 shrink-0 items-center gap-1 px-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          href={current ? "/apps" : "/"}
          onClick={event => {
            if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            setSettings(false);
            navigateWorkspace(current ? "/apps" : "/");
          }}
        >
          <ArrowLeft size={14} aria-hidden="true" />{current ? "My apps" : "Cove Chat"}
        </TextLink>
        {current && <>
          <ChevronRight size={13} aria-hidden="true" className="shrink-0 text-muted-foreground/60" />
          <h1 title={current.name} className="min-w-0 truncate text-sm font-semibold">{current.name}</h1>
        </>}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {current && <>
            <Button type="button" size="sm" variant="ghost" aria-label="Use in Chat" title="Use in Chat"
              onClick={() => navigateWorkspace("/?app=" + current.id)}>
              <MessageSquare aria-hidden="true" /><span className="max-sm:sr-only">Use in Chat</span>
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label="App settings" title="App settings"
              aria-pressed={settings} onClick={() => setSettings(!settings)}>
              <Settings2 aria-hidden="true" />
            </Button>
          </>}
          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              <Button type="button" size={current ? "icon-sm" : "sm"} variant={current ? "ghost" : "outline"}
                aria-label={current ? "More app options" : "Import app"} title={current ? "More app options" : undefined}>
                {current ? <Ellipsis aria-hidden="true" /> : <><Plus aria-hidden="true" />Import app</>}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="grid w-56 gap-1 p-1.5">
              {current && <>
                <p className="border-b border-border px-2 py-1.5 text-xs text-muted-foreground">v{current.manifest.version} · Saved on this Mac</p>
                <Button variant="ghost" size="sm" className="justify-start" onClick={() => {
                  setMenuOpen(false);
                  void browserApps.openTab(current).catch(e => setError(String(e)));
                }}><ExternalLink aria-hidden="true" />Open app in new tab</Button>
                {current.enabled && (
                  <Button asChild variant="ghost" size="sm" className="justify-start">
                    <TextLink href={miniAppWindowLink(current.id)} onClick={() => setMenuOpen(false)}>
                      <ArrowUpRight aria-hidden="true" />Open in Mac window
                    </TextLink>
                  </Button>
                )}
                <Button asChild variant="ghost" size="sm" className="justify-start">
                  <TextLink href="/" onClick={event => {
                    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    setMenuOpen(false);
                    navigateWorkspace("/");
                  }}>Cove Chat</TextLink>
                </Button>
              </>}
              <Button variant="ghost" size="sm" className="justify-start" disabled={busy} onClick={() => {
                setMenuOpen(false);
                archive.current?.click();
              }}>Choose .coveapp file</Button>
              <Button variant="ghost" size="sm" className="justify-start" disabled={busy} onClick={() => {
                setMenuOpen(false);
                folder.current?.click();
              }}>Choose app folder</Button>
            </PopoverContent>
          </Popover>
        </div>
      </header>
      <FileInput
        hidden
        ref={archive}
        accept=".coveapp,.zip"
        onChange={(e) => void importFiles(e.target.files, false)}
      />
      <FileInput
        hidden
        ref={folder}
        {...{ webkitdirectory: "" }}
        onChange={(e) => void importFiles(e.target.files, true)}
      />
      {error && <p role="alert">{error}</p>}
      {route.invalid || (route.id && !current) ? (
        <section className="browser-app-empty" role="status">
          <h1>{apps.isPending ? "Opening app…" : "App copy not found"}</h1>
          <p>
            {apps.isError
              ? "Apps could not load. Try again or reopen Cove from the Launcher."
              : "Choose an installed copy from My apps."}
          </p>
          <Button onClick={() => navigateWorkspace("/apps")}>My apps</Button>
        </section>
      ) : current ? (
        <>
          {settings ? (
            <AppSettings
              key={current.id + ":" + current.revision}
              app={current}
              save={saveSettings}
              busy={busy}
              download={(kind) =>
                void browserApps
                  .download(current, kind)
                  .catch((e) => setError(String(e)))
              }
              restored={async () => {
                setCurrent(undefined);
                setSettings(false);
                await reload();
              }}
              recover={async () => {
                try {
                  await browserApps.recover(current);
                  await reload();
                  setCurrent(undefined);
                  setSettings(false);
                } catch (e) {
                  setError(String(e));
                }
              }}
              remove={async () => {
                try {
                  await browserApps.remove(current);
                  setCurrent(undefined);
                  setSettings(false);
                  await reload();
                } catch (e) {
                  setError(String(e));
                }
              }}
            />
          ) : current.enabled ? (
            <BrowserAppFrame
              key={current.id + ":" + current.generation}
              app={current}
              attach={attach}
            />
          ) : (
            <p>This app is disabled. Enable it in App settings.</p>
          )}
        </>
      ) : (
        <>
          <section className="browser-apps-library-header" aria-labelledby="app-library-title">
            <h1 id="app-library-title">My apps</h1>
            <p>Open an app on its own or use it alongside Chat.</p>
            <div className="browser-library-links">
              <Button asChild size="sm" variant="secondary">
                <TextLink href="https://www.hicove.io/apps" target="_blank" rel="noreferrer">
                  Browse app catalog <ArrowUpRight aria-hidden="true" />
                </TextLink>
              </Button>
              <TextLink href="https://www.hicove.io/build" target="_blank" rel="noreferrer">
                Build an app <ArrowUpRight size={14} aria-hidden="true" />
              </TextLink>
            </div>
          </section>
          <section aria-labelledby="installed-apps-title" className="browser-library">
            <div className="browser-library-toolbar">
              <h2 id="installed-apps-title">Installed apps</h2>
              {installed.length > 0 && (
                <label className="browser-library-search">
                  <Search size={16} aria-hidden="true" />
                  <Input type="search" aria-label="Find an installed app" placeholder="Search apps or publishers"
                    value={search} onChange={event => setSearch(event.target.value)} />
                </label>
              )}
            </div>
            {installed.length > 0 && (
              <div className="browser-library-filters" role="group" aria-label="Filter installed apps">
                <Button size="sm" variant="ghost" aria-pressed={!pinnedOnly} onClick={() => setPinnedOnly(false)}>
                  <LayoutGrid aria-hidden="true" /> All apps <span>{installed.length}</span>
                </Button>
                <Button size="sm" variant="ghost" aria-pressed={pinnedOnly} onClick={() => setPinnedOnly(true)}>
                  <Pin aria-hidden="true" /> Pinned <span>{pinnedCount}</span>
                </Button>
              </div>
            )}
            <div className="browser-app-grid">
            {listed.map((app) => (
              <article key={app.id} className="browser-app-card">
                <div className="browser-library-card-header">
                  <AppIcon app={app} />
                  <div className="min-w-0 flex-1">
                    <h3>
                      <TextLink
                        className="browser-app-open"
                        href={appPath(app.id)}
                        onClick={(event) => {
                          if (
                            event.button ||
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                          )
                            return;
                          event.preventDefault();
                          setCurrent(app);
                          setSettings(!app.enabled);
                        }}
                      >
                        {app.name}
                      </TextLink>
                    </h3>
                    <span className="browser-library-publisher">{app.manifest.publisher}{!app.enabled && " · Disabled"}</span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={"Pin " + app.name}
                    aria-pressed={preferences.pinned.includes(app.id)}
                    onClick={() => pin(app.id)}
                  >
                    <Pin />
                  </Button>
                </div>
                <p>
                  {app.manifest.description}
                </p>
                <div className="browser-library-card-actions">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCurrent(app);
                      setSettings(!app.enabled);
                    }}
                  >
                    {app.enabled ? "Open" : "Manage"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!app.enabled}
                    onClick={() => navigateWorkspace("/?app=" + app.id)}
                  >
                    Use in Chat
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="ml-auto"
                    aria-label={"Open " + app.name + " in new tab"}
                    onClick={() =>
                      void browserApps
                        .openTab(app)
                        .catch((e) => setError(String(e)))
                    }
                  >
                    <ExternalLink />
                  </Button>
                </div>
              </article>
            ))}
            </div>
            {!installed.length && (
              <div className="browser-library-empty">
                <FolderOpen aria-hidden="true" />
                <h3>No installed apps yet</h3>
                <p>Choose a .coveapp file to review its permissions and add it to this Mac.</p>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => archive.current?.click()}>
                  Choose .coveapp file
                </Button>
              </div>
            )}
            {!!installed.length && !listed.length && (
              <div className="browser-library-empty">
                {query ? <Search aria-hidden="true" /> : <Pin aria-hidden="true" />}
                <h3 role="status">{query ? "No matching apps" : "No pinned apps yet"}</h3>
                <p>{query ? "Try another app name or publisher." : "Pin an app from All apps to find it here."}</p>
                <Button size="sm" variant="outline" onClick={() => query ? setSearch("") : setPinnedOnly(false)}>
                  {query ? "Clear search" : "Show all apps"}
                </Button>
              </div>
            )}
          </section>
        </>
      )}
      {preview && (
        <Dialog
          open
          layer="app"
          onClose={() => !busy && setPreview(undefined)}
          className="fixed inset-0 flex items-center justify-center p-4"
        >
          <DialogOverlay />
          <DialogContent className="browser-import-dialog">
            <DialogTitle>
              {preview.matches.length ? "Update your app" : "Install app"}
            </DialogTitle>
            <h2>{preview.manifest.name}</h2>
            <p>{preview.manifest.description}</p>
            <p className="browser-trust">
              Local app · Publisher label: {preview.manifest.publisher} · v
              {preview.manifest.version}
              <br />
              {preview.publisherKey
                ? "Package signature verified. This proves control of a signing key, not the publisher’s identity. Updates must use the same key."
                : "Unverified source. Anyone can use this publisher label, including in an update. Only install packages whose source you trust."}{" "}
              Browser isolation cannot guarantee zero network access or prevent
              an app from freezing a tab.
            </p>
            {preview.matches.length > 0 && (
              <FrontSelect
                label="Where to install"
                value={target}
                onValueChange={next => chooseInstallTarget(preview, preview.matches.find(copy => copy.id === next))}
                options={[
                  ...preview.matches.map(row => ({ value: row.id, label: `Update ${row.name}: ${row.manifest.version} → ${preview.manifest.version}` })),
                  { value: "", label: "Create another copy" },
                ]}
              />
            )}
            {!target && (
              <label>
                App copy name
                <Input
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <h3>Optional access</h3>
            <p>
              Review the access this copy can use. You can change these choices in App settings.
            </p>
            {preview.manifest.capabilities.map((grant) => (
              <label key={grant} className="browser-grant">
                <Checkbox
                  checked={grants.includes(grant)}
                  onCheckedChange={(state) =>
                    setGrants(
                      state === true
                        ? [...grants, grant]
                        : grants.filter((item) => item !== grant),
                    )
                  }
                />
                {capabilityLabels[grant] ?? grant}
              </label>
            ))}
            {grants.includes("ai.generate") && (
              <label className="browser-grant">
                <Checkbox checked={cloudEnabled} onCheckedChange={state => setCloudEnabled(state === true)} />
                Allow external AI after reviewing each prompt
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setPreview(undefined)}
              >
                Cancel
              </Button>
              <Button disabled={busy} onClick={() => void install()}>
                {busy
                  ? "Installing…"
                  : target
                    ? "Back up & update"
                    : "Install app"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </main>
  );
}
function AppSettings({
  app,
  save,
  busy,
  remove,
  recover,
  restored,
  download,
}: {
  app: BrowserApp;
  save: (app: BrowserApp) => void;
  busy: boolean;
  remove: () => void;
  recover: () => void;
  restored: () => Promise<void>;
  download: (kind: "package" | "database") => void;
}) {
  const { ask, dialog } = useConfirmation();
  const [value, setValue] = useState(app);
  const profiles = useQuery({
    queryKey: ["browser-app-providers"],
    queryFn: () =>
      request<{ id: string; name: string; endpoint: string }[]>("/api/models"),
  });
  const models = useQuery({
    queryKey: ["browser-app-models", value.providerId],
    queryFn: () =>
      request<{ models: string[] }>(
        "/api/models/" +
          encodeURIComponent(value.providerId ?? "") +
          "/catalog",
      ),
    enabled: !!value.providerId,
  });
  const tasks = useQuery({
    queryKey: ["browser-app-tasks", app.id],
    queryFn: () =>
      request<{
        tasks: {
          id: string;
          state: string;
          result?: string;
          error?: string;
          pending_save?: boolean;
        }[];
      }>("/api/browser-apps/instances/" + app.id + "/tasks"),
    refetchInterval: 2000,
  });
  const [taskError, setTaskError] = useState("");
  async function recoverTask(operation: string, task: string) {
    try {
      await request("/api/browser-apps/instances/" + app.id + "/tasks", {
        method: "POST",
        body: JSON.stringify({ operation, task }),
      });
      await tasks.refetch();
    } catch (error) {
      setTaskError(String(error));
    }
  }
  return (
    <section className="browser-app-settings">
      {dialog}
      <h2>App settings</h2>
      <label>
        Name
        <Input
          maxLength={120}
          value={value.name}
          onChange={(e) => setValue({ ...value, name: e.target.value })}
        />
      </label>
      <label className="browser-grant">
        <Checkbox
          checked={value.enabled}
          onCheckedChange={(state) => setValue({ ...value, enabled: state === true })}
        />
        Enable this app
      </label>
      {app.manifest.capabilities.map((grant) => (
        <label key={grant} className="browser-grant">
          <Checkbox
            checked={value.grants.includes(grant)}
            onCheckedChange={(state) =>
              setValue({
                ...value,
                grants: state === true
                  ? [...value.grants, grant]
                  : value.grants.filter((item) => item !== grant),
              })
            }
          />
          {capabilityLabels[grant] ?? grant}
        </label>
      ))}
      {value.grants.includes("ai.generate") && (
        <>
          <FrontSelect
            label="Model provider"
            value={value.providerId ?? ""}
            onValueChange={(next) =>
              setValue({ ...value, providerId: next, modelId: "" })
            }
            options={[
              { value: "", label: "Follow Chat (first active model)" },
              ...(profiles.data ?? []).map(profile => ({ value: profile.id, label: `${profile.name} · ${profile.endpoint}` })),
            ]}
          />
          {value.providerId && <FrontSelect
            label="Model"
            value={value.modelId ?? ""}
            onValueChange={(next) => setValue({ ...value, modelId: next })}
            options={[
              { value: "", label: "Choose a model" },
              ...(models.data?.models ?? []).map(model => ({ value: model, label: model })),
            ]}
          />}
          <label className="browser-grant">
            <Checkbox
              checked={value.cloudEnabled}
              onCheckedChange={(state) =>
                setValue({ ...value, cloudEnabled: state === true })
              }
            />
            Allow external/compatible AI after reviewing each prompt
          </label>
        </>
      )}
      {(value.grants.includes("ai.generate") || value.grants.includes("speech.speak")) && (
        <AppModelRoles app={value} providers={profiles.data ?? []}
          change={modelRoles => setValue({...value, modelRoles})} />
      )}
      <Button disabled={busy} onClick={() => save(value)}>
        Save settings
      </Button>
      <hr />
      <h3>Recent AI results</h3>
      <p>
        Closing an app stops observation, not an admitted model request. Saved
        results stay here.
      </p>
      {taskError && <p role="alert">{taskError}</p>}
      {tasks.data?.tasks.map((task) => (
        <Disclosure key={task.id}>
          <DisclosureTrigger>
            {task.state}
            {task.pending_save ? " · Waiting to save" : ""}
          </DisclosureTrigger>
          <DisclosureContent>
            <pre className="whitespace-pre-wrap break-words">
              {task.result ?? task.error ?? "No text result yet."}
            </pre>
            {task.pending_save && (
              <div>
                <Button onClick={() => void recoverTask("retry", task.id)}>
                  Retry saving
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    if (await ask({ title: "Discard unsaved result?", confirmLabel: "Discard result", destructive: true, description: "Discard this unsaved AI result? This cannot be undone." }))
                      void recoverTask("discard", task.id);
                  }}
                >
                  Discard unsaved result
                </Button>
              </div>
            )}
          </DisclosureContent>
        </Disclosure>
      ))}
      <div className="grid gap-2 text-sm">
        Restore an exported database
        <FilePicker label="Restore an exported database" buttonLabel="Choose database"
          accept=".sqlite,.sqlite3,.db"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (
              !file ||
              !(await ask({ title: "Restore database?", confirmLabel: "Restore database", destructive: true, description: "Replace this app copy's data with this exported database? Cove will back up the current data and clear optional permissions. Use the matching app version." }))
            )
              return;
            void fetchLocalService(
              "/api/browser-apps/instances/" + app.id + "/database",
              { method: "POST", body: file },
            )
              .then(async (response) => {
                if (!response.ok)
                  throw new Error(
                    "Database import failed; current data was not accepted as a restore",
                  );
                await restored();
              })
              .catch((error) => setTaskError(String(error)));
          }}
        />
      </div>
      <h3>Keep a copy</h3>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => download("database")}>
          Export database
        </Button>
        <Button variant="outline" onClick={() => download("package")}>
          Export app
        </Button>
        {app.previousReleaseId && (
          <Button variant="outline" onClick={async () => {
            if (await ask({ title: "Recover previous version?", confirmLabel: "Recover previous version", destructive: true, description: "Restore the previous app version and its pre-update data? Current data will be retained as a recovery file." })) recover();
          }}>
            Recover previous version
          </Button>
        )}
        <Button variant="outline" onClick={async () => {
            if (await ask({ title: "Delete app copy?", confirmLabel: "Delete app copy", destructive: true, description: "Delete this app copy, its local database and backups? Export your data first." })) remove();
          }}>
          Delete app copy
        </Button>
      </div>
      <p>
        Updates back up this copy before switching versions. Deleting a copy
        removes its database and local backups.
      </p>
    </section>
  );
}
export function BrowserAppPicker({
  attach,
  close,
}: {
  attach: (text: string) => void | Promise<void>;
  close: () => void;
}) {
  const apps = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
  });
  const [current, setCurrent] = useState<BrowserApp>();
  return (
    <Dialog
      open
      layer="app"
      onClose={close}
      className="fixed inset-0 flex items-center justify-center p-3"
    >
      <DialogOverlay />
      <DialogContent className="browser-picker">
        <header>
          <DialogTitle>{current?.name ?? "Your apps"}</DialogTitle>
          <div>
            {current && (
              <Button variant="ghost" onClick={() => setCurrent(undefined)}>
                All apps
              </Button>
            )}
            <Button variant="ghost" onClick={close}>
              Done
            </Button>
          </div>
        </header>
        {current ? (
          <BrowserAppFrame
            key={current.id}
            app={current}
            actions
            attach={attach}
          />
        ) : (
          <div className="browser-app-grid">
            {apps.data?.apps
              .filter((app) => app.enabled)
              .map((app) => (
                <Button variant="plain" size="none"
                  className="browser-app-card flex-col items-start"
                  key={app.id}
                  onClick={() => setCurrent(app)}
                >
                  <AppIcon app={app} />
                  <h2>{app.name}</h2>
                  <p>{app.manifest.description}</p>
                </Button>
              ))}
            {!apps.data?.apps.length && (
              <p>Install an app from My apps first.</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
