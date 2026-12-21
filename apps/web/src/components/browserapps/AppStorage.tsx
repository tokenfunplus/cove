import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { FilePicker } from "@/components/ui/file-input";
import { useConfirmation } from "@/components/ui/use-confirmation";

export function useAppStorageActions(app: BrowserApp, restored: () => Promise<void>, disabled = false) {
  const { ask, dialog } = useConfirmation();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  async function run(operation: () => Promise<void>) {
    if (disabled || running.current) return;
    running.current = true;
    setError("");
    setBusy(true);
    try {
      await operation();
    } catch (error) {
      setError(String(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function restore(file: File) {
    return run(async () => {
      if (await ask({
        title: "Restore database?",
        confirmLabel: "Restore database",
        destructive: true,
        description: "Replace the data in " + app.name + " with this exported database? Cove will back up the current data and clear optional permissions. Use the matching app version.",
      })) {
        await browserApps.restore(app, file);
        await restored();
      }
    });
  }

  function recover() {
    return run(async () => {
      if (await ask({
        title: "Recover previous version?",
        confirmLabel: "Recover previous version",
        destructive: true,
        description: "Restore the previous app version and its pre-update data? Current data will be retained as a recovery file.",
      })) {
        await browserApps.recover(app);
        await restored();
      }
    });
  }

  const download = (kind: "package" | "database") => run(() => browserApps.download(app, kind));
  return { restore, recover, download, run, busy: busy || disabled, dialog, error };
}

export function RestoreDatabase({ restore, disabled }: {
  restore: (file: File) => Promise<void>;
  disabled: boolean;
}) {
  return (
    <FilePicker label="Restore an exported database" buttonLabel="Choose database"
      disabled={disabled} accept=".sqlite,.sqlite3,.db"
      onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void restore(file);
      }}
    />
  );
}

function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 ** 2).toFixed(1) + " MB";
}

export function AppStorage({ app, restored }: { app: BrowserApp; restored: () => Promise<void> }) {
  const { restore, recover, download, busy, dialog, error } = useAppStorageActions(app, restored);
  const storage = useQuery({
    queryKey: ["browser-apps", "storage", app.id, app.generation],
    queryFn: () => browserApps.storage(app.id),
    retry: false,
  });
  return (
    <>
      {dialog}
      <p className="break-words">{app.name} · v{app.manifest.version}</p>
      {storage.data ? (
        <dl className="grid grid-cols-[1fr_auto] gap-2 rounded-xl bg-muted p-4 tabular-nums">
          <dt>Database and journals</dt><dd>{fileSize(storage.data.database)}</dd>
          {!!storage.data.photos && <><dt>Local photos</dt><dd>{fileSize(storage.data.photos)}</dd></>}
          <dt>Local backups</dt><dd>{fileSize(storage.data.backups)}</dd>
          <dt>App package (may be shared)</dt><dd>{fileSize(storage.data.package)}</dd>
        </dl>
      ) : <p>{storage.isError ? "Storage usage is unavailable." : "Measuring storage…"}</p>}
      {!!storage.data?.photos && <p className="text-muted-foreground">Database backups exclude local photos. Export photos from the app before deleting this copy.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => void download("database")}>Back up database</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void download("package")}>Export app</Button>
      </div>
      <p className="text-muted-foreground">Restore an exported database from the same app version. Restoring clears optional permissions.</p>
      <div className="flex flex-wrap gap-2">
        <RestoreDatabase restore={restore} disabled={busy} />
        {app.previousReleaseId && <Button variant="outline" size="sm" disabled={busy} onClick={() => void recover()}>Recover previous version</Button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
