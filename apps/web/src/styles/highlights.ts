import { cn } from "@/lib/utils";
import { answerToolsStyles } from "./answer-tools";

export const highlightStyles = {
  trigger: "relative size-8 rounded-lg text-muted-foreground max-[380px]:size-7",
  strip: "mt-4 flex flex-wrap items-center justify-between gap-1 border-y border-border py-2",
  count: "h-8 gap-1.5 bg-highlight-quote/50 font-medium text-highlight-quote-foreground hover:bg-highlight-quote hover:text-highlight-quote-foreground pointer-coarse:h-10",
  dot: "absolute right-1 top-1 size-1.5 rounded-full bg-highlight-quote-foreground ring-2 ring-card",
  panel: "grid w-[min(374px,calc(100vw-28px))] gap-0 overflow-y-auto p-0",
  heading: "sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-popover py-2 pl-4 pr-2 text-sm font-semibold",
  hint: "p-4 text-[13px] leading-relaxed text-muted-foreground",
  item: "border-b border-border px-4 py-2.5 last:border-b-0",
  label: "flex items-center gap-1.5 text-xs font-medium text-highlight-quote-foreground",
  remove: "ml-auto size-7 text-muted-foreground hover:text-destructive pointer-coarse:size-10",
  passage: "my-1 line-clamp-5 whitespace-pre-wrap text-[13px] leading-relaxed [overflow-wrap:anywhere]",
  quote: "-ml-1.5 h-8 gap-1.5 px-1.5 font-medium text-primary pointer-coarse:h-10",
  save: cn(answerToolsStyles.action, "aria-pressed:bg-highlight-quote/50 aria-pressed:text-highlight-quote-foreground"),
} as const;
