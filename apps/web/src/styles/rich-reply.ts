import { cn } from "@/lib/utils";

export const richReplyStyles = {
  root: "@container/rich min-w-0",
  copy: "mb-3",
  title: cn(String.raw`
    [font-family:var(--chat-title-font,var(--welcome-font,Georgia,serif))]
    [font-size:calc(var(--chat-answer-size)*1.4)] leading-tight tracking-[-0.035em] font-medium
    [overflow-wrap:anywhere] text-foreground
  `),
  controls: "flex flex-wrap items-end gap-x-1",
  toggle: "ml-auto mt-1 h-8 gap-1.5 px-2 text-xs font-medium text-muted-foreground pointer-coarse:h-11",
  shelf: cn(String.raw`
    grid-cols-3 justify-items-center gap-[clamp(14px,5cqw,38px)] rounded-xl border-b border-border
    bg-gradient-to-b from-transparent from-70% to-muted/70 px-[4cqw] pt-6 pb-7
    @max-[420px]/rich:px-1.5
  `),
  cover: cn(String.raw`
    @container/cover aspect-[36/46] w-full max-w-[165px] rounded-[3px_7px_6px_3px] border-none
    bg-muted p-0 text-center shadow-md transition-shadow motion-reduce:transition-none
    after:absolute after:-inset-[5px] after:rounded-lg after:border-2 after:border-transparent
    data-[state=checked]:after:border-primary hover:shadow-xl
  `),
  ink: [
    "text-[color:var(--cover-tides-ink)]",
    "text-[color:var(--cover-edition-ink)] font-bold",
    "text-[color:var(--cover-lake-ink)]",
  ],
  lettering: cn(String.raw`
    absolute inset-x-[5%] top-[6%] flex h-[33%] items-center justify-center pl-[3%]
    font-serif leading-[0.97] tracking-[-0.05em] text-balance [overflow-wrap:anywhere]
  `),
  chosen: cn(String.raw`
    absolute -right-2 -bottom-3 z-10 grid size-6 place-items-center rounded-full border-2 border-card
    bg-primary text-primary-foreground shadow-sm scale-75 opacity-0 transition-[scale,opacity]
    group-data-[state=checked]/radio:scale-100 group-data-[state=checked]/radio:opacity-100
    @max-[420px]/rich:size-5 motion-reduce:transition-none
  `),
  idea: "mt-3 flex min-w-0 items-start justify-between gap-2",
  save: cn(String.raw`
    h-8 gap-1.5 rounded-lg border-border px-2.5 text-xs font-medium text-muted-foreground
    aria-pressed:border-transparent aria-pressed:bg-peach aria-pressed:text-peach-foreground pointer-coarse:h-11
  `),
  description: "mt-1 text-sm leading-relaxed [font-family:var(--chat-font)] [overflow-wrap:anywhere]",
  agenda: "overflow-clip rounded-2xl border border-border-strong/60 bg-popover shadow-xs",
  header: cn(String.raw`
    relative isolate overflow-clip bg-gradient-to-r from-accent/70 to-muted/40 px-5 py-5
    @max-[450px]/rich:px-3 @max-[450px]/rich:py-4
  `),
  light: cn(String.raw`
    absolute top-1/2 -right-[6%] -z-10 w-[62%] -translate-y-1/2
    @max-[450px]/rich:-right-[12%] @max-[450px]/rich:w-[69%]
  `),
  clock: "mb-1 flex flex-wrap items-center gap-1.5 text-xs font-medium text-primary tabular-nums",
  events: "grid gap-0.5 px-3 py-1 @max-[450px]/rich:px-1",
  event: cn(String.raw`
    group/event grid cursor-pointer grid-cols-[5em_32px_1fr_auto_18px] items-center gap-3 rounded-lg
    px-2 py-2 text-sm hover:bg-muted/60 @max-[490px]/rich:gap-1.5 @max-[490px]/rich:text-[13px]
    @max-[490px]/rich:px-1.5 @max-[370px]/rich:grid-cols-[4em_1fr_auto_18px]
  `),
  icon: cn(String.raw`
    relative grid size-8 place-items-center rounded-xl bg-accent text-primary
    group-[&:first-child]/event:bg-peach group-[&:first-child]/event:text-peach-foreground
    group-[&:last-child]/event:bg-success/10 group-[&:last-child]/event:text-success
    group-[:not(:last-child)]/event:after:absolute group-[:not(:last-child)]/event:after:top-9
    group-[:not(:last-child)]/event:after:h-2.5 group-[:not(:last-child)]/event:after:w-px
    group-[:not(:last-child)]/event:after:bg-border-strong/70 @max-[370px]/rich:hidden
  `),
  summary: cn(String.raw`
    mx-5 flex flex-wrap items-center justify-between gap-1 border-t border-border py-2.5
    @max-[450px]/rich:mx-2
  `),
  lengths: "flex flex-wrap gap-0.5 rounded-lg bg-muted p-0.5",
  length: cn(String.raw`
    min-h-7 rounded-md border-none px-2.5 py-0 text-xs font-medium text-muted-foreground
    data-[state=checked]:bg-popover data-[state=checked]:text-foreground
    data-[state=checked]:shadow-xs pointer-coarse:min-h-11 pointer-coarse:min-w-11 @max-[420px]/rich:px-1.5
  `),
} as const;
