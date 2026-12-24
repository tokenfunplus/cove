import { cn } from "@/lib/utils";

// Tailwind recipes for models presentation. Semantic colors come from theme/tokens.css.
export const modelsStyles = {
  modelCatalogPanel:
    "w-[min(470px,calc(100vw_-_28px))] [--anchor-max-height:min(520px,65dvh)] max-h-[min(520px,65dvh)] rounded-2xl px-2 py-0 [@media(min-height:700px)]:scroll-pt-36 [@media(min-height:810px)]:scroll-pb-14",
  catalogHeader: "top-0 z-10 grid gap-2 border-b border-border/70 bg-popover px-1 pt-3 pb-2 [@media(min-height:700px)]:sticky",
  catalogFooter: "bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 border-t border-border bg-popover px-1 py-2 text-[10px] leading-relaxed text-muted-foreground [@media(min-height:810px)]:sticky",
  catalogViews: "flex w-fit items-center gap-0.5 rounded-xl border border-border/70 bg-muted/60 p-0.5",
  catalogView: "h-7 rounded-[9px] px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-popover aria-pressed:text-primary aria-pressed:shadow-sm max-[420px]:px-1.5 max-[420px]:text-[11px]",
  catalogOption: "gap-1.5 rounded-xl px-2.5 py-2",
  modelCatalogRow:
    "model-catalog-row flex min-w-0 flex-1 items-start gap-2.5 text-left",
  modelCatalogContent: "grid min-w-0 flex-1 gap-0.5",
  modelCatalogHeading:
    "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 [&_strong]:break-words [&_strong]:text-[13px] [&_strong]:font-semibold",
  modelCatalogId: "break-words text-[11px] leading-relaxed text-muted-foreground",
  modelCatalogStats:
    "flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] leading-relaxed text-muted-foreground",
  modelCatalogCapabilities:
    "flex flex-wrap gap-1 pt-0.5 [&_span]:rounded [&_span]:bg-muted [&_span]:px-1.5 [&_span]:py-0.5 [&_span]:text-[10px] [&_span]:font-medium [&_span]:text-muted-foreground",
  workspaceCompare: cn(String.raw`
    h-8 gap-1.5 rounded-lg border-transparent bg-transparent px-2.5 text-[13px] font-medium
    text-foreground/85 [&_strong]:hidden [&>svg:last-child]:hidden max-sm:w-8 max-sm:p-0
    min-[640px]:[&>span]:inline sm:border-border sm:shadow-xs
  `),
  composerTargets: "max-w-full shrink gap-1.5 rounded-lg px-1.5 text-[13px] font-medium text-foreground",
  composerPicker: "model-selector__fields min-w-0 max-w-full",
  inlinePicker: cn(String.raw`
    flex min-w-0 flex-row-reverse items-center gap-1 text-foreground
    [&_.front-select]:w-[clamp(132px,16vw,188px)] [&_.front-select]:min-w-0
    [&_label]:sr-only [&_.front-select\_\_input]:h-8 [&_.front-select\_\_input]:border-transparent
    [&_.front-select\_\_input]:bg-transparent [&_.front-select\_\_input]:pl-1.5
    [&_.front-select\_\_input]:shadow-none [&_.front-select\_\_input]:focus:border-primary/40
    [&_.front-select\_\_input-shell]:rounded-lg [&_.front-select\_\_input-shell]:hover:bg-muted
    [&_.front-select\_\_search-icon]:hidden [&_.front-select\_\_selected-value]:left-1.5
    [&_.front-select\_\_selected-value]:right-6 [&_.front-select\_\_selected-value]:text-[13px]
    [&_.front-select\_\_selected-value]:font-medium [&_.front-select\_\_toggle]:right-0
    [&_.model-option]:gap-1.5 [&_.model-option\_\_badge]:max-w-[45%] [&_.model-option\_\_badge]:truncate
  `),
  inlinePickerActions: "flex shrink-0 items-center gap-0.5 text-muted-foreground",
  modelSelector: cn(String.raw`
    model-selector relative min-w-0
  `),
  modelSelector_topline: cn(String.raw`
    model-selector__topline relative inline-flex w-full max-w-[800px] gap-2.5 items-end max-[500px]:gap-[7px]
  `),
  modelSelector_fields: cn(String.raw`
    model-selector__fields grid grid-cols-[minmax(120px,_150px)_minmax(150px,_320px)] gap-2.5 min-w-0
    [&_>_div]:min-w-0 max-[1100px]:flex-1
    max-[1100px]:grid-cols-[minmax(95px,_0.7fr)_minmax(120px,_1.3fr)] max-[500px]:gap-[7px]
    max-[500px]:grid-cols-[minmax(76px,_0.6fr)_minmax(95px,_1.4fr)]
    max-[500px]:[&_.front-select\_\_search-icon]:hidden max-[500px]:[&_.front-select\_\_selected-value]:left-2
    max-[500px]:[&_.front-select\_\_input]:pl-2
  `),
  modelSelector_providerSelect: cn(String.raw`
    model-selector__provider-select w-full h-10 py-0 px-3 text-xs
    rounded-[calc(var(--radius)*0.75)]
  `),
  modelSelector_fieldLabel: cn(String.raw`
    model-selector__field-label flex gap-2 items-center
  `),
  modelSelector_fieldState: cn(String.raw`
    model-selector__field-state flex gap-1 text-muted-foreground
    [&_svg]:animate-[cove-spin_1.4s_linear_infinite]
  `),
  modelSelector_comparisonToggle: cn(String.raw`
    model-selector__comparison-toggle h-10 py-0 px-3 bg-popover border-border shadow-none hover:translate-y-0
    rounded-[calc(var(--radius)*0.75)] whitespace-nowrap text-[11px]
    [&[aria-expanded="true"]]:text-primary [&[aria-expanded="true"]]:bg-accent
    [&_strong]:rounded-[calc(var(--radius)*0.375)] [&_strong]:text-[10px] [&_strong]:py-0.5
    [&_strong]:px-[5px] [&_strong]:bg-popover [&[aria-expanded="true"]_>_svg:last-child]:rotate-180
    max-[1100px]:[&_>_span]:hidden max-[500px]:p-2 max-[500px]:gap-1
    max-[500px]:[&_>_svg:last-child]:hidden max-[480px]:[&_>_strong]:hidden
  `),
  modelSelector_comparison: cn(String.raw`
    model-selector__comparison absolute top-full right-0 z-40 mt-2 w-[min(370px,calc(100vw_-_32px))]
    max-h-[min(52dvh,440px)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-4 shadow-popover
    [&:not([hidden])]:animate-[cove-rise_200ms_var(--ease-out)]
  `),
  modelSelector_comparisonHeading: cn(String.raw`
    model-selector__comparison-heading flex items-center justify-between pb-3 mb-3 border-b border-border text-sm font-semibold
    [&_.model-selector\_\_count]:text-xs [&_.model-selector\_\_count]:text-muted-foreground
  `),
  modelSelector_chips: cn(String.raw`
    model-selector__chips grid gap-3
  `),
  modelSelector_chip: cn(String.raw`
    model-selector__chip grid grid-cols-[minmax(0,_1fr)_auto] items-center gap-x-1 min-w-0 [&_.front-select]:min-w-0
  `),
  modelSelector_chipProvider: cn(String.raw`
    model-selector__chip-provider col-span-full mb-1.5 text-[11px] font-semibold text-muted-foreground
  `),
  modelSelector_chipRemove: cn(String.raw`
    model-selector__chip-remove size-8 shadow-none border-0 bg-transparent p-1 text-muted-foreground hover:text-destructive
  `),
  modelSelector_chipModelSelect: cn(String.raw`
    model-selector__chip-model-select h-9 py-0 text-xs
  `),
  modelSelector_addButton: cn(String.raw`
    model-selector__add-button mt-3 w-full h-9 text-xs text-primary bg-accent border-transparent shadow-none hover:translate-y-0
  `),
  modelSelector_addSearch: cn(String.raw`
    model-selector__add-search flex items-center gap-2 py-1 px-2.5 border-b border-border
    [&_input]:border-0 [&_input]:shadow-none [&_input]:bg-transparent [&_input]:px-0
    [&_input]:rounded-none [&_input]:text-xs
  `),
  modelSelector_addOptions: cn(String.raw`
    model-selector__add-options max-h-[min(180px,22dvh)] overflow-y-auto
  `),
  modelOption: cn(String.raw`
    model-option flex items-center justify-between gap-2 min-w-0 w-full
  `),
  modelOption_id: cn(String.raw`
    model-option__id flex-1 overflow-hidden text-ellipsis whitespace-nowrap
  `),
  modelOption_badge: cn(String.raw`
    model-option__badge shrink-0 text-[10px] py-[3px] px-1.5 rounded-[calc(var(--radius)*0.375)] bg-peach
    text-peach-foreground [&.model-option\_\_badge--private\_tee]:bg-accent
    [&.model-option\_\_badge--private\_tee]:text-primary [&.model-option\_\_badge--incognito]:bg-rose
    [&.model-option\_\_badge--incognito]:text-rose-foreground
  `),
  modelSelector_status: cn(String.raw`
    model-selector__status text-destructive text-[10px] [&:not(:empty)]:pt-[7px]
  `),
  modelSelector_empty: cn(String.raw`
    model-selector__empty p-3 text-muted-foreground text-[11px]
  `),
  providerRequired: cn(String.raw`
    provider-required flex items-center gap-2.5 flex-wrap py-3.5 px-4.5 [margin:14px_22px_0] border
    border-border bg-peach text-peach-foreground rounded-[calc(var(--radius)*1.0625)] text-xs shrink-0
    [&_p]:flex-1 [&_p]:min-w-[120px] [&_p]:leading-[1.7] [&_button]:text-[11px]
  `),
  providerRequired_icon: cn(String.raw`
    provider-required__icon flex
  `),
} as const;
