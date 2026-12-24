import { Fragment } from "react";
import { HardDrive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CoveMark } from "@/components/ui/CoveMark";
import { DialogTitle } from "@/components/ui/dialog";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { CoastalIllustration } from "@/components/layout/CoastalIllustration";
import { workspaceStyles } from "@/styles/workspace";
import { cn } from "@/lib/utils";
import type { StudioPane } from "./StudioContext";
import { paneDescriptions, panes } from "./studio-panes";

// Keep the select and its dependencies out of the initial conversation bundle.
const FrontSelect = lazyPanel(
  "Studio tools",
  async () => (await import("@/components/ui/front-select")).FrontSelect,
);
const options = panes.map(([value, label]) => ({ value, label }));

export function StudioNavigation({
  current,
  disabled,
  onSelect,
}: {
  current: StudioPane;
  disabled: boolean;
  onSelect: (pane: StudioPane) => void;
}) {
  function select(pane: StudioPane) {
    if (current !== pane) onSelect(pane);
  }

  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border bg-sidebar px-3 py-2 pr-12 sm:w-[182px] sm:flex-col sm:items-stretch sm:gap-5 sm:overflow-y-auto sm:border-r sm:border-b-0 sm:p-3 sm:py-5 md:w-[194px]">
      <DialogTitle className="flex items-center gap-2 text-sm tracking-tight sm:px-2 sm:text-lg">
        <span className="size-5 shrink-0 sm:size-6"><CoveMark /></span>
        Cove Studio
      </DialogTitle>
      <div className="ml-auto min-w-0 max-w-[46%] sm:hidden">
        <FrontSelect
          ariaLabel="Studio tools"
          value={current}
          options={options}
          className="h-9 gap-1 px-2"
          disabled={disabled}
          onValueChange={(value) => {
            const item = options.find((option) => option.value === value);
            if (item) select(item.value);
          }}
        />
      </div>
      <nav aria-label="Studio tools" className="hidden gap-1 sm:grid">
        {panes.map(([pane, title, Icon, group]) => (
          <Fragment key={pane}>
            {group && (
              <div className="px-2.5 pt-4 pb-1 text-[11px] font-semibold tracking-[.08em] text-muted-foreground uppercase">
                {group}
              </div>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-9 justify-start gap-2.5 rounded-lg px-2.5 text-[13px] font-medium text-foreground hover:bg-muted aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-primary"
              disabled={disabled}
              aria-pressed={current === pane}
              onClick={() => select(pane)}
            >
              <Icon className="size-4 stroke-[1.7]" aria-hidden="true" />
              {title}
              {pane === "search" && current !== "temporary" && (
                <kbd aria-hidden="true" className="ml-auto font-sans text-xs">⌘ K</kbd>
              )}
            </Button>
          </Fragment>
        ))}
      </nav>
      <div className="mt-auto hidden items-center gap-2 px-2.5 text-xs text-muted-foreground sm:flex">
        <HardDrive className="size-4" aria-hidden="true" /> On this Mac
      </div>
    </div>
  );
}

export function StudioHeading({ current }: { current: StudioPane }) {
  return (
    <header className="flex min-h-16 shrink-0 items-center justify-between gap-1 sm:min-h-20 [@media(max-height:540px)]:hidden">
      <div>
        <h3 className={cn(workspaceStyles.pageTitle, "text-[28px] sm:text-[34px]")}>
          {options.find(({ value }) => value === current)?.label}
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{paneDescriptions[current]}</p>
      </div>
      <CoastalIllustration className="w-[38%] max-w-[280px] shrink-0 sm:w-[43%] md:w-[47%]" />
    </header>
  );
}
