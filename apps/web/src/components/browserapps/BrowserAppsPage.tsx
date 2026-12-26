import { LoadingStatus } from "@/components/ui/loading-status";
import { discardReview, useImportReview } from "./useImportReview";
import { providerCatalogQueryOptions, useProviders } from "@/api/hooks/useProviders";
import { ChromeExtensionSettings } from "@/components/settings/ChromeExtensionSettings";
import { AppLibrary } from "./AppLibrary";
import { RestoreDatabase, useAppStorageActions } from "./AppStorage";
import { useConfirmation } from "@/components/ui/use-confirmation";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FrontSelect } from "@/components/ui/front-select";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { FileInput } from "@/components/ui/file-input";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { TextLink } from "@/components/ui/text-link";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { LibraryView } from "@/lib/app-library";
import { installGrants } from "@/lib/mini-app-grants";
import { AppModelRoles } from "./AppModelRoles";
import { Tooltip } from "@/components/ui/tooltip";
import { AppIcon } from "./AppIcon";
import {
  appPath,
  miniAppWindowLink,
  readAppRoute,
  subscribeAddress,
  rememberApp,
} from "@/lib/browser-app-workspace";
import { AppWindow, ArrowLeft, ArrowUpRight, Globe, Ellipsis, ExternalLink, MessageSquare, Plus, Settings2, SlidersHorizontal } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  browserApps,
  type BrowserApp,
  type ImportPreview,
} from "@/api/browser-apps";
import { useLocalSession } from "@/api/hooks/useSession";
import { request } from "@/api/client";
import { PackageExamples } from "./PackageExamples";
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
  "camera.capture": "Receive up to four still photos per Mac camera session or up to three photos I review on a paired phone",
  "local.orient": "Receive the rotated page image I approve",
  "local.table": "Receive a reviewed table and optional cell text",
  "local.denoise": "Receive a cleaned copy of audio I approve",
  "local.segments": "Receive speech intervals and any transcript I approve",
  "local.cutout": "Receive a selected cutout after review",
  "local.layout": "Receive page regions and any text I approve",
  "local.unwarp": "Receive the flattened page image I approve",
  "local.depth": "Receive a depth map I approve",
  "local.embed": "Receive a visual search vector for an approved image or description",
  "local.rerank": "Rank passages I review on this Mac",
  "files.open": "Read a text file I choose",
  "audio.open": "Read an audio file I choose, including its name and embedded metadata",
  "images.recognize": "Receive a local model’s answer about a PNG I choose",
  "images.generate": "Request a local image and use the PNG I approve",
  "speech.transcribe": "Receive text from a recording I review",
  "speech.record": "Record microphone audio and transcribe it on this Mac",
  "images.extractText": "Receive text I approve from an image or PDF",
  "images.removeBackground": "Receive a transparent PNG I approve",
  "files.save": "Offer text files, WAV audio, photos, PDFs, videos or photo archives for my review before export",
  "speech.speak": "Read text aloud on this Mac",
};

