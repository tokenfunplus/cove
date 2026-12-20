import { cn } from "@/lib/utils";

export const dialogStyles = {
  conversationDialog: cn(String.raw`
    conversation-dialog relative z-70
  `),
  conversationDialog_backdrop: cn(String.raw`
    conversation-dialog__backdrop fixed inset-0 bg-foreground/40 [backdrop-filter:blur(7px)]
  `),
  conversationDialog_viewport: cn(String.raw`
    conversation-dialog__viewport fixed inset-0 flex items-center justify-center overflow-y-auto p-6
    max-[767px]:p-2.5 z-10
  `),
  conversationDialog_panel: cn(String.raw`
    conversation-dialog__panel w-full max-w-[460px] max-h-[calc(100dvh_-_48px)] overflow-y-auto p-7
    border border-border rounded-[calc(var(--radius)*1.75)] bg-card text-foreground shadow-popover
    [&_>_h2]:text-[21px] [&_>_h2]:mb-3 [&_>_p]:text-xs [&_>_p]:leading-[1.8]
    [&_>_p]:text-muted-foreground [&_form]:grid [&_form]:gap-3 [&_form]:mt-[15px] [&_form]:text-xs
    [&_form_>_label]:grid [&_form_>_label]:gap-[9px] max-[767px]:p-[23px]
    max-[767px]:rounded-[calc(var(--radius)*1.4375)] max-[767px]:max-h-[calc(100dvh_-_20px)]
    [&.privacy-status-panel]:p-0 [&.privacy-status-panel]:w-full [&.privacy-status-panel]:max-w-[430px]
    [&.privacy-status-panel]:h-full [&.privacy-status-panel]:max-h-none
    [&.privacy-status-panel]:overflow-hidden animate-[cove-rise_230ms_var(--ease-out)_both]
  `),
  conversationDialog_actions: cn(String.raw`
    conversation-dialog__actions flex justify-end flex-wrap gap-2 mt-6
  `),
  confirmationDialog_icon: cn(String.raw`
    confirmation-dialog__icon grid place-items-center w-11 h-11 mb-4.5 text-peach-foreground bg-peach
    rounded-[calc(var(--radius)*1)]
  `),
  confirmationDialog_confirm: cn(String.raw`
    confirmation-dialog__confirm bg-primary text-primary-foreground border-0
    [&.confirmation-dialog\_\_confirm--danger]:text-destructive
    [&.confirmation-dialog\_\_confirm--danger]:bg-destructive-muted
  `),
} as const;
