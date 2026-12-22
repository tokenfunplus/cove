import { cn } from "@/lib/utils";

// Tailwind recipes for welcome presentation. Semantic colors come from theme/tokens.css.
export const welcomeStyles = {
  conversationWelcome: cn(String.raw`
    conversation-welcome mx-auto w-full max-w-[760px] px-6 pb-4 text-center
    animate-[cove-rise_450ms_var(--ease-out)_both] max-sm:px-3
    [@media(max-height:_620px)]:pb-1 [@media(max-height:_620px)]:[&_img]:hidden
  `),
  conversationWelcome_title: cn(String.raw`
    conversation-welcome__title mt-3 text-[length:var(--heading-size,clamp(30px,3.6vw,44px))]
    [font-family:var(--welcome-font,var(--heading-font,inherit))]
    [font-weight:var(--welcome-weight,500)] leading-[1.18] tracking-[-0.043em]
    max-sm:text-[clamp(25px,7.7vw,32px)]
  `),
  conversationSuggestions: cn(String.raw`
    conversation-suggestions mx-auto flex min-h-10 w-full flex-wrap justify-center gap-2.5
    px-4 pt-3 max-sm:gap-2 max-sm:pt-1 [@media(max-height:_620px)]:pt-0
  `),
  suggest: cn(String.raw`
    suggest h-9 gap-2 rounded-full border-border bg-card px-3.5 text-[13px] font-[450]
    text-foreground/85 shadow-xs hover:border-border-strong hover:bg-muted
    max-sm:gap-1.5 max-sm:px-3 max-sm:text-xs
    [&_svg]:text-primary [&:nth-child(2)_svg]:text-success
    [&:nth-child(3)_svg]:text-muted-foreground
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
