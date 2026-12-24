import { cn } from "@/lib/utils";
import { workspaceStyles } from "./workspace";

export const projectStyles = {
  toolbar: cn(
    "flex min-h-[56px] items-center gap-2 border-b border-border px-5 py-2 text-[13px] font-medium",
    "max-sm:gap-1 max-sm:px-2 max-sm:[&_button]:px-2 pointer-coarse:[&_button]:min-h-11",
  ),
  body: "mx-auto w-full max-w-[1070px] px-4 pt-3 pb-8 sm:px-7 sm:pt-5 xl:px-9",
  banner: "relative isolate flex min-h-28 flex-col items-start justify-center gap-2 py-5 sm:min-h-[138px] sm:pt-2 sm:pb-6",
  art: "pointer-events-none absolute top-0 right-0 -z-10 h-full w-[46%] max-w-[475px] max-sm:w-[34%] max-[400px]:hidden",
  title: cn(workspaceStyles.pageTitle, "w-full text-left text-[28px] wrap-anywhere sm:text-[36px]"),
  description: "text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground wrap-anywhere",
  projectCard: cn(
    "h-full w-full flex-col items-start gap-2.5 rounded-xl border-border bg-card p-4 text-left sm:p-[18px]",
    "hover:border-primary/30 hover:bg-sidebar focus-visible:ring-ring/60",
  ),
  columns: "grid items-start gap-5 sm:grid-cols-[minmax(0,1.66fr)_minmax(13rem,1fr)] lg:gap-6",
  composer: cn(
    "mb-6 rounded-xl border border-[color-mix(in_srgb,var(--primary)_32%,var(--border))] bg-popover p-3.5",
    "[box-shadow:var(--composer-shadow)] focus-within:border-primary/70 focus-within:ring-3 focus-within:ring-primary/10",
  ),
  chatRow: cn(
    "min-h-12 w-full gap-3 py-3 pr-11 pl-1 text-left hover:text-primary max-sm:gap-2",
    "focus-visible:ring-inset focus-visible:ring-ring/70 pointer-coarse:min-h-14 pointer-coarse:pr-12",
  ),
  contextRow: cn(
    "h-auto min-h-11 w-full justify-start gap-2 border-0 px-1 py-2 text-[13px] font-medium whitespace-normal",
    "hover:bg-card focus-visible:bg-card",
  ),
};
