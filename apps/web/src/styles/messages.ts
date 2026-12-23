import { cn } from "@/lib/utils";

// Tailwind recipes for messages presentation. Semantic colors come from theme/tokens.css.
export const messagesStyles = {
  mathInline: "[overflow-wrap:normal] [&_.katex]:text-[1.1em] [&_.katex-html]:whitespace-normal",
  mathDisplay: "max-w-full min-w-0 overflow-x-auto overflow-y-hidden py-2 [overflow-wrap:normal] focus-visible:outline-ring [&_.katex-display]:m-0 [&_.katex-display]:w-max [&_.katex-display]:min-w-full [&_.katex]:text-[1.1em] [&[data-math-source]]:whitespace-pre-wrap [&[data-math-source]]:break-words",
  assistantContent: "space-y-3",
  letterArt: "pointer-events-none float-right mb-2 ml-4 w-[42%] select-none @max-[320px]/reply:ml-2 @max-[320px]/reply:w-[33%] [mask-image:linear-gradient(to_right,transparent,black_13%,black_87%,transparent)]",
  reasoning: "group/reasoning overflow-hidden rounded-xl border border-border bg-muted/30",
  reasoningSummary: "flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-ring ",
  reasoningChevron: "shrink-0 transition-transform group-data-[state=open]/reasoning:rotate-90 motion-reduce:transition-none",
  reasoningStatus: "ml-auto text-[10px] font-normal",
  reasoningBody: "px-3 pb-3",
  codeBlock_pre: "m-0 max-w-full overflow-x-auto overscroll-x-contain whitespace-pre p-4 text-[13px] leading-[1.7] tracking-normal [tab-size:2] focus-visible:outline-ring focus-visible:-outline-offset-2",
  codeBlock_error: "px-3 pt-2 text-xs text-destructive",
  codeBlock_language: "flex min-w-0 items-center gap-2 font-mono font-medium",
  codeBlock_copy: "h-7 shrink-0 gap-1.5 rounded-lg px-2 text-xs [&_svg]:size-3.5",
  codeBlock_toolbar: "flex items-center justify-between gap-2 border-b border-border bg-muted/80 py-1.5 pr-1.5 pl-4 font-sans text-xs text-muted-foreground",
  codeBlock: "overflow-hidden rounded-xl border border-border bg-muted/45",
  markdownQuote: cn(String.raw`
    rounded-r-xl border-l-[3px] border-(--chat-accent)/60 bg-(--chat-accent)/5
    px-4 py-2.5 [&_p+p]:mt-2
  `),
  markdownTable: cn(String.raw`
    max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card
    focus-visible:outline-ring [&_table]:w-full [&_table]:border-collapse [&_table]:text-[0.91em]
    [&_table]:tabular-nums [&_table]:leading-normal [&_th]:bg-muted [&_th]:font-semibold
    [&_:is(th,td)]:min-w-20 [&_:is(th,td)]:px-3.5 [&_:is(th,td)]:py-2.5 [&_:is(th,td)]:align-top
    [&_:is(th,td)]:[overflow-wrap:break-word]
    [&_tbody_tr]:border-t [&_tbody_tr]:border-border [&_tbody_tr:nth-child(even)]:bg-muted/30
  `),
  message: cn(String.raw`
    message w-full max-w-(--chat-width) mx-auto mt-0 mb-8 min-w-0 [&.message--user]:flex
    [&.message--user]:items-end [&.message--user]:flex-col [&.message--user]:gap-2 [&.message--user]:mb-1
    [&.message--assistant]:@container/reply
  `),
  message_role: cn(String.raw`
    message__role message__role--assistant byline @container/byline flex flex-wrap items-center
    gap-x-2 gap-y-1 text-muted-foreground
  `),
  responseTrigger: cn(String.raw`
    h-auto min-h-8 max-w-full justify-start gap-2 rounded-lg px-1.5 py-1
    text-left whitespace-normal font-normal text-muted-foreground
  `),
  message_pendingIdentity: "inline-flex min-h-8 max-w-full items-center gap-2 px-1.5 py-1",
  message_identity: "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]",
  message_provider: "inline-flex min-w-0 items-center gap-1 text-xs",
  message_roleName: cn(String.raw`
    message__role-name line-clamp-2 min-w-0 text-sm font-semibold tracking-[-0.018em] text-foreground
  `),
  message_timestamp: cn(String.raw`
    message__timestamp text-[11px] text-muted-foreground ml-auto tabular-nums
  `),
  message_promptTools: "flex max-w-full flex-wrap items-center justify-end gap-1 text-muted-foreground -mt-1.5",
  message_promptAction: "size-7 rounded-lg text-muted-foreground pointer-coarse:size-10",
  message_files: "flex max-w-full flex-wrap justify-end gap-2",
  message_file: cn(String.raw`
    h-auto max-w-full gap-2.5 rounded-xl border-border bg-popover px-3 py-2
    text-left text-[13px] font-medium whitespace-normal shadow-xs
  `),
  message_fileIcon: "grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-primary",
  message_bubble: cn(String.raw`
    message__bubble max-w-[min(88%,550px)] py-3 px-[17px] rounded-[19px_19px_6px_19px]
    bg-(--chat-bubble) text-foreground whitespace-pre-wrap text-[15px] leading-[1.58] tracking-[-0.012em]
    max-[767px]:max-w-[94%] max-[767px]:text-sm empty:hidden
  `),
  message_body: cn(String.raw`
    message__body [overflow-wrap:anywhere] break-normal [&.message\_\_body--pending]:flex
    [&.message\_\_body--pending]:items-center [&.message\_\_body--pending]:gap-2
    [&.message\_\_body--pending]:py-2.5 [&.message\_\_body--pending]:px-0
    [&.message\_\_body--pending]:text-xs [&.message\_\_body--pending]:text-muted-foreground
  `),
  message_markdown: cn(String.raw`
    message__markdown text-foreground text-[15px] min-[1180px]:text-base leading-[1.7] tracking-[-0.008em]
    [font-family:var(--chat-font)] [&_strong]:font-semibold [&_em]:[font-synthesis-style:auto] [&_p]:text-pretty
    [&_>_*_+_*]:mt-3 [&_>_*_+_:is(h1,h2,h3)]:mt-6 [&_>_:is(h1,h2,h3)_+_p]:mt-2
    [&_:is(h1,h2,h3)]:[font-family:var(--chat-title-font,var(--heading-font,inherit))]
    [&_:is(h1,h2,h3)]:leading-[1.35] [&_:is(h1,h2,h3)]:tracking-[-0.03em]
    [&_:is(h1,h2,h3)]:font-semibold [&_:is(h1,h2,h3)]:text-pretty
    [&_h1]:text-[1.42em] [&_h2]:text-[1.24em] [&_h3]:text-[1.1em]
    [:is(.message--assistant,[data-draft-preview])_&>:is(h1,h2):first-child]:[font-family:var(--chat-title-font,var(--welcome-font,var(--heading-font,inherit)))]
    [:is(.message--assistant,[data-draft-preview])_&>:is(h1,h2):first-child]:[font-weight:var(--welcome-weight,550)]
    [:is(.message--assistant,[data-draft-preview])_&>:is(h1,h2):first-child]:text-[clamp(25px,5cqw,36px)]
    [:is(.message--assistant,[data-draft-preview])_&>:is(h1,h2):first-child]:leading-[1.14]
    [:is(.message--assistant,[data-draft-preview])_&>:is(h1,h2):first-child]:tracking-[-0.04em]
    [&_ul]:pl-5 [&_ol]:pl-6 [&_ul]:list-disc [&_ol]:list-decimal [&_li]:pl-1
    [&_li_+_li]:mt-1.5 [&_li::marker]:text-[color:var(--chat-accent)] [&_ol_li::marker]:font-semibold
    [&_:not(pre)_>_code]:bg-muted [&_:not(pre)_>_code]:rounded-md [&_:not(pre)_>_code]:py-0.5
    [&_:not(pre)_>_code]:px-[5px] [&_:not(pre)_>_code]:text-[0.87em] [&_:not(pre)_>_code]:font-medium
  `),
  message_privacyToggle: cn(String.raw`
    message__privacy-toggle h-7 mt-3 gap-1.5 px-1.5 -ml-1.5 rounded-md border-0 bg-transparent
    text-[11px] font-medium text-muted-foreground shadow-none hover:bg-muted hover:text-foreground
    [&[aria-expanded="true"]_svg:last-child]:rotate-180
  `),
  message_privacyFootnote: cn(String.raw`
    message__privacy-footnote mt-1 border-l-2 border-border-strong pl-3 py-1 text-xs leading-relaxed
    text-foreground [&_strong]:font-medium
  `),
  message_privacyFootnote_src: cn(String.raw`
    message__privacy-footnote__src mt-1 text-[11px] text-muted-foreground
  `),
  message_snapshot: cn(String.raw`
    message__snapshot mt-2 border-t border-border text-muted-foreground
    [&[data-state=open]_.message\_\_snapshot-chevron]:rotate-180 [&_>_[data-slot=disclosure-trigger]]:flex [&_>_[data-slot=disclosure-trigger]]:items-center
    [&_>_[data-slot=disclosure-trigger]]:justify-between [&_>_[data-slot=disclosure-trigger]]:gap-3 [&_>_[data-slot=disclosure-trigger]]:py-2 [&_>_[data-slot=disclosure-trigger]]:list-none
     [&_>_[data-slot=disclosure-trigger]:hover]:text-foreground
    [&_>_[data-slot=disclosure-trigger]:focus-visible]:outline-ring
  `),
  message_snapshotSummary: cn(String.raw`
    message__snapshot-summary flex min-w-0 items-center gap-2 [&_svg]:shrink-0
    [&_>_span:last-child]:flex [&_>_span:last-child]:flex-wrap [&_>_span:last-child]:items-baseline
    [&_>_span:last-child]:gap-x-2 [&_>_span:last-child]:min-w-0 [&_strong]:text-[11px] [&_strong]:font-medium
    [&_small]:text-[11px] [&_small]:truncate
  `),
  message_snapshotSecurity: cn(String.raw`
    message__snapshot-security flex shrink-0 items-center gap-1.5 text-[10px]
  `),
  message_snapshotDetails: cn(String.raw`
    message__snapshot-details rounded-lg border border-border bg-popover px-3.5 py-2.5 text-xs
    [&_dl]:m-0 [&_dl_>_div]:grid [&_dl_>_div]:grid-cols-[minmax(66px,25%)_minmax(0,1fr)]
    [&_dl_>_div]:gap-3 [&_dl_>_div]:py-1 [&_dt]:text-muted-foreground [&_dd]:text-foreground
    [&_dd]:m-0 [&_dd]:[overflow-wrap:anywhere]
  `),
  message_snapshotNotice: cn(String.raw`
    message__snapshot-notice mt-2 grid gap-1 border-t border-border pt-2 text-[11px] leading-relaxed
    [&_span]:font-medium [&_small]:text-[11px]
  `),
  message_state: cn(String.raw`
    message__state p-3 bg-peach text-peach-foreground rounded-[calc(var(--radius)*0.75)] text-xs
  `),
  message_generationProgress: cn(String.raw`
    message__generation-progress flex flex-wrap items-center gap-2 py-1 px-0 text-xs text-muted-foreground
  `),
} as const;
