import type { ActiveSelection, ModelCatalogs } from "./model-selection";
import { connectionLabel } from "@/lib/provider-presets";
import { useRef, useState, type ComponentProps } from "react";
import { Description, Field } from "@headlessui/react";
import { Columns2, HardDrive, Network, SlidersHorizontal, Star, X } from "lucide-react";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ModelOptionLabel, modelSearchText } from "./ModelOptionLabel";
import { modelsStyles } from "@/styles/models";
import { cn } from "@/lib/utils";
import { modelCatalogCopy } from "@/messages/model-catalog";
import {
  useModelPreferences,
  sameModel,
} from "@/hooks/providers/use-model-preferences";
import { browseModels, defaultCatalogFilter } from "@/lib/models/catalog";
import type { ApplicationCopy } from "@/messages";
import type { ProviderModelMetadata, ProviderProfile } from "@cove/api-contract";

const FrontSelect = lazyPanel(
  "filter options",
  async () => (await import("@/components/ui/front-select")).FrontSelect,
);

type Props = Omit<
  ComponentProps<typeof SearchableSelect>,
  "options" | "searchable" | "notice" | "panel" | "panelSearchRef"
> & {
  compact?: boolean;
  onCompare?: () => void;
  providerId: string;
  models: string[];
  metadata?: Record<string, ProviderModelMetadata>;
  copy: ApplicationCopy;
  showPrivacyMode?: boolean;
  unavailableModels?: string[];
  connections?: {
    profiles: ProviderProfile[];
    currentName?: string;
    catalogs: ModelCatalogs;
    choose: (target: ActiveSelection) => void;
    otherTargets: ActiveSelection[];
  };
};
export function ModelPicker({
  compact = false,
  onCompare,
  providerId,
  models,
  metadata,
  copy,
  showPrivacyMode,
  connections,
  unavailableModels = [],
  onValueChange,
  ...props
}: Props) {
  const { preferences, toggleFavorite, remember } = useModelPreferences();
  const [filter, setFilter] = useState(defaultCatalogFilter);
  const [filterOpen, showFilters] = useState(false);
  const anchor = useRef<HTMLDivElement>(null!);
  const returnToPicker = useRef(false);
  const panelSearch = useRef<HTMLInputElement>(null);
  const selected = { providerId, modelId: props.value };
  const favorite = preferences.favorites.some((item) =>
    sameModel(item, selected),
  );
  const sources = connections
    ? connections.profiles.map(profile => ({
        providerId: profile.id,
        name: connectionLabel(profile, connections.profiles),
        models: connections.catalogs[profile.id]?.models ?? [],
        metadata: connections.catalogs[profile.id]?.metadata,
        showPrivacyMode: profile.kind === "nearai",
        local: profile.kind === "local",
      }))
    : [{ providerId, name: "", models, metadata, showPrivacyMode, local: false }];
  const filtered = sources.flatMap(source =>
    browseModels(source.models, source.metadata, source.providerId, preferences, filter)
      .map(item => ({
        ...item, source, hidden: false,
        group: filter.view === "recent" ? "Recently selected" : item.group,
      })),
  );
  // Group the merged catalog across connections, preserving catalog order
  // within each group and the global selection order for recent models.
  function position({ id, group, source }: (typeof filtered)[number]) {
    if (group === "Favorites") return -1;
    if (group === "Recently selected") {
      return preferences.recent.findIndex(p => p.providerId === source.providerId && p.modelId === id);
    }
    return preferences.recent.length + Number(source.local);
  }
  filtered.sort((a, b) => position(a) - position(b));
  // A model ID can occur on several connections. Resolve the selected option
  // against this render's catalog instead of parsing an untrusted identifier.
  const valueFor = (target: ActiveSelection) => connections
    ? JSON.stringify([target.providerId, target.modelId]) : target.modelId;
  const modified =
    filter.view !== "all" ||
    !!filter.capability ||
    !!filter.minimumContext ||
    !!filter.maximumPrice;
  // A saved connection can lose its key. Keep its label for display only,
  // outside the configured sources used for search and replacement.
  const currentSource = sources.find(source => source.providerId === providerId) ?? {
    providerId, name: connections?.currentName || providerId, models: [], metadata: undefined, showPrivacyMode, local: false,
  };
  const Container = connections ? Field : "div";
  const options = [...filtered];
  if (props.value && !filtered.some(item => item.id === props.value && item.source === currentSource)) {
    options.push({id: props.value, favorite, group: "Current selection", hidden: true, source: currentSource});
  }
  const views = (
    <div className={modelsStyles.catalogViews} role="group" aria-label="Browse models">
      {(["all", "favorites", "recent"] as const).map((view) => (
        <Button
          role="button"
          key={view}
          variant="ghost"
          type="button"
          size="xs"
          aria-pressed={filter.view === view}
          className={modelsStyles.catalogView}
          onClick={() => setFilter((current) => ({ ...current, view }))}
        >
          {view === "all" ? "All models" : view === "favorites" ? "Favorites" : "Recent"}
        </Button>
      ))}
    </div>
  );
  return (
    <Container className={compact ? modelsStyles.inlinePicker : "relative min-w-0"} data-model-picker>
      {connections && props.value && (
        <Description hidden>Selected connection is {currentSource.name}.</Description>
      )}
      <div ref={anchor} className="min-w-0 rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
        tabIndex={compact ? -1 : undefined} role={compact ? "group" : undefined}
        aria-label={compact ? "Model picker" : undefined}>
      <SearchableSelect
        {...props}
        value={valueFor(selected)}
        onValueChange={value => {
          const item = filtered.find(({id,source}) => valueFor({providerId:source.providerId, modelId:id}) === value);
          if (!item) return;
          const target = {providerId:item.source.providerId, modelId:item.id};
          remember(target);
          if (connections) connections.choose(target);
          else onValueChange(item.id);
        }}
        panelClassName={modelsStyles.modelCatalogPanel}
        panelSearchRef={panelSearch}
        optionClassName={modelsStyles.catalogOption}
        panel={({ search, count, close }) => ({
          header: (
            <div className={modelsStyles.catalogHeader}>
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm font-semibold">Choose a model</strong>
                <span aria-live="polite" className="mr-auto rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
                  {count}<span className="sr-only"> matches</span>
                </span>
                <Button role="button" variant="ghost" type="button" size="icon-xs" aria-label="Close model picker" onClick={close}>
                  <X aria-hidden="true" />
                </Button>
              </div>
              {search}
              <div className="flex items-center justify-between gap-2">
                {views}
                {props.label && (
                  <Button role="button" variant="outline" type="button" size="icon-sm"
                    className={modified ? "text-primary" : "text-muted-foreground"}
                    aria-label="More model filters"
                    onClick={() => { close(); showFilters(true); }}
                  >
                    <SlidersHorizontal aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
          ),
          footer: (
            <div className={modelsStyles.catalogFooter}>
              {onCompare && (
                <Button role="button" size="xs" type="button" variant="ghost" className="gap-1.5 text-primary"
                  onClick={() => { close(); onCompare(); }}>
                  <Columns2 aria-hidden="true" /> Compare models
                </Button>
              )}
              <span title={modelCatalogCopy.catalogNotice}>Provider catalog · USD / 1M tokens</span>
            </div>
          ),
        })}
        searchPlaceholder={copy.searchModels}
        emptyText={copy.noMatchingModels}
        options={options.map(({source, id, group, hidden, favorite}) => {
          const target = {providerId:source.providerId, modelId:id};
          const details = source.metadata?.[id];
          const label = {modelId:id, metadata:details, copy, showPrivacyMode:source.showPrivacyMode};
          return {
            value: valueFor(target),
            group: connections && group === "All models"
              ? source.local ? "On this Mac" : "Connected Providers"
              : group,
            groupIcon: connections && group === "All models"
              ? source.local ? <HardDrive aria-hidden="true" size={13} /> : <Network aria-hidden="true" size={13} />
              : undefined,
            hidden,
            keywords: source.name + " " + modelSearchText(id,details),
            displayLabel: details?.name ?? id,
            selectedLabel: <span className="flex w-full min-w-0 flex-1 items-center gap-2">
              {connections && props.label && !compact && <span className="max-w-[42%] shrink-0 truncate text-xs text-muted-foreground">{source.name}</span>}
              <ModelOptionLabel compact {...label} />
            </span>,
            label: <span className="flex items-start gap-2">
              {connections && <span className="sr-only">{source.name},</span>}{" "}
              <ModelOptionLabel {...label} providerName={source.name} />
            </span>,
            action: (
              <Button
                role="button"
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-pressed={favorite}
                aria-label={"Favorite " + id + (source.name ? " on " + source.name : "")}
                title={favorite ? "Remove from favorites" : "Add to favorites"}
                onClick={event => {
                  // Removing this row must not leave keyboard focus on the document body.
                  if (filter.view === "favorites" && favorite && event.currentTarget.matches(":focus")) {
                    panelSearch.current?.focus();
                  }
                  toggleFavorite(target);
                }}
                className="text-muted-foreground hover:text-primary"
              >
                <Star aria-hidden="true" className={cn("size-4", favorite && "fill-current text-peach-foreground")} />
              </Button>
            ),
            disabled: connections
              ? connections.otherTargets.some(other => sameModel(target, other))
              : unavailableModels.includes(id),
          };
        })}
      />
      </div>
      {props.label && (
        <Popover open={filterOpen} onOpenChange={showFilters}>
          {compact ? <PopoverAnchor virtualRef={anchor} /> : <div className="absolute right-0 -top-1 flex items-center gap-1">
          <Button
            variant="ghost"
            type="button"
            className="size-6 p-0"
            disabled={props.disabled || !props.value}
            aria-label={
              favorite
                ? "Remove model from favorites"
                : "Add model to favorites"
            }
            aria-pressed={favorite}
            title={
              favorite
                ? "Remove model from favorites"
                : "Add model to favorites"
            }
            onClick={() => toggleFavorite(selected)}
          >
            <Star
              className={`size-3 ${favorite ? "fill-primary text-primary" : ""}`}
              aria-hidden="true"
            />
          </Button>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                type="button"
                className={`size-6 p-0 ${modified ? "text-primary" : ""}`}
                title="Filter models"
                aria-label="Filter models"
                disabled={props.disabled}
              >
                <SlidersHorizontal className="size-3" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
          </div>}
            <PopoverContent
              onEscapeKeyDown={() => { returnToPicker.current = true; }}
              onCloseAutoFocus={compact ? event => {
                event.preventDefault();
                // The combobox opens immediately on focus. Return keyboard
                // users to its group and leave pointer destinations alone.
                if (returnToPicker.current) anchor.current?.focus({ preventScroll: true });
                returnToPicker.current = false;
              } : undefined}
              aria-label="Model filters"
              className="grid gap-3 text-xs"
            >
              {views}
              <FrontSelect
                label="Capability"
                value={filter.capability || "any"}
                onValueChange={(value) => setFilter((current) => ({
                  ...current,
                  capability: value === "any" ? "" : value,
                }))}
                className="h-9 rounded-lg bg-background"
                panelClassName="z-[120]"
                optionClassName="py-2 text-xs"
                options={[
                  { value: "any", label: "Any capability" },
                  ...[
                    "image_input", "audio_input", "tools", "json_mode",
                    "structured_outputs", "reasoning",
                  ].map((capability) => ({
                    value: capability,
                    label: modelCatalogCopy[capability as keyof typeof modelCatalogCopy],
                  })),
                ]}
              />
              <FrontSelect
                label="Minimum context"
                value={String(filter.minimumContext)}
                onValueChange={(value) => setFilter((current) => ({
                  ...current,
                  minimumContext: Number(value),
                }))}
                className="h-9 rounded-lg bg-background"
                panelClassName="z-[120]"
                optionClassName="py-2 text-xs"
                options={[0, 32000, 128000, 200000, 1000000].map((count) => ({
                  value: String(count),
                  label: count ? count.toLocaleString("en-US") + " tokens" : "Any context length",
                }))}
              />
              <label className="grid gap-1">
                Maximum input and output price ($ / 1M tokens)
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={filter.maximumPrice}
                  onChange={(event) =>
                    setFilter((current) => ({
                      ...current,
                      maximumPrice: event.target.value,
                    }))
                  }
                />
              </label>
              <p className="text-muted-foreground">
                {filtered.length} matching {filtered.length === 1 ? "model" : "models"}. Models with missing details
                are excluded by the corresponding filters.
              </p>
              <Button
                variant="outline"
                size="xs"
                onClick={() => setFilter(defaultCatalogFilter)}
              >
                Clear filters
              </Button>
            </PopoverContent>
        </Popover>
      )}
    </Container>
  );
}
