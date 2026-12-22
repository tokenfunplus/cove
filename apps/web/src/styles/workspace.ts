import { cn } from "@/lib/utils";

const sidebarRow = String.raw`
  flex h-9 min-w-0 justify-start gap-[11px] rounded-md border-0 bg-transparent px-2.5
  text-left text-[13px] font-[470] tracking-[-0.012em] text-foreground/85
  hover:bg-foreground/5 hover:text-foreground min-[1180px]:h-[39px] min-[1180px]:text-sm
  [&_svg]:stroke-[1.75] [&_svg]:text-muted-foreground
  aria-[current=page]:bg-accent aria-[current=page]:text-primary aria-[current=page]:font-[550]
  aria-[current=page]:[&_svg]:text-primary pointer-coarse:min-h-11
`;

const sidebarIcon = String.raw`
  inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground
  hover:bg-foreground/5 hover:text-foreground pointer-coarse:size-11
  [&_svg]:stroke-[1.75]
`;

// Tailwind recipes for workspace presentation. Semantic colors come from theme/tokens.css.
export const workspaceStyles = {
  focusSurface: "surface h-[100dvh] bg-background",
  focusWorkspace: "workspace h-full w-full overflow-hidden bg-card",
  focusBody: "workspace__body grid h-full grid-cols-1",
  focusHeader: "workspace__header relative flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2 max-[500px]:px-3",
  focusIdentity: "workspace__header-identity flex min-w-0 flex-1 items-center gap-2.5",
  focusBadge: "shrink-0 rounded-md bg-accent px-2 py-1 text-[10px] font-semibold text-primary",
  focusTitle: "masthead__title min-w-0 truncate text-xs font-medium max-[375px]:hidden",
  focusModel: "hidden max-w-[30vw] truncate border-l border-border pl-2.5 text-[11px] text-muted-foreground min-[768px]:block",
  focusUtilities: "workspace__header-utilities flex shrink-0 items-center gap-1 text-muted-foreground max-sm:gap-0",
  focusEnter: "workspace__focus-enter size-8 rounded-lg p-0 text-muted-foreground",
  focusExit: "workspace__focus-exit h-8 gap-1.5 rounded-lg px-2.5 text-xs shadow-none",
  workspace_privacyStatus: cn(String.raw`
    workspace__privacy-status h-8 gap-1.5 rounded-lg px-2 text-xs font-normal
    data-[privacy-tone=confidential]:bg-accent data-[privacy-tone=confidential]:text-primary
    data-[privacy-tone=gateway]:bg-accent data-[privacy-tone=gateway]:text-primary
    max-[1100px]:size-8 max-[1100px]:p-0 max-[1100px]:[&>span]:hidden
  `),
  mobileSidebarDialog_panel: cn(
    String.raw`mobile-sidebar-dialog__panel fixed inset-y-2.5 left-2.5 w-[min(300px,calc(100vw-35px))] rounded-[calc(var(--radius)*1.625)] border border-border shadow-popover animate-[cove-sidebar_260ms_var(--ease-out)_both]`,
  ),
  surface: cn(String.raw`
    surface h-[100dvh] p-[var(--shell-pad,18px)]
    [background:radial-gradient(_ellipse_at_10%_0%,_color-mix(in_srgb,_var(--ambient)_65%,_transparent),_transparent_45%_),_var(--background)]
    max-[1100px]:p-2.5 max-[980px]:p-0
  `),
  workspace: cn(String.raw`
    workspace h-full max-w-[1800px] m-auto border border-border rounded-[var(--shell-radius,calc(var(--radius)*2.6))] overflow-hidden bg-card
    shadow-panel max-[1100px]:rounded-[calc(var(--radius)*1.5625)] max-[980px]:border-0
    max-[980px]:rounded-none
  `),
  workspace_body: cn(String.raw`
    workspace__body h-full grid grid-cols-[var(--panel-width,254px)_minmax(0,_1fr)]
    [transition:grid-template-columns_260ms_var(--ease-out)]
    [&.workspace\_\_body--sidebar-collapsed]:grid-cols-[70px_minmax(0,_1fr)]
    max-[1100px]:grid-cols-[230px_minmax(0,_1fr)]
    max-[1100px]:[&.workspace\_\_body--sidebar-collapsed]:grid-cols-[70px_minmax(0,_1fr)]
    max-[980px]:grid-cols-1 max-[980px]:[&.workspace\_\_body--sidebar-collapsed]:grid-cols-1
  `),
  workspace_main: cn(String.raw`
    workspace__main relative min-w-0 min-h-0 flex flex-col
  `),
  conversationSidebar: cn(String.raw`
    conversation-sidebar flex min-h-0 flex-col overflow-x-hidden overflow-y-auto overscroll-contain
    border-r border-border bg-sidebar px-[13px] pb-3 min-[1180px]:px-4 min-[1180px]:pb-4
    [&.conversation-sidebar--collapsed]:px-[13px]
    [&.conversation-sidebar--collapsed_.workspace-sidebar\_\_brand]:flex-col
    [&.conversation-sidebar--collapsed_.workspace-sidebar\_\_brand]:h-auto
    [&.conversation-sidebar--collapsed_.workspace-sidebar\_\_brand]:pt-4
    [&.conversation-sidebar--collapsed_.workspace-sidebar\_\_brand]:pl-0
    [&.conversation-sidebar--collapsed_.workspace-sidebar\_\_identity_>_div:last-child]:hidden
    [&.conversation-sidebar--collapsed_.conversation-list]:hidden
    [&.conversation-sidebar--collapsed_.conversation-list\_\_search]:hidden
    [&.conversation-sidebar--collapsed_.conversation-list\_\_empty]:hidden
    [&.conversation-sidebar--collapsed_.history-toolbar]:hidden
    [&.conversation-sidebar--collapsed_.history-filter-chips]:hidden
    [&.conversation-sidebar--collapsed_.conversation-list\_\_footer-row]:flex-col
    [&.conversation-sidebar--collapsed_.conversation-list-shell_:is(button,a)_>_span]:hidden
    [&.conversation-sidebar--collapsed_.conversation-list-shell_:is(button,a)]:justify-center
    [&.conversation-sidebar--collapsed_.conversation-list-shell_:is(button,a)]:px-0
    [&.conversation-sidebar--collapsed_.conversation-list-shell_:is(button,a)]:w-full
  `),
  workspaceSidebar_brand: cn(String.raw`
    workspace-sidebar__brand mb-2.5 flex h-[60px] shrink-0 items-center justify-between gap-2 pl-[7px]
  `),
  workspaceSidebar_identity: cn(String.raw`
    workspace-sidebar__identity flex min-w-0 items-center gap-2
    [&_strong]:text-[21px] [&_strong]:font-[640] [&_strong]:tracking-[-0.045em]
  `),
  brandMark: "brand-mark size-[29px] shrink-0",
  workspaceSidebar_toggle: cn("workspace-sidebar__toggle border-0 bg-transparent p-0", sidebarIcon),
  conversationListShell: cn(String.raw`
    conversation-list-shell flex min-h-0 flex-1 flex-col
  `),
  conversationList_new: cn(String.raw`
    conversation-list__new mb-1.5 h-[39px] w-full justify-start gap-2.5 rounded-lg border-border
    bg-popover px-[9px] text-[13px] font-[550] tracking-[-0.012em] text-foreground shadow-xs
    hover:border-primary/25 hover:bg-accent min-[1180px]:text-sm pointer-coarse:h-11
  `),
  conversationList_searchToggle: cn("conversation-list__search-toggle", sidebarRow),
  conversationList_search: cn(String.raw`
    conversation-list__search flex shrink-0 items-center rounded-md pr-1.5 hover:bg-foreground/5
    focus-within:bg-popover focus-within:ring-2 focus-within:ring-ring/65 has-[input:not(:placeholder-shown)]:bg-popover
  `),
  conversationList_searchLabel: cn(String.raw`
    flex min-w-0 flex-1 cursor-text items-center gap-[10px] pl-2.5 pr-1
    [&_kbd]:whitespace-nowrap [&_kbd]:font-sans [&_kbd]:text-[11px] [&_kbd]:font-medium [&_kbd]:text-muted-foreground
  `),
  conversationList_searchInput: cn(String.raw`
    h-9 flex-1 rounded-none border-0 bg-transparent p-0 text-[13px] font-[470] tracking-[-0.012em]
    placeholder:text-foreground/85 focus-visible:bg-transparent focus-visible:ring-0
    min-[1180px]:h-[39px] min-[1180px]:text-sm pointer-coarse:min-h-11
    pointer-coarse:text-base pointer-coarse:placeholder:text-[13px]
  `),
  conversationList: cn(String.raw`
    conversation-list -mx-[5px] min-h-24 flex-1 overflow-y-auto px-[5px] py-1
  `),
  conversationList_group: "conversation-list__group mb-3",
  conversationList_sectionLabel: cn(String.raw`
    conversation-list__section-label relative mb-0.5 min-h-7 cursor-pointer gap-1.5 rounded-md px-2.5
    text-xs font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground pointer-coarse:min-h-10
  `),
  conversationRow: "conversation-row group/history-row relative",
  projectNavigation: cn("project-navigation w-full", sidebarRow),
  conversation: cn("conversation", sidebarRow, String.raw`
    h-auto min-h-[34px] w-full py-2 pr-[34px] font-[425] leading-[18px]
    min-[1180px]:h-auto min-[1180px]:min-h-[37px] pointer-coarse:pr-11
  `),
  conversation_title: "conversation__title truncate",
  conversationActions: cn(String.raw`
    conversation-actions absolute right-[3px] top-1.5
  `),
  conversationActions_trigger: cn(String.raw`
    conversation-actions__trigger size-7 p-0 border-0 bg-transparent text-muted-foreground
    shadow-none pointer-coarse:size-10
  `),
  conversationList_footer: "conversation-list__footer mt-auto shrink-0 border-t border-border pt-2",
  conversationList_footerRow: "conversation-list__footer-row flex items-center gap-0.5",
  conversationList_privacy: cn("conversation-list__privacy", sidebarIcon),
  conversationList_archiveToggle: cn("conversation-list__archive-toggle grow aria-pressed:bg-accent aria-pressed:text-primary aria-pressed:[&_svg]:text-primary", sidebarRow),
  conversationList_settings: cn("conversation-list__settings grow", sidebarRow),
  conversationList_theme: cn("conversation-list__theme", sidebarIcon),
  conversationList_feedback: cn("conversation-list__feedback", sidebarIcon),
  conversationList_empty: cn(String.raw`
    conversation-list__empty py-3.5 px-2.5 text-muted-foreground text-xs
  `),
  workspace_header: cn(String.raw`
    workspace__header relative flex min-h-[60px] max-sm:flex-wrap shrink-0 items-center gap-2 border-b border-border px-6 py-2
    max-[980px]:min-h-[54px] max-[980px]:gap-1 max-[980px]:px-3 max-sm:gap-0 max-sm:px-2
  `),
  masthead_title: cn(String.raw`
    masthead__title truncate text-base font-[560] tracking-[-0.025em] [font-family:var(--heading-font,inherit)]
    max-[1100px]:text-[15px] max-sm:text-sm
  `),
  workspace_headerIdentity: "workspace__header-identity min-w-0 flex-1 pr-2",
  workspace_headerModel: cn(String.raw`
    workspace__header-model min-w-0 shrink-0
    max-sm:has-[.model-selector\_\_fields]:order-last max-sm:has-[.model-selector\_\_fields]:basis-full
  `),
  workspace_headerUtilities: cn(String.raw`
    workspace__header-utilities flex shrink-0 items-center gap-1 text-muted-foreground
    [&>button]:rounded-lg max-sm:gap-0 max-[380px]:[&>button]:size-7
  `),
  chatActionsMenu: cn(String.raw`
    z-50 min-w-44 rounded-xl border border-border bg-popover p-1.5 text-foreground shadow-popover
    [--anchor-gap:8px] [--anchor-padding:12px]
  `),
  chatActionItem: "flex h-10 w-full justify-start gap-2 rounded-lg font-medium data-focus:bg-accent",
  themeBtn: "theme-btn size-8 rounded-lg p-0 text-muted-foreground",
  masthead_sidebarOpen: "masthead__sidebar-open mr-1 size-8 rounded-lg border-0 bg-transparent p-0 text-muted-foreground",
  workspace_privateConnection: cn(String.raw`
    workspace__private-connection size-8 rounded-lg border-0 bg-transparent p-0 shadow-none
    [&>span]:sr-only [&>svg:last-child]:hidden
  `),
  mobileSidebarDialog: cn(String.raw`
    mobile-sidebar-dialog relative z-60
  `),
  mobileSidebarDialog_backdrop: cn(String.raw`
    mobile-sidebar-dialog__backdrop fixed inset-0 bg-foreground/35 [backdrop-filter:blur(5px)]
  `),
  masthead_connection: cn(String.raw`
    masthead__connection max-[1100px]:[&>span:last-child]:sr-only
  `),
} as const;
