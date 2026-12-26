import { useState } from "react";
import { ArrowUpRight, ChevronDown, Clock3, Folder, FolderOpen, Library, Pencil, Pin, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TextLink } from "@/components/ui/text-link";
import type { LibraryView } from "@/lib/app-library";

export function LibraryNavigation({ current, select, counts, groups, manage, updates, updateError }: {
  current: LibraryView;
  select: (view: LibraryView) => void;
  counts: Record<"all" | "pinned" | "recent" | "updates", number>;
  groups: Map<string, number>;
  manage: () => void;
  updates: () => void;
  updateError: boolean;
}) {
  const [open, setOpen] = useState(false);
  const groupButtons = Array.from(groups, ([group, count]) => {
    const selected = typeof current === "object" && current.group === group;
    const Icon = selected ? FolderOpen : Folder;
    return (
      <Button key={group} size="sm" variant="ghost" aria-pressed={selected}
        onClick={() => { select({ group }); setOpen(false); }}>
        <Icon aria-hidden="true" />
        <span className="truncate">{group}</span>{" "}
        <span className="browser-library-count">{count}</span>
      </Button>
    );
  });
  return (
    <>
      <nav className="browser-library-nav" aria-label="Filter installed apps">
        <div className="browser-library-section">Library</div>
        {(["all", "pinned", "recent"] as const).map(key => {
          const Icon = { all: Library, pinned: Pin, recent: Clock3 }[key];
          return <Button size="sm" variant="ghost" key={key} aria-pressed={current === key} onClick={() => select(key)}>
            <Icon aria-hidden="true" />{{ all: "All apps", pinned: "Pinned", recent: "Recent" }[key]}{" "}
            <span className="browser-library-count">{counts[key]}</span>
          </Button>;
        })}
        <Button size="sm" variant="ghost" className="browser-library-updates" onClick={updates}>
          <RefreshCw aria-hidden="true" /><span>Updates</span>{" "}
          {counts.updates > 0 && <span className="browser-library-count">{counts.updates}</span>}
          {updateError && <span className="text-destructive" aria-label="Check failed">!</span>}
        </Button>
        <div className="browser-library-groups">
          <div className="browser-library-section">
            Groups
            <Button size="icon-xs" variant="ghost" aria-label="Manage groups" onClick={manage}><Pencil /></Button>
          </div>
          {groupButtons}
          {!groups.size && <Button size="sm" variant="ghost" onClick={manage}><Folder />New group</Button>}
        </div>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button className="browser-library-group-menu" size="sm" variant="ghost" aria-pressed={typeof current === "object"}>
              <Folder aria-hidden="true" />
              <span className="truncate">{typeof current === "object" ? current.group : "Groups"}</span>
              <ChevronDown aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="browser-library-group-list">
            {groupButtons}
            <Button size="sm" variant="ghost" onClick={() => { setOpen(false); manage(); }}><Pencil />Manage groups</Button>
          </PopoverContent>
        </Popover>
      </nav>
      <TextLink className="browser-library-catalog" href="https://www.hicove.io/apps" target="_blank" rel="noreferrer">
        <span>Browse<span className="max-sm:sr-only"> app catalog</span></span><ArrowUpRight size={16} aria-hidden="true" />
      </TextLink>
    </>
  );
}
