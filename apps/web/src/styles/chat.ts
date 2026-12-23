import { cn } from "@/lib/utils";

// Tailwind recipes for chat presentation. Semantic colors come from theme/tokens.css.
export const chatStyles = {
  followUps: cn(String.raw`
    mt-3 flex flex-wrap items-center gap-2 @container/follow
    motion-safe:animate-[cove-unfold_180ms_var(--ease-out)_both]
    [&>button:first-child_svg:first-child]:text-primary [&>button:nth-child(2)_svg:first-child]:text-success
  `),
  followUp: cn(String.raw`
    h-auto min-h-[34px] max-w-full gap-1.5 whitespace-normal rounded-lg border-transparent bg-muted/65
    px-3 py-1.5 text-[13px] font-[470] text-foreground/85
    hover:border-primary/25 hover:bg-accent hover:text-primary
    @max-[380px]/follow:px-2.5 @max-[380px]/follow:text-xs @max-[380px]/follow:[&_svg:last-child]:hidden
    pointer-coarse:min-h-11
  `),
  activity: cn(String.raw`
    my-2 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground
  `),
  wave: cn(String.raw`
    inline-flex h-5 items-center gap-[3px] text-primary
    [&>span]:h-2 [&>span]:w-[3px] [&>span]:rounded-full [&>span]:bg-current
    [&>span:nth-child(2n)]:h-3 [&>span:nth-child(3)]:h-4
    motion-safe:[&>span]:animate-[cove-wave_1.35s_ease-in-out_infinite]
    [&>span:nth-child(2)]:[animation-delay:-1.2s] [&>span:nth-child(3)]:[animation-delay:-1.05s]
    [&>span:nth-child(4)]:[animation-delay:-.9s] [&>span:nth-child(5)]:[animation-delay:-.75s]
  `),
  focusMessages: cn(String.raw`
    px-4 py-0 pb-5 max-[767px]:px-3 max-[767px]:py-0 max-[767px]:pb-4
    [&>:first-child]:mt-5 max-[767px]:[&>:first-child]:mt-4
    [&_.model-comparison-grid]:w-full [&_.model-comparison-grid]:max-w-[1680px]
    [&_.message]:max-w-(--chat-focus-width)
    [&_.message\_\_markdown]:text-[16px] [&_.message\_\_markdown]:leading-[1.85]
    [&_.model-answer-card\_\_body_.message\_\_markdown]:text-[15px]
    [&_.model-answer-card\_\_body_.message\_\_markdown]:leading-[1.85]
    [&_.model-answer-card\_\_header]:sticky [&_.model-answer-card\_\_header]:top-0
    [&_.model-answer-card\_\_header]:z-10 [&_.model-answer-card\_\_header]:bg-popover
  `),
  focusComposer: cn(String.raw`
    max-w-[1200px] [padding:3px_16px_6px]
    [&_textarea]:min-h-8 [&_textarea]:max-h-[min(144px,20dvh)]
    [&_textarea]:w-0 [&_textarea]:flex-1 [&_textarea]:py-1 [&_textarea]:leading-6
    max-[767px]:[padding:6px_12px_max(8px,env(safe-area-inset-bottom))]
  `),
  focusComposerBox: "flex flex-wrap items-end gap-2 rounded-xl px-2 py-1.5 max-sm:gap-1 max-sm:px-1.5 max-sm:[&_textarea]:px-0.5",
  focusNoteBand: "max-w-[1200px] px-4 py-1 max-[767px]:px-3",
  focusNoteInner: "gap-2 py-0",
  focusNoteText: "text-[11px] leading-4",
  focusNoteAction: "h-7 px-2 text-[11px]",
  noteBand_cta: "note-band__cta h-8 shrink-0 rounded-lg px-2 text-xs font-medium text-primary",
  conversationPanel: cn(String.raw`
    conversation-panel relative flex flex-1 min-w-0 min-h-0 flex-col
  `),
  messageList: cn(String.raw`
    message-list flex-1 min-h-0 overflow-y-auto overscroll-contain py-7 px-[clamp(20px,_4vw,_60px)]
    [background-image:var(--chat-pattern,none)] [background-size:var(--chat-pattern-size,auto)]
    [&.message-list--empty]:[background-image:var(--surface-pattern,none)] [&.message-list--empty]:bg-size-[48px_48px]
    [&.message-list--empty]:flex [&.message-list--empty]:flex-col [&.message-list--empty]:justify-start
    max-[767px]:py-5.5 max-[767px]:px-4.5
  `),
  conversationPanel_empty: cn(String.raw`
    conversation-panel__empty m-auto p-7.5 text-muted-foreground
  `),
  conversationPanel_archived: cn(String.raw`
    conversation-panel__archived py-3 px-6 bg-peach text-peach-foreground text-xs
  `),
  generationStop: cn(String.raw`
    generation-stop h-7 gap-1.5 rounded-md px-2 text-muted-foreground hover:bg-muted hover:text-foreground
  `),
  generationStop_label: cn(String.raw`
    generation-stop__label text-[11px]
  `),
  conversationPanel_latest: cn(String.raw`
    conversation-panel__latest absolute left-[50%] [transform:translateX(-50%)]
    rounded-full bg-popover shadow-popover z-10 whitespace-nowrap
    enabled:active:[transform:translateX(-50%)_scale(0.98)]
  `),
  generationComposer: cn(String.raw`
    generation-composer w-full max-w-[780px] [align-self:center] shrink-0 [padding:10px_25px_14px]
    [&_textarea]:block [&_textarea]:min-h-13 [&_textarea]:max-h-[min(180px,_22dvh)]
    [&_textarea]:field-sizing-content [&_textarea]:resize-none [&_textarea]:p-0 [&_textarea]:border-0
    [&_textarea]:rounded-none [&_textarea]:shadow-none [&_textarea]:bg-transparent
    [&_textarea]:text-base [&_textarea]:leading-6 [&_textarea]:tracking-[-0.01em]
    max-[767px]:[padding:10px_14px_max(12px,_env(safe-area-inset-bottom))]
  `),
  generationComposer_box: cn(String.raw`
    generation-composer__box @container border border-border-strong/70 bg-popover px-3.5 pt-4 pb-3
    rounded-[clamp(14px,calc(var(--radius)*2),24px)]
    [box-shadow:var(--composer-shadow)] transition-[box-shadow,border-color,translate]
    focus-within:border-primary/55 focus-within:ring-3 focus-within:ring-primary/7
    [&>label]:sr-only [&_textarea]:px-1.5 max-sm:px-2.5 max-sm:pb-2.5
  `),
  generationComposer_bar: cn(String.raw`
    generation-composer__bar mt-2 flex min-w-0 items-center justify-between gap-2 text-muted-foreground
  `),
  composerBox: cn(String.raw`
    rounded-[clamp(14px,calc(var(--radius)*1.75),20px)] border-border-strong/60 px-3 pt-3.5 pb-2.5
    focus-within:border-primary/45 focus-within:ring-2 focus-within:ring-primary/5
    max-sm:px-2 max-sm:pt-3 max-sm:pb-2
  `),
  composerToolbar: cn(String.raw`
    mt-1.5 flex-wrap @max-[440px]:gap-1
    [&>div:has([data-model-picker])]:ml-auto [&>div:has([data-model-picker])]:flex-[1_1_212px]
    @min-[440px]:[&>div:has([data-model-picker])]:max-w-[290px]
    [&_.model-selector]:flex-1 [&_.front-select]:flex-1
    @max-[440px]:[&_.front-select\_\_selected-value]:text-xs
  `),
  composerActions: cn(String.raw`
    shrink-0 @max-[440px]:gap-0 @max-[440px]:[&>button]:size-7.5
  `),
  composerDelivery: cn(String.raw`
    justify-center gap-x-1.5 [&>label]:ml-1 @max-[370px]/delivery:gap-x-0.5
  `),
  generationComposer_contextNote: cn(String.raw`
    generation-composer__context-note text-muted-foreground text-[10px] tracking-[0.01em]
  `),
  generationComposer_send: cn(String.raw`
    generation-composer__send w-[35px] h-[35px] p-0 bg-primary text-primary-foreground border-0
    rounded-full enabled:hover:bg-primary-hover disabled:opacity-65 [&_svg]:size-[19px]
    enabled:hover:brightness-95
  `),
  generationComposer_mode: cn(String.raw`
    generation-composer__mode text-[11px] text-muted-foreground inline-flex items-center gap-[5px] [&_>_span]:w-[5px] [&_>_span]:h-[5px]
    [&_>_span]:rounded-full [&_>_span]:bg-primary
  `),
  localOnly: cn(String.raw`
    relative h-4 w-7 cursor-pointer rounded-full border-0 bg-muted-foreground/45
    after:absolute after:left-0.5 after:size-3 after:rounded-full after:bg-primary-foreground
    after:shadow-xs after:transition-transform data-[state=checked]:after:translate-x-3
    data-[state=unchecked]:after:bg-popover [&>span]:hidden
  `),
  noteBand: "note-band mx-auto w-full max-w-[780px] shrink-0 px-6 max-sm:px-3",
  noteBand_inner: "note-band__inner flex items-center gap-2 px-1 pt-2",
  noteBand_text: "note-band__text min-w-0 flex-1 text-[13px] leading-5 text-muted-foreground max-sm:text-xs",
} as const;
