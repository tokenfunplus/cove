export const answerToolsStyles = {
  layout: "flex min-h-0 flex-1 overflow-hidden",
  main: "answer-tools-main flex min-h-0 min-w-0 flex-1 flex-col",
  panel:
    "@container/tools flex min-h-0 shrink-0 flex-col border-l border-border bg-card min-[901px]:w-[min(46vw,620px)] min-[901px]:data-[tool=write]:w-[min(62%,100%_-_320px)] max-[901px]:absolute max-[901px]:inset-0 max-[901px]:z-30 max-[901px]:w-full",
  header:
    "flex shrink-0 items-center gap-2 px-4 pt-3 pb-1 @min-[30rem]/tools:px-6 [@media(max-height:720px)]:pt-1.5",
  tabs: "ml-auto flex items-center gap-0.5 text-muted-foreground",
  tab: "h-7 gap-1.5 rounded-lg font-medium @max-[25rem]/tools:w-7 @max-[25rem]/tools:p-0 [&_svg]:size-3.5",
  draftBar:
    "mx-3 flex max-h-[32%] shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-b border-border px-1 py-3 @min-[30rem]/tools:mx-5 [@media(max-height:720px)]:py-2",
  modes: "flex flex-wrap items-center gap-0.5 rounded-xl border border-border bg-muted/70 p-1",
  mode: "rounded-lg font-medium text-muted-foreground aria-pressed:border-border/80 aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs",
  draftControls: "flex min-w-0 flex-auto flex-wrap items-center justify-end gap-1 @max-[35rem]/tools:justify-between",
  draftActions: "flex items-center gap-0.5 text-muted-foreground [&_button]:size-7 [&_svg]:size-3.5",
  draftLabel: "flex shrink-0 items-center gap-2 text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase",
  draftTitle: "text-[26px] leading-tight tracking-[-0.035em] [font-family:var(--chat-title-font,var(--welcome-font,var(--heading-font,inherit)))] [font-weight:var(--welcome-weight,500)] [overflow-wrap:anywhere]",
  draftBody: "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-2 @min-[30rem]/tools:px-6",
  draftSplit: "flex min-h-72 flex-1 flex-col gap-3 @min-[46rem]/tools:min-h-44 @min-[46rem]/tools:flex-row @min-[46rem]/tools:gap-5",
  livePreview: "min-h-0 min-w-0 flex-1 overflow-auto border-t border-border pt-3 @min-[46rem]/tools:border-t-0 @min-[46rem]/tools:border-l @min-[46rem]/tools:pt-0 @min-[46rem]/tools:pl-5",
  body: "min-h-0 flex-1 overflow-y-auto overscroll-contain p-4",
  quote:
    "max-h-32 overflow-y-auto whitespace-pre-wrap break-words border-l-2 border-primary bg-muted/40 px-3 py-2 text-xs text-muted-foreground",
  footer: "group/revision max-h-[40%] shrink-0 space-y-3 overflow-y-auto overscroll-contain px-3 pt-2 pb-4 @min-[30rem]/tools:px-5 [@media(max-height:720px)]:pb-3",
  revisionBox:
    "flex items-start gap-2 rounded-2xl border border-border-strong/80 bg-popover p-2 pl-3 shadow-[var(--composer-shadow)] focus-within:border-primary/55 focus-within:ring-3 focus-within:ring-primary/10",
  revisionField:
    "min-h-8 max-h-28 flex-1 resize-none rounded-none border-0 bg-transparent px-0 py-1.5 text-[13px] leading-5 [field-sizing:content] focus-visible:bg-transparent focus-visible:ring-0 focus:min-h-14 not-placeholder-shown:min-h-14",
  actions: "group/answer @container/answer empty:hidden flex flex-wrap items-center gap-0.5 text-muted-foreground has-[[data-app-suggestion]]:flex-nowrap",
  inlineActions: "chat-answer-actions mt-3 -ml-1.5",
  comparisonActions: "mt-auto border-t border-border pt-3",
  action: "size-8 rounded-lg pointer-coarse:size-10",
  edit: "h-8 gap-1.5 rounded-lg px-2 font-semibold text-primary hover:text-primary pointer-coarse:h-10",
  divider: "mx-1 h-3.5 border-l border-border",
  actionLabel:
    "@max-[18rem]/answer:sr-only @max-[26rem]/answer:group-has-[[data-app-suggestion]]/answer:sr-only",
  toolbar:
    "fixed z-40 flex max-w-[calc(100vw-24px)] flex-wrap gap-1 rounded-xl border border-border bg-popover p-1 shadow-popover",
  editor:
    "min-h-0 flex-1 resize-none rounded-md border-0 bg-transparent p-1 text-[15px] leading-[1.75] [font-family:var(--chat-font)] focus-visible:ring-2 focus-visible:ring-primary/25",
  hint: "text-xs leading-relaxed text-muted-foreground",
  stats:
    "mt-2 rounded-xl border border-border bg-muted/20 text-xs [&_[data-slot=disclosure-trigger]]:cursor-pointer [&_[data-slot=disclosure-trigger]]:px-3 [&_[data-slot=disclosure-trigger]]:py-2",
  statGrid:
    "grid grid-cols-2 gap-x-4 gap-y-3 p-3 [&_dt]:text-muted-foreground [&_dd]:mt-1 [&_dd]:font-medium",
};
