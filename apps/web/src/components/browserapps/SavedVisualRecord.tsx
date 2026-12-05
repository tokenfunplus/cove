import { useState } from "react";
import { ArrowUpRight, PanelRightOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AppReference, AppReferenceItem } from "@cove/api-contract";
import { AppReferenceRecord, isLocalThumbnail } from "./AppReferenceRecord";

function VisualRecord({ item }: { item: AppReferenceItem }) {
  const previews =
    item.previews?.filter((view) => isLocalThumbnail(view.image)) ?? [];
  const [index, setIndex] = useState(
    Math.max(
      0,
      previews.findIndex((view) => view.selected),
    ),
  );
  const visual = previews[index];
  if (!visual)
    return (
      <div className="p-3">
        <AppReferenceRecord item={item} />
      </div>
    );
  return (
    <figure className="m-0">
      <div className="grid place-items-center bg-muted/70 p-3 sm:p-4">
        <img
          src={visual.image}
          alt={item.label + " · " + visual.label}
          className="block h-auto max-h-[360px] max-w-full rounded-sm object-contain shadow-sm"
        />
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <strong className="min-w-0 break-words text-sm">{item.label}</strong>
        <span
          role="group"
          aria-label={item.label}
          className="flex gap-1 rounded-lg bg-muted p-1"
        >
          {previews.map((view, i) => (
            <Button
              key={view.label}
              variant={i === index ? "default" : "ghost"}
              size="xs"
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
            >
              {view.label}
            </Button>
          ))}
        </span>
      </figcaption>
    </figure>
  );
}

export function SavedVisualRecord({
  reference,
  onOpen,
  onPanel,
}: {
  reference: AppReference;
  onOpen?: () => void;
  onPanel?: () => void;
}) {
  const [details, setDetails] = useState(false);
  const items = reference.result.items ?? [];
  return (
    <section
      aria-label={reference.name + " saved view"}
      className="overflow-hidden rounded-xl border border-border bg-card"
    >
      {items.map((item, i) => (
        <VisualRecord key={i} item={item} />
      ))}
      <footer className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
        <span className="mr-auto text-xs font-semibold text-muted-foreground">
          {reference.name}
        </span>
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={details}
          onClick={() => setDetails(!details)}
        >
          Details
        </Button>
        {onOpen && (
          <Button variant="outline" size="xs" onClick={onOpen}>
            Open interactive view <ArrowUpRight />
          </Button>
        )}
        {onPanel && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Open beside Chat"
            title="Open beside Chat"
            onClick={onPanel}
          >
            <PanelRightOpen />
          </Button>
        )}
      </footer>
      {details && (
        <div className="space-y-2 border-t p-3 text-xs text-muted-foreground">
          <p>
            Saved context · {reference.name} v{reference.version}
          </p>
          {items.map((item, i) => (
            <p key={i} className="whitespace-pre-wrap break-words">
              {item.label}
              {"\n"}
              {item.content}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
