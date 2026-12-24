import { cn } from "@/lib/utils";

const replySurface = cn(String.raw`
  flex w-full min-w-0 flex-col rounded-[14px] border border-border bg-popover
  px-3.5 pb-3 pt-3 shadow-xs @min-[620px]/comparison:px-[18px] @min-[620px]/comparison:pt-4
  @min-[860px]/comparison:px-5 @min-[860px]/comparison:pb-3.5
`);

// Respond to the available reading width, including the space left by the workbench.
export const comparisonStyles = {
  replySurface,
  modelComparisonGrid: cn(String.raw`
    model-comparison-grid @container/comparison max-w-[1040px] mx-auto mb-6 min-w-0
  `),
  modeSwitcher: "inline-flex rounded-xl border border-border bg-sidebar p-[3px] gap-0.5",
  mode: cn(String.raw`
    h-7 rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:bg-card/70
    aria-pressed:border-border aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs
    @max-[400px]/comparison:px-2 @max-[340px]/comparison:[&_svg]:hidden pointer-coarse:min-h-10
  `),
  headerAction: cn(String.raw`
    rounded-lg px-2.5 text-xs font-medium text-foreground
    @max-[400px]/comparison:px-2 pointer-coarse:min-h-11
  `),
  answerLetter: "grid size-8 place-items-center rounded-[10px] bg-accent font-semibold text-primary",
  switcher: cn(String.raw`
    model-comparison-grid__switcher mb-2.5 grid grid-cols-2 gap-1 rounded-xl border border-border bg-sidebar p-1
    @min-[620px]/comparison:hidden
  `),
  switcherItem: cn(String.raw`
    flex min-w-0 items-center justify-center gap-1.5 rounded-lg border-transparent px-2
    text-xs text-muted-foreground data-[state=checked]:border-transparent
    data-[state=checked]:bg-popover data-[state=checked]:font-medium
    data-[state=checked]:text-primary data-[state=checked]:shadow-xs
    hover:text-foreground pointer-coarse:min-h-11
  `),
  switcherIcon: "size-4 @max-[320px]/comparison:hidden",
  modelComparisonGrid_cards: cn(String.raw`
    model-comparison-grid__cards grid grid-cols-1 gap-4 items-stretch
    @min-[620px]/comparison:grid-cols-2
  `),
  modelComparisonGrid_page: cn(String.raw`
    model-comparison-grid__page min-w-0 relative flex
    @max-[620px]/comparison:data-[viewed=false]:hidden
  `),
  modelAnswerCard: cn(replySurface, String.raw`
    model-answer-card transition-colors motion-reduce:transition-none
    [&.model-answer-card--selected]:border-primary [&.model-answer-card--selected]:bg-primary/[.035]
  `),
  modelAnswerCard_header: cn(String.raw`
    model-answer-card__header -ml-1.5 mb-3 min-w-0
  `),
  modelAnswerCard_selected: cn(String.raw`
    model-answer-card__selected ml-1.5 mt-1 inline-flex items-center gap-1 rounded-md
    bg-accent px-2 py-1 text-xs font-medium text-primary
  `),
  modelAnswerCard_body: cn(String.raw`
    model-answer-card__body flex min-w-0 flex-1 flex-col gap-4
    [&_.message\_\_markdown]:text-[15px] [&_.message\_\_markdown]:leading-[1.69]
    [&_.message\_\_markdown>:is(h1,h2):first-child]:[font-family:var(--chat-title-font,var(--welcome-font,var(--heading-font,inherit)))]
    [&_.message\_\_markdown>:is(h1,h2):first-child]:[font-weight:var(--welcome-weight,550)]
    [&_.message\_\_markdown>:is(h1,h2):first-child]:text-[clamp(21px,3cqw,24px)]
    [&_.message\_\_markdown>:is(h1,h2):first-child]:leading-tight
    [&_.message\_\_markdown>:is(h1,h2):first-child]:tracking-[-0.035em]
  `),
  modelAnswerCard_actions: cn(String.raw`
    model-answer-card__actions mt-4 flex flex-wrap items-center justify-end gap-2
    border-t border-border pt-3 empty:hidden
  `),
  pick: cn(String.raw`
    pick ml-auto rounded-lg border-border px-2.5 text-xs font-medium text-primary
    hover:border-primary/50 hover:bg-accent hover:text-primary pointer-coarse:min-h-11
    aria-pressed:cursor-default aria-pressed:border-primary/20 aria-pressed:bg-accent
    aria-pressed:hover:bg-accent @max-[345px]/answer:mt-1 @max-[345px]/answer:w-full
  `),
  modelComparisonGrid_spec: cn(String.raw`
    model-comparison-grid__spec mb-3 flex flex-wrap items-center justify-between gap-2
    text-xs text-muted-foreground
  `),
  context: cn(String.raw`
    flex min-w-0 items-center gap-1.5
    [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-primary
    [&_strong]:font-medium [&_strong]:text-foreground
  `),
  contextStack: "flex-wrap gap-x-1 gap-y-1",
  viewing: "min-w-0 flex-1 text-xs text-muted-foreground [&>span:first-child]:text-[11px]",
  useViewed: "rounded-lg border-primary/30 bg-accent px-2 text-xs font-medium text-primary hover:text-primary pointer-coarse:min-h-10",
  skip: "conversation-panel__skip-context hover:text-primary pointer-coarse:min-h-10",
} as const;
