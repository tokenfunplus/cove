// Seat order is stable even when the speaking order rotates between rounds.
export const debateSeats = [
  { line: "border-l-highlight-quote-foreground/50", role: "bg-highlight-quote-foreground/10 text-highlight-quote-foreground" },
  { line: "border-l-(--chat-accent)/55", role: "bg-(--chat-accent)/10 text-[color:color-mix(in_srgb,var(--chat-accent)_75%,var(--foreground))]" },
  { line: "border-l-primary/55", role: "bg-primary/10 text-[color:color-mix(in_srgb,var(--primary)_75%,var(--foreground))]" },
  { line: "border-l-foreground/40", role: "bg-foreground/10 text-foreground" },
];

export const debateStyles = {
  shell: "@container/debate flex min-h-0 flex-1 flex-col overflow-hidden bg-card",
  focusShell: "flex min-h-0 flex-1 flex-col overflow-hidden bg-background",
  focusHeader: "shrink-0 border-b border-border/60 bg-card px-4 py-1.5 sm:px-8",
  focusHeaderContent: "mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-4 gap-y-1",
  focusHeaderActions: "ml-auto flex max-w-full flex-wrap items-center gap-0.5",
  composerContent: "mx-auto w-full max-w-5xl space-y-2",
  focusParticipants: "order-first flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 max-sm:basis-full",
  focusParticipant: "flex min-w-0 max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-xs",
  focusParticipantActive: "bg-accent font-medium text-primary ring-1 ring-primary/15",
  focusControls: "shrink-0 px-4 py-1.5 sm:px-8",
  controlsContent: "mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-2 gap-y-1",
  status: "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5",
  focusGrid: "flex min-h-0 flex-1 flex-col",
  focusTranscript: "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8 sm:px-8",
  reading: "mx-auto w-full max-w-5xl space-y-5",
  focusTurn: "scroll-mt-5 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-7",
  focusTurnActive: "border-primary/35 ring-1 ring-primary/10",
  focusBody: "min-w-0 break-words [&>div]:text-base [&>div]:leading-[1.85] sm:[&>div]:text-[17px]",
  focusComposer: "shrink-0 bg-card px-4 py-2 sm:px-8",
  inputRow: "relative",
  interventionInput: "min-h-[52px] max-h-32 resize-none overflow-y-auto rounded-[14px] border-border-strong/75 bg-popover py-[15px] pr-13 pl-10 text-sm leading-5 shadow-(--composer-shadow) focus-visible:border-primary/55 focus-visible:ring-3 focus-visible:ring-primary/10",
  interventionSubmit: "absolute right-2.5 bottom-2.5 rounded-full",
  header: "shrink-0 px-4 pt-3 sm:px-8 sm:pt-4",
  headerContent: "mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-1 gap-y-1",
  headerSummary: "text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase",
  headerActions: "ml-auto flex max-w-full flex-wrap items-center gap-0.5 text-muted-foreground [&_button]:text-xs [&_button]:font-medium",
  headerAction: "@max-[490px]:size-8 @max-[490px]:p-0",
  topic: "mx-auto line-clamp-2 w-full max-w-5xl text-[26px] leading-[1.14] font-normal tracking-[-0.038em] [overflow-wrap:anywhere] [font-family:var(--welcome-font,var(--heading-font,Georgia,serif))] sm:text-[32px]",
  controls:
    "shrink-0 px-4 pt-1 pb-3 sm:px-8 sm:pb-4",
  grid: "grid min-h-0 flex-1 grid-cols-1 @min-[768px]/debate:grid-cols-[minmax(0,1fr)_clamp(248px,25cqw,288px)]",
  conversation: "@container flex min-h-0 min-w-0 flex-col",
  transcript:
    "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-8",
  round: "flex items-center gap-3 font-normal tracking-normal text-muted-foreground after:h-px after:flex-1 after:bg-border",
  turn: "scroll-mt-4 border-l-2 pl-4 sm:pl-[18px]",
  turnHeading: "mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]",
  role: "inline-block max-w-full rounded-md px-1.5 py-0.5 text-[11px] font-semibold [overflow-wrap:anywhere]",
  body: "min-w-0 [overflow-wrap:anywhere] [&>div]:text-sm [&>div]:leading-[1.65] @min-[760px]:[&>div]:text-[15px]",
  footer:
    "mt-1.5 -ml-1.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] text-muted-foreground [&_button]:px-1.5 [&_button]:text-[11px] [&_button]:font-medium",
  composer:
    "shrink-0 px-4 pt-1 pb-4 sm:px-8 sm:pb-5",
  notice:
    "rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm leading-relaxed text-muted-foreground",
  sessionNotice: "mt-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground",
  connectionNotice: "mt-2 text-xs leading-relaxed text-muted-foreground [&_[data-slot=disclosure-trigger]]:cursor-pointer [&_[data-slot=disclosure-trigger]]:py-1 [&_p]:pt-1",
  pending:
    "max-h-28 space-y-2 overflow-auto rounded-xl border border-primary/15 bg-accent/40 p-3 text-sm",
  inspector:
    "hidden min-h-0 overflow-y-auto border-l border-border bg-sidebar px-5 py-6 @min-[768px]/debate:block",
  section: "mb-5 space-y-3",
  briefLabel: "text-[10px] font-semibold tracking-[0.13em] text-muted-foreground uppercase",
  position:
    "block w-full rounded-xl border border-border bg-card px-3 py-3 text-left text-xs leading-relaxed hover:border-primary/35",
  dialog: "fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6",
  dialogContent:
    "max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-3xl p-4 sm:p-6",
  form: "mt-5 space-y-5 [&_fieldset]:min-w-0",
  field: "grid gap-2 text-sm font-medium",
  formRow: "grid grid-cols-1 gap-4 sm:grid-cols-2",
  seat: "min-w-0 space-y-2.5 rounded-2xl border border-border bg-muted/40 p-3.5",
  select: "w-full min-w-0 bg-popover [&_[data-slot=select-value]]:truncate",
  hint: "text-xs leading-relaxed text-muted-foreground",
  error:
    "rounded-xl border border-destructive/25 bg-destructive-muted px-4 py-3 text-sm text-destructive",
};
