import type { ActiveSelection, ModelCatalogs } from "./model-selection";
import { connectionLabel } from "@/lib/provider-presets";
import { useState, type ComponentProps } from "react";
import { Description, Field } from "@headlessui/react";
import { SlidersHorizontal, Star } from "lucide-react";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ModelOptionLabel, modelSearchText } from "./ModelOptionLabel";
import { modelsStyles } from "@/styles/models";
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
  "options" | "searchable" | "notice"
> & {
  compact?: boolean;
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
      }))
    : [{ providerId, name: "", models, metadata, showPrivacyMode }];
  const filtered = sources.flatMap(source =>
    browseModels(source.models, source.metadata, source.providerId, preferences, filter)
      .map(item => ({ ...item, source, hidden: false })),
  );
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
    providerId, name: connections?.currentName || providerId, models: [], metadata: undefined, showPrivacyMode,
  };
  const Container = connections ? Field : "div";
  const options = [...filtered];
  if (props.value && !filtered.some(item => item.id === props.value && item.source === currentSource)) {
    options.push({id: props.value, favorite, group: "Current selection", hidden: true, source: currentSource});
  }
  return (
    <Container className={compact ? modelsStyles.inlinePicker : "relative min-w-0"} data-model-picker>
      {connections && props.value && (
        <Description hidden>Selected connection is {currentSource.name}.</Description>
      )}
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
        notice={modelCatalogCopy.catalogNotice}
        searchPlaceholder={copy.searchModels}
        emptyText={copy.noMatchingModels}
        options={options.map(({source, id, group, hidden, favorite}) => {
          const target = {providerId:source.providerId, modelId:id};
          const details = source.metadata?.[id];
          const label = {modelId:id, metadata:details, copy, showPrivacyMode:source.showPrivacyMode};
          return {
            value: valueFor(target),
            group: connections ? source.name + (group === "All models" ? "" : " · " + group) : group,
            hidden,
            keywords: source.name + " " + modelSearchText(id,details),
            displayLabel: details?.name ?? id,
            selectedLabel: <span className="flex w-full min-w-0 flex-1 items-center gap-2">
              {connections && props.label && !compact && <span className="max-w-[42%] shrink-0 truncate text-xs text-muted-foreground">{source.name}</span>}
              <ModelOptionLabel compact {...label} />
            </span>,
            label: <span className="flex items-start gap-2">
              {connections && <span className="sr-only">{source.name},</span>}{" "}
              <ModelOptionLabel {...label} />
              {favorite && <Star aria-label="Favorite" className="mt-2 size-3 shrink-0 fill-primary text-primary" />}
            </span>,
            disabled: connections
              ? connections.otherTargets.some(other => sameModel(target, other))
              : unavailableModels.includes(id),
          };
        })}
      />
      {props.label && (
        <div className={compact ? modelsStyles.inlinePickerActions : "absolute right-0 -top-1 flex items-center gap-1"}>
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
          <Popover>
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
            <PopoverContent
              aria-label="Model filters"
              className="grid gap-3 text-xs"
            >
              <div className="flex gap-1">
                {(["all", "favorites", "recent"] as const).map((view) => (
                  <Button
                    key={view}
                    variant="ghost"
                    size="xs"
                    aria-pressed={filter.view === view}
                    className={filter.view === view ? "bg-accent text-accent-foreground" : undefined}
                    onClick={() =>
                      setFilter((current) => ({ ...current, view }))
                    }
                  >
                    {view === "all"
                      ? "All models"
                      : view === "favorites"
                        ? "Favorites"
                        : "Recent"}
                  </Button>
                ))}
              </div>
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
        </div>
      )}
    </Container>
  );
}