function ChromeSetup({ name, open, setOpen }: { name: string; open: boolean; setOpen: (show: boolean) => void }) {
  return (
    <>
      <Button type="button" size="sm" variant="ghost" aria-label="Connect Chrome"
        title="Connect Chrome" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Globe aria-hidden="true" /><span className="max-sm:sr-only">Connect Chrome</span>
      </Button>
      {open && (
        <Dialog open layer="app" onClose={() => setOpen(false)}
          className="fixed inset-0 flex items-center justify-center p-4">
          <DialogOverlay />
          <DialogContent className="grid max-h-[90dvh] w-full max-w-md gap-4 overflow-auto rounded-2xl bg-background p-6">
            <DialogTitle>Connect Chrome</DialogTitle>
            <ChromeExtensionSettings setup />
            <p className="text-sm wrap-anywhere">In Ask Cove, choose Apps → <strong>{name}</strong>.</p>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Close</Button>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function BrowserAppsPage({
  attach,
}: {
  attach: (body: string, reference?: import("@cove/api-contract").AppReference) => Promise<void>;
}) {
  const session = useLocalSession();
  const client = useQueryClient();
  const [settings, setSettings] = useState(false),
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
  const reviewDialog = useImportReview(path);
  const { preview } = reviewDialog;
  // The service verifies same-version imports and returns the existing copy unchanged.
  const sameVersion = preview?.matches.some(copy =>
    copy.id === target && copy.manifest.version === preview.manifest.version);
  const capabilities = sameVersion ? [] : preview?.manifest.capabilities ?? [];
  const installAction = sameVersion ? "Open app" : target ? "Back up & update" : "Install app";
  const offersAI = capabilities.includes("ai.generate");
  const allGranted = capabilities.every(grant => grants.includes(grant)) && (!offersAI || cloudEnabled);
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
  const [actionsFor, setActionsFor] = useState<string>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [libraryView, setLibraryView] = useState<LibraryView>("all");
  const [librarySearch, setLibrarySearch] = useState("");
  const [failed, setFailed] = useState<Record<string, string>>({});
  const archive = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null);
  const apps = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    enabled: session.status === "success",
  });
  const current = apps.data?.apps.find((app) => app.id === route.id);
  const [setupFor, setSetupFor] = useState<string>();
  const canPair = current?.enabled && (current.chromeSetupAvailable ?? current.manifest.accepts?.some(input =>
    input.type === "cove.browser-selection/1" || input.type === "cove.browser-table/1"
  ));
  useEffect(() => setSetupFor(undefined), [current?.id, current?.generation]);
  function setCurrent(app?: BrowserApp, manage = false) {
    // Async completions retain the route of their originating render.
    if (!onThisPage()) return;
    if (app && !manage) {
      rememberApp(app.id);
    }
    navigateWorkspace(app ? appPath(app.id) : "/apps");
  }
  const installed = apps.data?.apps ?? [];
  const reload = async () => {
    await client.invalidateQueries({ queryKey: ["browser-apps"] });
  };
  function chooseInstallTarget(preview: ImportPreview, copy?: BrowserApp) {
    setError("");
    setTarget(copy?.id ?? "");
    const initial = installGrants(preview.manifest.capabilities, copy && {
      declared: copy.manifest.capabilities, grants: copy.grants,
    });
    setGrants(initial);
    setCloudEnabled(initial.includes("ai.generate") && !!copy?.cloudEnabled);
  }
  function dismissImportReview() {
    if (busy) return;
    reviewDialog.dismiss();
    setError("");
  }
  function showImportReview(incoming: ImportPreview) {
    reviewDialog.show(incoming);
    chooseInstallTarget(incoming, incoming.matches[0]);
    setName(incoming.manifest.name);
  }
  useEffect(() => {
    const requestedReview = () => new URLSearchParams(window.location.search).get("review");
    const review = requestedReview();
    if (session.status !== "success" || path !== "/apps" || !review) return;
    const controller = new AbortController();
    let pending = true;
    const isCurrent = () => !controller.signal.aborted && window.location.pathname === path && requestedReview() === review;
    // Before the dialog takes ownership, the launch URL is the only handle to this review.
    const leave = (event: PageTransitionEvent) => {
      if (event.persisted || !pending) return;
      pending = false;
      controller.abort();
      discardReview(review);
    };
    window.addEventListener("pagehide", leave, { signal: controller.signal });
    setReviewLoading(true);
    setError("");
    void browserApps.importReview(review, controller.signal).then(incoming => {
      if (isCurrent()) {
        pending = false;
        showImportReview(incoming);
      }
    }).catch(error => {
      if (isCurrent()) setError(String(error));
    }).finally(() => {
      window.removeEventListener("pagehide", leave);
      if (!controller.signal.aborted) setReviewLoading(false);
      if (!isCurrent()) return;
      const address = new URL(window.location.href);
      address.searchParams.delete("review");
      window.history.replaceState(window.history.state, "", address);
    });
    return () => {
      controller.abort();
      // Effect replay on the same launch URL still needs this review.
      if (pending && requestedReview() !== review) discardReview(review);
      setReviewLoading(false);
    };
  }, [path, session.status]);

  async function importFiles(files: FileList | File[] | null, isFolder: boolean) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      const preview = await browserApps.preview(files, isFolder);
      if (!onThisPage()) return discardReview(preview.id);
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
    setError("");
    try {
      const app = await reviewDialog.install(target, name, grants, grants.includes("ai.generate") && cloudEnabled);
      if (!app) return;
      await reload();
      if (!onThisPage()) return;
      setFailed(value => ({ ...value, [app.id]: "" }));
      setCurrent(app);
      setSettings(false);
    } catch (e) {
      if (onThisPage()) {
        setError(e instanceof Error ? e.message : "Could not install this app.");
        const copy = preview.matches.find(item => item.id === target);
        if (copy) setFailed(value => ({ ...value, [copy.id]: copy.releaseId }));
      }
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
  const library = !route.id && !route.invalid && installed.length > 0 && apps.isSuccess;
  const backLink = (
    <TextLink
      className="browser-apps-back"
      href={current ? "/apps" : "/"}
      onClick={event => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        setSettings(false);
        navigateWorkspace(current ? "/apps" : "/");
      }}
    >
      <ArrowLeft size={16} aria-hidden="true" />
      <span className={current ? "max-[480px]:sr-only" : undefined}>{current ? "My apps" : "Cove Chat"}</span>
    </TextLink>
  );
  const options = (
    <Popover open={menuOpen} onOpenChange={setMenuOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size={current ? "icon-sm" : "sm"} variant={current ? "ghost" : "default"}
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
        {!current && !!installed.length && <Button asChild variant="ghost" size="sm" className="justify-start">
          <TextLink href="https://www.hicove.io/build" target="_blank" rel="noreferrer">Build an app <ArrowUpRight /></TextLink>
        </Button>}
      </PopoverContent>
    </Popover>
  );
  return (
    <main className={"browser-apps-page" + (current ? " browser-apps-detail" : library ? " browser-apps-collection" : "")}>
      {!library && <header className="browser-apps-bar">
        {backLink}
        {current && <>
          <span className="mx-1 h-4 w-px shrink-0 bg-border-strong" aria-hidden="true" />
          <AppIcon app={current} />
          <h1 title={current.name} className="min-w-0 truncate text-sm font-semibold">{current.name}</h1>
        </>}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {current && <>
            {current.enabled && !settings && !!current.manifest.actions?.length && (
              <Button type="button" size="icon-sm" variant="ghost" aria-label="App actions" title="App actions"
                aria-expanded={actionsFor === current.id}
                onClick={() => setActionsFor(value => value === current.id ? undefined : current.id)}>
                <SlidersHorizontal aria-hidden="true" />
              </Button>
            )}
            {canPair && <ChromeSetup key={current.id} name={current.name} open={setupFor === current.id}
              setOpen={show => setSetupFor(show ? current.id : undefined)} />}
            <Button type="button" size="sm" variant="ghost" aria-label="Use in Chat" title="Use in Chat"
              onClick={() => navigateWorkspace("/?app=" + current.id)}>
              <MessageSquare aria-hidden="true" /><span className="max-sm:sr-only">Use in Chat</span>
            </Button>
            {current.enabled && (
              <Tooltip content="Open in Mac window">
                <Button asChild size="icon-sm" variant="ghost">
                  <TextLink href={miniAppWindowLink(current.id)} aria-label="Open in Mac window">
                    <AppWindow aria-hidden="true" />
                  </TextLink>
                </Button>
              </Tooltip>
            )}
            <Button type="button" size="icon-sm" variant="ghost" aria-label="App settings" title="App settings"
              aria-pressed={settings} onClick={() => setSettings(!settings)}>
              <Settings2 aria-hidden="true" />
            </Button>
          </>}
          {options}
        </div>
      </header>}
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
      {error && !preview && <p role="alert">{error}</p>}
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
              restored={async () => {
                setCurrent(undefined);
                setSettings(false);
                await reload();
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
              actions
              actionsOpen={actionsFor === current.id}
              onActionsClose={() => setActionsFor(undefined)}
              allowContextReview
              openChromeSetup={canPair ? () => setSetupFor(current.id) : undefined}
              attach={attach}
            />
          ) : (
            <p>This app is disabled. Enable it in App settings.</p>
          )}
        </>
      ) : (
        apps.isPending ? <LoadingStatus>Loading apps…</LoadingStatus> : apps.isError ? (
          <div className="browser-library-empty">
            <h1>My apps</h1><p role="alert">Could not load installed apps.</p>
            <Button onClick={() => void apps.refetch()}>Try again</Button>
          </div>
        ) : (
          <AppLibrary backLink={backLink} importMenu={options} installed={installed} busy={busy || !!preview} failed={failed}
            view={libraryView} setView={setLibraryView} searchText={librarySearch} setSearchText={setLibrarySearch}
            open={(app, manage) => { setCurrent(app, manage); setSettings(manage); }}
            choose={() => archive.current?.click()} drop={file => void importFiles([file], false)}
            error={setError} reload={reload} />
        )
      )}
      {preview && (
        <Dialog
          open
          layer="app"
          onClose={dismissImportReview}
          className="fixed inset-0 flex items-center justify-center p-4"
        >
          <DialogOverlay />
          <DialogContent className="browser-import-dialog">
            <DialogTitle>
              {sameVersion ? "Open installed app" : target ? "Update your app" : "Install app"}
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
            {preview.examples?.length ? <PackageExamples key={preview.id} examples={preview.examples} /> : null}
            {preview.matches.length > 0 && (
              <FrontSelect
                label="Where to install"
                value={target}
                disabled={busy}
                onValueChange={next => chooseInstallTarget(preview, preview.matches.find(copy => copy.id === next))}
                options={[
                  ...preview.matches.map(row => ({
                    value: row.id,
                    label: row.manifest.version === preview.manifest.version
                      ? `Open ${row.name} (v${row.manifest.version})`
                      : `Update ${row.name}: ${row.manifest.version} → ${preview.manifest.version}`,
                  })),
                  { value: "", label: "Create another copy" },
                ]}
              />
            )}
            {!target && (
              <label>
                App copy name
                <Input
                  disabled={busy}
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3>Optional access</h3>
              {capabilities.length > 0 && (
                <label className="browser-grant browser-grant-all">
                  <Checkbox
                    checked={allGranted ? true : grants.length ? "indeterminate" : false}
                    disabled={busy}
                    aria-describedby="install-access-description"
                    onCheckedChange={state => {
                      setGrants(state === true ? [...capabilities] : []);
                      setCloudEnabled(state === true && offersAI);
                    }}
                  />
                  Allow all
                </label>
              )}
            </div>
            {sameVersion ? (
              <p>This version is already installed. Opening it keeps this copy’s permissions. You can change them in App settings.</p>
            ) : (
              <p id="install-access-description">
                New permissions start off. {offersAI
                  ? "Allow all includes external AI. You still review each prompt before sending."
                  : "Turn on only the features this copy needs."} You can revoke access in App settings.
              </p>
            )}
            {capabilities.map((grant) => (
              <label key={grant} className="browser-grant">
                <Checkbox
                  checked={grants.includes(grant)}
                  disabled={busy}
                  onCheckedChange={(state) => {
                    if (grant === "ai.generate" && state !== true) setCloudEnabled(false);
                    setGrants(
                      state === true
                        ? [...grants, grant]
                        : grants.filter((item) => item !== grant),
                    );
                  }}
                />
                {capabilityLabels[grant] ?? grant}
              </label>
            ))}
            {offersAI && grants.includes("ai.generate") && (
              <label className="browser-grant">
                <Checkbox checked={cloudEnabled} disabled={busy} onCheckedChange={state => setCloudEnabled(state === true)} />
                Allow external AI after reviewing each prompt
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                disabled={busy}
                onClick={dismissImportReview}
              >
                Cancel
              </Button>
              <Button disabled={busy} onClick={() => void install()}>
                {busy ? (sameVersion ? "Opening…" : "Installing…") : installAction}
              </Button>
            </div>
            {error && <p role="alert" className="text-destructive">{error}</p>}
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
  restored,
}: {
  app: BrowserApp;
  save: (app: BrowserApp) => void;
  busy: boolean;
  remove: () => Promise<void>;
  restored: () => Promise<void>;
}) {
  const { ask, dialog } = useConfirmation();
  const storage = useAppStorageActions(app, restored, busy);
  const [value, setValue] = useState(() => ({
    ...app,
    cloudEnabled: app.grants.includes("ai.generate") && app.cloudEnabled,
  }));
  const profiles = useProviders();
  const allowAI = value.grants.includes("ai.generate");
  const models = useQuery(providerCatalogQueryOptions(allowAI ? value.providerId ?? "" : ""));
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
      {storage.dialog}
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
                cloudEnabled: grant === "ai.generate" ? false : value.cloudEnabled,
                grants: state === true
                  ? [...value.grants, grant]
                  : value.grants.filter((item) => item !== grant),
              })
            }
          />
          {capabilityLabels[grant] ?? grant}
        </label>
      ))}
      {allowAI && (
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
          {models.isError && (
            <p role="alert">
              Could not load this provider's models.{" "}
              <Button size="sm" variant="link" onClick={() => void models.refetch()}>Retry</Button>
            </p>
          )}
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
      {(allowAI || value.grants.includes("speech.speak")) && (
        <AppModelRoles app={value} providers={profiles.data ?? []}
          change={modelRoles => setValue({...value, modelRoles})} />
      )}
      <Button disabled={storage.busy} onClick={() => save(value)}>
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
        <RestoreDatabase restore={storage.restore} disabled={storage.busy} />
      </div>
      <h3>Keep a copy</h3>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={storage.busy} onClick={() => void storage.download("database")}>
          Export database
        </Button>
        <Button variant="outline" disabled={storage.busy} onClick={() => void storage.download("package")}>
          Export app
        </Button>
        {app.previousReleaseId && (
          <Button variant="outline" disabled={storage.busy} onClick={() => void storage.recover()}>
            Recover previous version
          </Button>
        )}
        <Button variant="outline" disabled={storage.busy} onClick={() => void storage.run(async () => {
            if (await ask({ title: "Delete app copy?", confirmLabel: "Delete app copy", destructive: true, description: "Delete this app copy, its local photos, database and backups? Export any photos separately before deleting." })) await remove();
          })}>
          Delete app copy
        </Button>
      </div>
      {storage.error && <p role="alert">{storage.error}</p>}
      <p>
        Updates back up the database before switching versions. Local photos
        stay with this copy and require a separate export. Deleting the copy
        removes its photos, database and local backups.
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
