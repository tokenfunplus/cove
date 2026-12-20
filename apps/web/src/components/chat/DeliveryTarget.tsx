import { ChevronDown, Cloud, Laptop, Server } from "lucide-react";
import { memo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import type { deliverySummary } from "@/lib/chat/delivery";
import { cn } from "@/lib/utils";

type Props = {
  delivery: ReturnType<typeof deliverySummary>;
  notice: string;
  retrieved: boolean;
  compact: boolean;
  narrow: boolean;
  disabled: boolean;
  onChooseModel?: () => void;
};

export const DeliveryTarget = memo(function DeliveryTarget({
  delivery: { recipients, destinations, summary, mixed, allLocal },
  notice,
  retrieved,
  compact,
  narrow,
  disabled,
  onChooseModel,
}: Props) {
  const [open, setOpen] = useState(false);
  if (!onChooseModel) return <span className="block truncate">{summary || "Choose a model"}</span>;
  const server = recipients.length > 0 && recipients.every(target => target.server);
  const Icon = allLocal ? Laptop : server ? Server : Cloud;
  const full = mixed ? mixed + " · " + summary : summary;
  const first = recipients[0];

  if (narrow && first) {
    // Keep the routing boundary visible even when model identifiers are very long.
    const boundary = mixed ?? (allLocal ? "On this Mac" : server ? "Local server" : "External");
    const shortBoundary = mixed && compact ? boundary.replace("On this Mac", "Mac") : boundary;
    const detail = recipients.length > 1
      ? recipients.length + " models"
      : allLocal ? first.modelId : first.name;
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button" variant="ghost" size="xs"
            className={cn(
              "max-w-full gap-1.5 px-1 text-left font-normal",
              compact ? "h-4 text-[11px]" : "h-auto min-h-8 text-xs",
            )}
            aria-label={"View recipients · " + (mixed || allLocal || server ? full : boundary + " · " + full)}
          >
            {!compact && <Icon aria-hidden="true" className="size-3.5" />}
            <span className={mixed && !compact ? "min-w-0 whitespace-normal text-balance" : "min-w-0 truncate"}>
              {shortBoundary}{!mixed && " · " + detail}
            </span>
            <ChevronDown aria-hidden="true" className="size-3" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" side="top" aria-label="Message recipients"
          className="space-y-2 text-xs leading-relaxed [overflow-wrap:anywhere]">
          <h3 className="font-semibold">Message recipients</h3>
          {retrieved && <p>Document search runs on this Mac.</p>}
          <ul className="space-y-1.5">
            {recipients.map((recipient, index) => (
              <li key={index} className="rounded-lg bg-muted px-2 py-1.5">
                <span className="block font-medium">{recipient.modelId}</span>
                <span>{recipient.location}</span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">{notice}</p>
          <Button type="button" variant="outline" size="sm" disabled={disabled}
            onClick={() => { setOpen(false); onChooseModel(); }}>
            Change answer models <kbd aria-hidden="true" className="ml-auto hidden text-xs text-muted-foreground sm:inline">⌘/ or Ctrl+/</kbd>
          </Button>
        </PopoverContent>
      </Popover>
    );
  }

  const label = mixed || compact
    ? full
    : allLocal ? "Runs on this Mac"
    : "Send to " + (recipients.length > 1 ? summary : destinations.join(" + "));
  return (
    <Tooltip content={summary ? <><span className="block font-medium">{summary}</span>{notice}</> : "Choose a model"}>
      <Button type="button" variant="ghost" size="xs"
        className={cn("max-w-full justify-start gap-1.5 px-1 text-left text-xs font-normal", compact ? "h-4 text-[11px]" : "h-auto py-1")}
        onClick={onChooseModel} disabled={disabled} aria-label={"Change answer models · " + full}>
        {first && !compact && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
        <span className={compact ? "truncate" : "min-w-0 whitespace-normal [overflow-wrap:anywhere]"}>
          {retrieved && !mixed && "Local search → "}{first ? label : "Choose a model"}
        </span>
        <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
      </Button>
    </Tooltip>
  );
});
