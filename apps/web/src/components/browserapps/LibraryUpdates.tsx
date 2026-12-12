import { ArrowUpRight, RefreshCw } from "lucide-react";
import type { AppUpdate, BrowserApp } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { TextLink } from "@/components/ui/text-link";

export function LibraryUpdates({ apps, updates, automatic, change, retry, checking, failed, checked }: {
  apps: BrowserApp[];
  updates: Record<string, AppUpdate>;
  automatic: boolean;
  change: (enabled: boolean) => void;
  retry: () => void;
  checking: boolean;
  failed: boolean;
  checked: number;
}) {
  const available = apps.filter(app => updates[app.id]?.from === app.manifest.version);
  return (
    <>
      <label className="flex items-center gap-2 font-medium">
        <Checkbox checked={automatic} onCheckedChange={value => change(value === true)} />
        Check automatically while My apps is open
      </label>
      <p className="text-muted-foreground">
        Cove checks public release information from hicove.io. Your app list stays on this Mac.
        Download a package from the catalog, then drop it into My apps to review it.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-xs text-muted-foreground">
          {failed ? "Could not check for updates." : checked ? "Last checked " + new Date(checked).toLocaleString() : "No checks yet"}
        </p>
        <Button size="sm" variant="outline" disabled={checking} onClick={retry}>
          <RefreshCw aria-hidden="true" className={checking ? "animate-spin" : ""} />{checking ? "Checking…" : "Check now"}
        </Button>
      </div>
      {!available.length && !!checked && !failed && <p>No newer compatible stable releases found.</p>}
      {available.map(app => {
        const update = updates[app.id];
        const { publisher, app: slug } = app.manifest;
        return (
          <section key={app.id} className="grid gap-2 border-t border-border pt-3 break-words">
            <h3 className="font-semibold">{app.name} · v{update.from} → v{update.version}</h3>
            {!!update.features.length && <ul className="list-disc pl-5 text-muted-foreground">
              {update.features.map((feature, index) => <li key={index}>{feature}</li>)}
            </ul>}
            {!!update.added.length && <p>New permissions requested: {update.added.join(", ")}</p>}
            {!!update.removed.length && <p>Permissions removed: {update.removed.join(", ")}</p>}
            <TextLink className="inline-flex w-fit items-center gap-1 text-primary" target="_blank" rel="noreferrer"
              href={"https://www.hicove.io/apps/" + encodeURIComponent(publisher) + "/" + encodeURIComponent(slug) + "?version=" + encodeURIComponent(update.version)}>
              View release in catalog <ArrowUpRight size={14} aria-hidden="true" />
            </TextLink>
          </section>
        );
      })}
      {!!available.length && <p className="text-xs text-muted-foreground">Matches use publisher and app labels. Verify the source and signature when importing.</p>}
    </>
  );
}
