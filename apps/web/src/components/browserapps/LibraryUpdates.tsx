import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, RefreshCw, Search, X } from "lucide-react";
import type { AppUpdate, BrowserApp } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { Input } from "@/components/ui/input";
import { TextLink } from "@/components/ui/text-link";
import { AppIcon } from "./AppIcon";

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
  const [filter, setFilter] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLElement>(null);
  const available = apps.filter(app => updates[app.id]?.from === app.manifest.version);
  const query = filter.trim().toLocaleLowerCase();
  useLayoutEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [query]);
  const visible = available.filter(app => [app.name, app.manifest.name, app.manifest.publisher]
    .some(value => value.toLocaleLowerCase().includes(query)));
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
      {(available.length > 1 || filter) && (
        <div className="sticky top-0 z-10 flex items-center gap-3 bg-card py-1">
          <div className="relative flex-1">
            <Search aria-hidden="true" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input ref={search} type="text" inputMode="search" role="searchbox" aria-label="Search updates" placeholder="Search updates"
              className="h-9 px-9" value={filter} onChange={event => setFilter(event.target.value)} />
            {filter && <Button size="icon-xs" variant="ghost" className="absolute top-1.5 right-2"
              aria-label="Clear update search" onClick={() => { setFilter(""); search.current?.focus(); }}><X /></Button>}
          </div>
          <span aria-live="polite" className="text-xs text-muted-foreground">{visible.length} of {available.length}</span>
        </div>
      )}
      {available.length > 0 && !visible.length && <p>No matching updates.</p>}
      {visible.length > 0 && <section ref={results} aria-label="Available updates" className="max-h-[42dvh] divide-y divide-border overflow-y-auto p-1">
        {visible.map(app => {
          const update = updates[app.id];
          const { publisher, app: slug } = app.manifest;
          return (
            <Disclosure key={app.id} className="browser-library-release" defaultOpen={available.length === 1}>
              <DisclosureTrigger className="gap-2 px-1 py-3 hover:bg-muted sm:gap-3">
                <AppIcon app={app} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold wrap-anywhere">{app.name}</span>
                  <span className="block text-xs text-muted-foreground wrap-anywhere">
                    v{update.from} → v{update.version}
                  </span>
                  {!!update.added.length && <span className="block text-xs font-medium text-primary">New permissions</span>}
                </span>
              </DisclosureTrigger>
              <DisclosureContent className="space-y-2 pb-4 pl-7 text-sm wrap-anywhere">
                {!!update.features.length && <ul className="list-disc pl-5 text-muted-foreground">
                  {update.features.map((feature, index) => <li key={index}>{feature}</li>)}
                </ul>}
                {!!update.added.length && <p>New permissions requested: {update.added.join(", ")}</p>}
                {!!update.removed.length && <p>Permissions removed: {update.removed.join(", ")}</p>}
                <TextLink className="inline-flex w-fit items-center gap-1 text-primary" target="_blank" rel="noreferrer"
                  href={"https://www.hicove.io/apps/" + encodeURIComponent(publisher) + "/" + encodeURIComponent(slug) + "?version=" + encodeURIComponent(update.version)}>
                  View release in catalog <ArrowUpRight size={14} aria-hidden="true" />
                </TextLink>
              </DisclosureContent>
            </Disclosure>
          );
        })}
      </section>}
      {!!available.length && <p className="text-xs text-muted-foreground">Matches use publisher and app labels. Verify the source and signature when importing.</p>}
    </>
  );
}
