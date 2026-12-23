import { cn } from "@/lib/utils";

// Tailwind recipes for welcome presentation. Semantic colors come from theme/tokens.css.
export const welcomeStyles = {
  conversationWelcome: cn(String.raw`
    conversation-welcome mx-auto w-full max-w-[756px] px-[13px] pb-4
    animate-[cove-rise_450ms_var(--ease-out)_both] max-sm:px-2.5
    [@media(max-height:_620px)]:pb-1
  `),
  heading: cn(String.raw`
    flex flex-col items-center gap-3 text-center
    @min-[560px]/welcome:flex-row-reverse @min-[560px]/welcome:gap-1 @min-[560px]/welcome:text-left
    [@media(max-height:_620px)]:justify-center
  `),
  artwork: cn(String.raw`
    w-full min-w-0 @min-[560px]/welcome:flex-1 [@media(max-height:_620px)]:hidden
  `),
  conversationWelcome_title: cn(String.raw`
    conversation-welcome__title text-balance text-[length:var(--heading-size,clamp(26px,8cqw,36px))]
    [font-family:var(--welcome-font,var(--heading-font,inherit))]
    [font-weight:var(--welcome-weight,500)] leading-[1.07] tracking-[-0.043em]
    @min-[560px]/welcome:max-w-[6em] @min-[560px]/welcome:text-[length:var(--heading-size,clamp(36px,6.6cqw,48px))]
    [@media(max-height:_620px)]:max-w-none [@media(max-height:_620px)]:text-center [@media(max-height:_620px)]:text-3xl
  `),
  suggestionSlot: cn(String.raw`
    @container/starters mx-auto w-full max-w-[780px] px-[25px] max-[767px]:px-3.5
    min-h-[92px] max-[688px]:min-h-[108px] max-[384px]:min-h-[120px] [@media(max-height:_620px)]:min-h-0
  `),
  conversationSuggestions: cn(String.raw`
    conversation-suggestions grid grid-cols-2 gap-2 pt-3
    @max-[660px]/starters:[&>:last-child:nth-child(odd)]:col-span-2
    @min-[660px]/starters:grid-flow-col @min-[660px]/starters:auto-cols-fr @min-[660px]/starters:grid-cols-none
    @min-[660px]/starters:gap-3 [@media(max-height:_620px)]:pt-0
  `),
  suggest: cn(String.raw`
    suggest h-auto min-h-11 min-w-0 justify-start gap-2 whitespace-normal rounded-xl border-transparent
    bg-muted/65 px-3 py-2 text-left text-[13px] font-[480] leading-4 tracking-[-0.01em]
    text-foreground/90 hover:border-border-strong hover:bg-muted hover:text-foreground
    [&_svg]:text-primary [&:nth-child(2)_svg]:text-success [&:nth-child(3)_svg]:text-foreground/75
    @min-[660px]/starters:min-h-20 @min-[660px]/starters:flex-col @min-[660px]/starters:items-start
    @min-[660px]/starters:justify-between @min-[660px]/starters:py-3.5 @min-[660px]/starters:[&_svg]:size-[18px]
    @max-[375px]/starters:gap-1.5 @max-[375px]/starters:px-2 @max-[375px]/starters:text-xs
    [@media(max-height:_620px)]:min-h-10 [@media(max-height:_620px)]:flex-row
    [@media(max-height:_620px)]:items-center [@media(max-height:_620px)]:justify-start
    [@media(max-height:_620px)]:px-2 [@media(max-height:_620px)]:py-1 [@media(max-height:_620px)]:text-xs
  `),
  example: cn(String.raw`
    flex h-auto w-full items-center justify-start gap-3 whitespace-normal rounded-lg
    px-2.5 py-2.5 text-left text-[13px] font-medium
  `),
  conversationEmptyState: cn(String.raw`
    conversation-empty-state flex items-center justify-center flex-col gap-3.5 m-auto p-8 text-center
    max-w-[480px] [&_>_p:not(.eyebrow)]:text-muted-foreground [&_>_p:not(.eyebrow)]:text-[13px]
    [&_>_p:not(.eyebrow)]:leading-[1.7]
  `),
  emptyState_mark: cn(String.raw`
    empty-state__mark w-[70px] h-[70px] text-primary
  `),
} as const;
