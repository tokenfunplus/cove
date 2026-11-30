import { navigateWorkspace } from "@/lib/workspace-navigation";
import { useRef, useState } from "react";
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

function AppIcon({
  app,
}: {
  app: { manifest: BrowserApp["manifest"]; releaseId?: string };
}) {
  return (
    <span className="browser-app-icon">
      {app.manifest.icon && app.releaseId ? (
        <img
          alt=""
          src={"/browser-app-assets/" + app.releaseId + "/" + app.manifest.icon.split("/").map(encodeURIComponent).join("/")}
        />
      ) : (
        app.manifest.name.slice(0, 1)
      )}
    </span>
  );
}
export function BrowserAppsPage({
  attach,
}: {
  attach: (body: string) => Promise<void>;
}) {
  const session = useLocalSession();
  const client = useQueryClient();
  const [current, setCurrent] = useState<BrowserApp>(),
    [settings, setSettings] = useState(false),
    [preview, setPreview] = useState<ImportPreview>(),
    [target, setTarget] = useState(""),
    [name, setName] = useState(""),
    [grants, setGrants] = useState<string[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const archive = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null);
  const apps = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    enabled: session.status === "success",
  });
  const reload = async () => {
    await client.invalidateQueries({ queryKey: ["browser-apps"] });
  };
  async function importFiles(files: FileList | null, isFolder: boolean) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      const preview = await browserApps.preview(files, isFolder);
      setPreview(preview);
      setTarget(preview.matches[0]?.id ?? "");
      setName(preview.manifest.name);
      setGrants(
        preview.matches[0]?.grants.filter((grant) =>
          preview.manifest.capabilities.includes(grant),
        ) ?? [],
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
      if (archive.current) archive.current.value = "";
      if (folder.current) folder.current.value = "";
    }
  }
  async function install() {
    if (!preview) return;
    setBusy(true);
    try {
      const app = await browserApps.install(preview.id, target, name, grants);
      setPreview(undefined);
      setCurrent(app);
      setSettings(false);
      await reload();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function saveSettings(app: BrowserApp) {
    setBusy(true);
    try {
      setCurrent(await browserApps.configure(app));
      await reload();
      setSettings(false);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="browser-apps-page">
      <header className="browser-apps-header">
        <a
          href="/"
          onClick={(event) => {
            event.preventDefault();
            navigateWorkspace("/");
          }}
        >
          ← Cove Chat
        </a>
        <span>YOUR LOCAL WORKSPACE</span>
        <div>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => archive.current?.click()}
          >
            Import app
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => folder.current?.click()}
          >
            Import folder
          </Button>
        </div>
      </header>
      <input
        hidden
        ref={archive}
        type="file"
        accept=".coveapp,.zip"
        onChange={(e) => void importFiles(e.target.files, false)}
      />
      <input
        hidden
        ref={folder}
        type="file"
        {...{ webkitdirectory: "" }}
        onChange={(e) => void importFiles(e.target.files, true)}
      />
      {error && <p role="alert">{error}</p>}
      {current ? (
        <>
          <div className="browser-app-title">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                onClick={() => {
                  setCurrent(undefined);
                  setSettings(false);
                }}
              >
                ← My apps
              </Button>
              <h1>{current.name}</h1>
              <small>v{current.manifest.version} · Saved on this Mac</small>
            </div>
            <Button variant="outline" onClick={() => setSettings(!settings)}>
              App settings
            </Button>
          </div>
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
                if (
                  !window.confirm(
                    "Restore the previous app version and its pre-update data? Current data will be retained as a recovery file.",
                  )
                )
                  return;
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
                if (
                  !window.confirm(
                    "Delete this app copy, its local database and backups? Export your data first.",
                  )
                )
                  return;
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
          <section className="browser-apps-intro">
            <p className="browser-eyebrow">SMALL APPS. YOUR OWN SPACE.</p>
            <h1>Tools that work your way.</h1>
            <p>
              Install an app you made with AI. Open it here, keep its data on
              your Mac, and make it yours.
            </p>
            <a
              href="https://www.hicove.io/build"
              target="_blank"
              rel="noreferrer"
            >
              Build your first app ↗
            </a>
          </section>
          <section className="browser-app-grid">
            {apps.data?.apps.map((app) => (
              <button
                key={app.id}
                className="browser-app-card"
                onClick={() => {
                  setCurrent(app);
                  setSettings(false);
                }}
              >
                <AppIcon app={app} />
                <h2>{app.name}</h2>
                <p>
                  {app.manifest.description ?? "Your personal app workspace."}
                </p>
                <footer>
                  <span>{app.enabled ? "On this Mac" : "Disabled"}</span>
                  <span>v{app.manifest.version}</span>
                </footer>
              </button>
            ))}
            {!apps.data?.apps.length && (
              <div className="browser-app-empty">
                <h2>Your first app starts with an idea.</h2>
                <p>
                  Ask your coding assistant to build it, then choose its folder
                  or .coveapp file. You will review it before installing.
                </p>
                <Button onClick={() => folder.current?.click()}>
                  Choose app folder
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
                : "Unverified source. Anyone can use this publisher label, including in an update. Only install packages whose source you trust."}
              {" "}Browser isolation cannot guarantee zero network access or prevent an app from freezing a tab.
            </p>
            {preview.matches.length > 0 && (
              <label>
                Where to install
                <select
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setGrants(
                      preview.matches
                        .find((row) => row.id === e.target.value)
                        ?.grants.filter((grant) =>
                          preview.manifest.capabilities.includes(grant),
                        ) ?? [],
                    );
                  }}
                >
                  {preview.matches.map((row) => (
                    <option key={row.id} value={row.id}>
                      Update {row.name}: {row.manifest.version} →{" "}
                      {preview.manifest.version}
                    </option>
                  ))}
                  <option value="">Create another copy</option>
                </select>
              </label>
            )}
            {!target && (
              <label>
                App copy name
                <input
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <h3>Optional access</h3>
            <p>
              App storage is private to this copy. External AI stays off until
              enabled in settings.
            </p>
            {preview.manifest.capabilities.map((grant) => (
              <label key={grant} className="browser-grant">
                <input
                  type="checkbox"
                  checked={grants.includes(grant)}
                  onChange={(e) =>
                    setGrants(
                      e.target.checked
                        ? [...grants, grant]
                        : grants.filter((item) => item !== grant),
                    )
                  }
                />
                {grant === "chat.attach"
                  ? "Add reference text to my Chat draft"
                  : "Use Cove's selected AI model"}
              </label>
            ))}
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
      <h2>App settings</h2>
      <label>
        Name
        <input
          maxLength={120}
          value={value.name}
          onChange={(e) => setValue({ ...value, name: e.target.value })}
        />
      </label>
      <label className="browser-grant">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => setValue({ ...value, enabled: e.target.checked })}
        />
        Enable this app
      </label>
      {app.manifest.capabilities.map((grant) => (
        <label key={grant} className="browser-grant">
          <input
            type="checkbox"
            checked={value.grants.includes(grant)}
            onChange={(e) =>
              setValue({
                ...value,
                grants: e.target.checked
                  ? [...value.grants, grant]
                  : value.grants.filter((item) => item !== grant),
              })
            }
          />
          {grant}
        </label>
      ))}
      {value.grants.includes("ai.generate") && (
        <>
          <label>
            Model provider
            <select
              value={value.providerId ?? ""}
              onChange={(e) =>
                setValue({ ...value, providerId: e.target.value, modelId: "" })
              }
            >
              <option value="">Choose a provider</option>
              {(profiles.data ?? []).map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name} · {profile.endpoint}
                </option>
              ))}
            </select>
          </label>
          <label>
            Model
            <select
              value={value.modelId ?? ""}
              onChange={(e) => setValue({ ...value, modelId: e.target.value })}
            >
              <option value="">Choose a model</option>
              {models.data?.models?.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </label>
          <label className="browser-grant">
            <input
              type="checkbox"
              checked={value.cloudEnabled}
              onChange={(e) =>
                setValue({ ...value, cloudEnabled: e.target.checked })
              }
            />
            Allow external/compatible AI after reviewing each prompt
          </label>
        </>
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
        <details key={task.id}>
          <summary>
            {task.state}
            {task.pending_save ? " · Waiting to save" : ""}
          </summary>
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
                onClick={() => {
                  if (
                    window.confirm(
                      "Discard this unsaved AI result? This cannot be undone.",
                    )
                  )
                    void recoverTask("discard", task.id);
                }}
              >
                Discard unsaved result
              </Button>
            </div>
          )}
        </details>
      ))}
      <label>
        Restore an exported database
        <input
          type="file"
          accept=".sqlite,.sqlite3,.db"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (
              !file ||
              !window.confirm(
                "Replace this app copy's data with this exported database? Cove will back up the current data and clear optional permissions. Use the matching app version.",
              )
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
      </label>
      <h3>Keep a copy</h3>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => download("database")}>
          Export database
        </Button>
        <Button variant="outline" onClick={() => download("package")}>
          Export app
        </Button>
        {app.previousReleaseId && (
          <Button variant="outline" onClick={recover}>
            Recover previous version
          </Button>
        )}
        <Button variant="outline" onClick={remove}>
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
                <button
                  className="browser-app-card"
                  key={app.id}
                  onClick={() => setCurrent(app)}
                >
                  <AppIcon app={app} />
                  <h2>{app.name}</h2>
                  <p>{app.manifest.description}</p>
                </button>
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
