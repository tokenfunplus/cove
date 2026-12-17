import { BlindToggle } from "../studio/Arena";
import {
  ModelOptionLabel,
  modelSearchText,
} from "@/components/providers/ModelOptionLabel";
import { connectionLabel } from "@/lib/provider-presets";
import { ModelPresets } from "./ModelPresets";
import { ModelPicker } from "./ModelPicker";
import { modelCatalogCopy } from "@/messages/model-catalog";
import { modelsStyles } from "@/styles/models";
import { primitivesStyles } from "@/styles/primitives";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  type ActiveModelSet,
  type ActiveSelection,
  availableModelsForAddedTarget,
  isDuplicateModelTarget,
  providerSelectionStatus,
  type ModelCatalogs,
  type ModelCatalogState,
} from "@/components/providers/model-selection";
import { FrontSelect } from "@/components/ui/front-select";
import { type ApplicationCopy, englishConversationCopy } from "@/messages";
import { type ProviderProfile } from "@cove/api-contract";
import {
  Combobox,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
  Popover,
  PopoverButton,
  PopoverPanel,
} from "@headlessui/react";
import { ChevronDown, Columns2, GitCompareArrows, HardDrive, Plus, Search, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ModelBrandIcon } from "./ModelBrandIcon";

const emptyCatalog: ModelCatalogState = { status: "idle", models: [] };

export function ModelSelector({
  workspace = false,
  composerHost,
  onOpenLocalModels,
  profiles,
  activeProviderId,
  activeModelId,
  activeModelSet = [],
  catalog,
  catalogs,
  onProviderChange,
  onModelChange,
  onTargetModelChange,
  onAddModel,
  onRemoveModel,
  onApplyModelSet,
  trailingAction,
  disabled = false,
  copy = englishConversationCopy,
}: {
  workspace?: boolean;
  composerHost?: HTMLDivElement | null;
  onOpenLocalModels?: () => void;
  profiles: ProviderProfile[];
  activeProviderId: string;
  activeModelId: string;
  activeModelSet?: ActiveModelSet;
  catalog: ModelCatalogState;
  catalogs?: ModelCatalogs;
  onProviderChange: (providerId: string) => void;
  onModelChange: (modelId: string) => void;
  onTargetModelChange?: (targetIndex: number, modelId: string, providerId?: string) => void;
  onAddModel?: (profile: ProviderProfile, modelId: string) => void;
  onRemoveModel?: (target: ActiveSelection) => void;
  onApplyModelSet?: (targets: ActiveModelSet) => void;
  trailingAction?: ReactNode;
  disabled?: boolean;
  copy?: ApplicationCopy;
}) {
  const comparisonButton = useRef<HTMLButtonElement>(null);
  const [editingTargetIndex, setEditingTargetIndex] = useState(0);
  const [addModelQuery, setAddModelQuery] = useState("");
  const configuredProfiles = profiles.filter((profile) => profile.configured);
  const connectionNames = new Map(profiles.map(profile => [
    profile.id, profile.configured ? connectionLabel(profile, configuredProfiles) : profile.name.trim(),
  ]));
  const targets =
    activeModelSet.length > 0
      ? activeModelSet
      : activeProviderId && activeModelId
        ? [{ providerId: activeProviderId, modelId: activeModelId }]
        : [];
  const targetCatalogs: ModelCatalogs =
    catalogs ?? (activeProviderId ? { [activeProviderId]: catalog } : {});
  const unified = onApplyModelSet && catalogs;
  // The recovery action focuses the primary picker. Offer the first unavailable
  // target there, while each failed chip can be repaired in any order.
  const needsRepair = targets.map((target) => {
    const status = providerSelectionStatus(
      configuredProfiles.find((profile) => profile.id === target.providerId),
      targetCatalogs[target.providerId] ?? emptyCatalog,
      target.modelId,
    );
    return status !== "ready" && status !== "catalog-loading";
  });
  const repairIndex = unified ? needsRepair.indexOf(true) : -1;
  const selectedTargetIndex =
    repairIndex >= 0
      ? repairIndex
      : Math.min(editingTargetIndex, Math.max(targets.length - 1, 0));
  const selectedTarget = targets[selectedTargetIndex];
  const selectedProfile = configuredProfiles.find(
    (profile) => profile.id === selectedTarget?.providerId,
  );
  const selectedCatalog: ModelCatalogState = selectedTarget
    ? (targetCatalogs[selectedTarget.providerId] ?? emptyCatalog)
    : emptyCatalog;
  const selectedModelUnavailable =
    selectedCatalog.status === "ready" &&
    selectedTarget?.modelId !== "" &&
    !selectedCatalog.models.includes(selectedTarget?.modelId ?? "");
  const activeModelInvalid =
    Boolean(selectedProfile) &&
    (!selectedTarget?.modelId || selectedModelUnavailable);
  const modelPlaceholder =
    selectedCatalog.status === "loading"
      ? selectedTarget?.modelId || copy.loadingModels
      : selectedCatalog.status === "error"
        ? copy.modelsUnavailable
        : copy.selectModel;
  const addableProfiles = configuredProfiles
    .map((profile) => ({
      profile,
      models: availableModelsForAddedTarget(
        profile,
        targets,
        targetCatalogs[profile.id],
      ),
    }))
    .filter((entry) => entry.models.length > 0);
  const normalizedAddModelQuery = addModelQuery.trim().toLocaleLowerCase();
  const filteredAddableProfiles = addableProfiles
    .map(({ profile, models }) => ({
      profile,
      models: normalizedAddModelQuery
        ? models.filter((modelId) =>
            modelSearchText(
              modelId,
              targetCatalogs[profile.id]?.metadata?.[modelId],
            )
              .toLocaleLowerCase()
              .includes(normalizedAddModelQuery),
          )
        : models,
    }))
    .filter((entry) => entry.models.length > 0);
  const handleTargetChange =
    onTargetModelChange ??
    ((targetIndex: number, modelId: string) => {
      if (targetIndex === 0) onModelChange(modelId);
    });

  function connectionsFor(targetIndex: number) {
    if (!unified) return;
    return {
      profiles: configuredProfiles,
      currentName: connectionNames.get(targets[targetIndex]?.providerId ?? ""),
      catalogs: targetCatalogs,
      otherTargets: targets.filter((_, index) => index !== targetIndex),
      choose: (target: ActiveSelection) => {
        setEditingTargetIndex(targetIndex);
        if (targets[targetIndex] && onTargetModelChange) {
          onTargetModelChange(targetIndex, target.modelId, target.providerId);
        } else {
          const next = targets.slice();
          next[targetIndex] = target;
          onApplyModelSet(next);
        }
      },
    };
  }

  const canChoose = configuredProfiles.some(profile => targetCatalogs[profile.id]?.models.length);
  // Keep one picker and one selection state when moving between the main
  // composer and a page without one (setup, archived history or loading).
  const primary = composerHost && targets.length > 1 && repairIndex < 0 ? (
    <Button type="button" size="sm" variant="ghost" className={modelsStyles.composerTargets}
      disabled={disabled} onClick={() => comparisonButton.current?.click()}
      title={targets.map(target => target.modelId).join(", ")}>
      {targets.map(({ modelId, providerId }, index) => (
        <ModelBrandIcon key={providerId + ":" + index} modelId={modelId}
          owner={targetCatalogs[providerId]?.metadata?.[modelId]?.owner}
          className="size-4 max-sm:[&:nth-child(n+3)]:hidden max-[360px]:[&:nth-child(2)]:hidden" />
      ))}
      {targets.length} models
      <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
    </Button>
  ) : (
    <div
      onKeyDown={event => {
        // Choosing a model with Enter must never send a pending draft.
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
      }}
      className={workspace && unified
        ? modelsStyles.composerPicker
        : cn(modelsStyles.modelSelector_fields, unified && "block w-[min(400px,42vw)] flex-1 min-w-0")}
    >
      {!unified && <FrontSelect
        ariaLabel={copy.provider}
        className={modelsStyles.modelSelector_providerSelect}
        label={copy.provider}
        options={configuredProfiles.map((profile) => ({
          value: profile.id,
          label: connectionNames.get(profile.id) ?? profile.name,
          group: profile.kind === "local" ? "On this Mac" : "Connected Providers",
        }))}
        placeholder={copy.selectProvider}
        value={selectedTarget?.providerId ?? ""}
        onValueChange={onProviderChange}
        disabled={
          disabled || targets.length > 1 || configuredProfiles.length === 0
        }
      />}
      <ModelPicker
        key={selectedTargetIndex}
        compact={workspace && Boolean(unified)}
        ariaLabel={copy.model}
        label={unified ? "Model & provider" : copy.model}
        connections={connectionsFor(selectedTargetIndex)}
        copy={copy}
        providerId={selectedTarget?.providerId ?? ""}
        models={selectedCatalog.models}
        metadata={selectedCatalog.metadata}
        showPrivacyMode={selectedProfile?.kind === "nearai"}
        placeholder={modelPlaceholder}
        value={selectedTarget?.modelId ?? ""}
        unavailableModels={selectedCatalog.models.filter(
          (model) =>
            selectedTarget &&
            isDuplicateModelTarget(
              targets,
              { providerId: selectedTarget.providerId, modelId: model },
              selectedTargetIndex,
            ),
        )}
        onValueChange={(modelId) =>
          handleTargetChange(selectedTargetIndex, modelId)
        }
        disabled={
          disabled ||
          (unified ? !canChoose : !selectedTarget ||
          selectedCatalog.status !== "ready" ||
          !selectedCatalog.models.length)
        }
      />
    </div>
  );
  return (
    <div
      className={cn(modelsStyles.modelSelector, "model-selector--nearai")}
      data-catalog-status={selectedCatalog.status}
      data-selection-valid={activeModelInvalid ? "false" : "true"}
    >
      <div className={cn(modelsStyles.modelSelector_topline, workspace && "flex items-center")}>
        {composerHost ? createPortal(primary, composerHost) : primary}
        {!workspace && onOpenLocalModels && <Button variant="ghost" size="sm" className="h-10 max-md:hidden" disabled={disabled} onClick={onOpenLocalModels}>On this Mac</Button>}
        <Popover className="static shrink-0">
          <PopoverButton
            ref={comparisonButton}
            as={Button}
            variant={workspace ? "ghost" : "outline"}
            aria-label={`${copy.modelComparison}, ${targets.length} / 4`}
            className={cn(modelsStyles.modelSelector_comparisonToggle,
              workspace && modelsStyles.workspaceCompare,
              workspace && targets.length > 1 && "bg-accent text-primary",
            )}
            title={copy.modelComparison}
            disabled={disabled}
            type="button"
          >
            {workspace ? <Columns2 aria-hidden="true" strokeWidth={1.8} /> :
              <GitCompareArrows aria-hidden="true" size={17} strokeWidth={1.8} />}
            <span>{workspace ? copy.compare : copy.modelComparison}</span>
            <strong aria-label={`${targets.length} / 4`}>
              {targets.length}/4
            </strong>
            <ChevronDown aria-hidden="true" size={15} strokeWidth={1.8} />
          </PopoverButton>
          <PopoverPanel
            as="section"
            aria-label={copy.activeModelSet}
            className={cn(modelsStyles.modelSelector_comparison,
              workspace && "static mt-0 [--anchor-gap:10px] [--anchor-padding:12px]")}
            anchor={workspace ? "bottom end" : undefined}
            unmount={false}
          >
            <div className={modelsStyles.modelSelector_comparisonHeading}>
              <span>{copy.activeModelSet}</span>
              <span
                aria-label={`${targets.length} / 4`}
                className="model-selector__count"
              >
                {targets.length}/4
              </span>
            </div>
            {workspace && onOpenLocalModels && (
              <Button variant="ghost" type="button" size="sm" className="mb-3" disabled={disabled} onClick={onOpenLocalModels}>
                <HardDrive aria-hidden="true" />On this Mac
              </Button>
            )}
            {workspace && <BlindToggle/>}
            {onApplyModelSet && (
              <ModelPresets
                targets={targets}
                catalogs={targetCatalogs}
                profiles={configuredProfiles}
                disabled={disabled}
                onApply={onApplyModelSet}
              />
            )}
            <div className={modelsStyles.modelSelector_chips} role="list">
              {targets.map((target, targetIndex) => {
                const profileName = connectionNames.get(target.providerId) ?? target.providerId;
                const chipCatalog = targetCatalogs[target.providerId] ?? emptyCatalog;
                const unavailable = needsRepair[targetIndex];
                const connections = workspace || unavailable ? connectionsFor(targetIndex) : undefined;
                return (
                  <span
                    className={cn(
                      modelsStyles.modelSelector_chip,
                      `model-selector__chip${targetIndex === selectedTargetIndex ? " model-selector__chip--editing" : ""}`,
                    )}
                    key={`${target.providerId}:${target.modelId}:${targetIndex}`}
                    role="listitem"
                  >
                    <span className={modelsStyles.modelSelector_chipProvider}>
                      {profileName}
                      {unavailable && " · Unavailable"}
                    </span>
                    <ModelPicker
                      ariaLabel={`${copy.model}: ${profileName} ${target.modelId}`}
                      copy={copy}
                      providerId={target.providerId}
                      connections={connections}
                      models={chipCatalog.models}
                      metadata={chipCatalog.metadata}
                      showPrivacyMode={
                        configuredProfiles.find(
                          (profile) => profile.id === target.providerId,
                        )?.kind === "nearai"
                      }
                      className={modelsStyles.modelSelector_chipModelSelect}
                      placeholder={copy.selectModel}
                      value={target.modelId}
                      onValueChange={(modelId) => {
                        setEditingTargetIndex(targetIndex);
                        handleTargetChange(targetIndex, modelId);
                      }}
                      unavailableModels={chipCatalog.models.filter((model) =>
                        isDuplicateModelTarget(
                          targets,
                          { providerId: target.providerId, modelId: model },
                          targetIndex,
                        ),
                      )}
                      disabled={
                        disabled ||
                        (connections
                          ? !canChoose
                          : chipCatalog.status !== "ready" || !chipCatalog.models.length)
                      }
                    />
                    {onRemoveModel && targets.length > 1 ? (
                      <Button
                        variant="outline"
                        aria-label={`${copy.removeModel}: ${profileName} ${target.modelId}`}
                        className={modelsStyles.modelSelector_chipRemove}
                        disabled={disabled}
                        onClick={() => onRemoveModel(target)}
                        title={copy.removeModel}
                        type="button"
                      >
                        <X aria-hidden="true" size={15} strokeWidth={2} />
                      </Button>
                    ) : null}
                  </span>
                );
              })}
              {targets.length === 0 ? (
                <p className={modelsStyles.modelSelector_empty}>
                  {copy.selectProvider}
                </p>
              ) : null}
            </div>
            {onAddModel && targets.length < 4 && addableProfiles.length > 0 ? (
              <Popover className="model-selector__add-menu">
                <PopoverButton
                  onClick={() => setAddModelQuery("")}
                  as={Button}
                  variant="outline"
                  className={modelsStyles.modelSelector_addButton}
                  disabled={disabled}
                  type="button"
                >
                  <Plus aria-hidden="true" size={16} strokeWidth={2} />
                  {copy.addModel}
                </PopoverButton>
                <PopoverPanel
                  className={primitivesStyles.modelSelector_addMenuItems}
                >
                  {({ close }) => (
                    <div
                      onKeyDownCapture={(event) => {
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          close();
                        }
                      }}
                    >
                      <Combobox
                        value={null}
                        onChange={(
                          selection: {
                            profile: ProviderProfile;
                            modelId: string;
                          } | null,
                        ) => {
                          if (!selection) return;
                          onAddModel(selection.profile, selection.modelId);
                          setEditingTargetIndex(targets.length);
                          setAddModelQuery("");
                          close();
                        }}
                        immediate
                        nullable
                      >
                        <div className={modelsStyles.modelSelector_addSearch}>
                          <Search
                            aria-hidden="true"
                            size={13}
                            strokeWidth={1.8}
                          />
                          <ComboboxInput
                            as={Input}
                            autoFocus
                            aria-label={copy.searchModels}
                            onChange={(event) =>
                              setAddModelQuery(event.target.value)
                            }
                            placeholder={copy.searchModels}
                          />
                        </div>
                        <ComboboxOptions
                          static
                          className={modelsStyles.modelSelector_addOptions}
                        >
                          <p className="px-3 py-2 text-[10px] text-muted-foreground">
                            {modelCatalogCopy.catalogNotice}
                          </p>
                          {filteredAddableProfiles.length > 0 ? (
                            filteredAddableProfiles.map(
                              ({ profile, models }) => (
                                <div
                                  aria-label={connectionNames.get(profile.id)}
                                  className="model-selector__add-provider"
                                  key={profile.id}
                                  role="group"
                                >
                                  <span
                                    className={
                                      primitivesStyles.modelSelector_addProviderName
                                    }
                                  >
                                    {connectionNames.get(profile.id)}
                                  </span>
                                  {models.map((modelId) => (
                                    <ComboboxOption
                                      key={modelId}
                                      value={{ profile, modelId }}
                                      className={
                                        primitivesStyles.modelSelector_addOption
                                      }
                                    >
                                      <ModelOptionLabel
                                        copy={copy}
                                        modelId={modelId}
                                        metadata={
                                          targetCatalogs[profile.id]
                                            ?.metadata?.[modelId]
                                        }
                                        showPrivacyMode={
                                          profile.kind === "nearai"
                                        }
                                      />
                                      <Plus
                                        aria-hidden="true"
                                        size={14}
                                        strokeWidth={2}
                                      />
                                    </ComboboxOption>
                                  ))}
                                </div>
                              ),
                            )
                          ) : (
                            <p className={modelsStyles.modelSelector_empty}>
                              {copy.noMatchingModels}
                            </p>
                          )}
                        </ComboboxOptions>
                      </Combobox>
                    </div>
                  )}
                </PopoverPanel>
              </Popover>
            ) : null}
          </PopoverPanel>
        </Popover>
        {trailingAction}
      </div>
      <div className={cn(modelsStyles.modelSelector_status, workspace && "sr-only")} aria-live="polite">
        {selectedCatalog.status === "error" ? copy.modelsUnavailable : null}
        {selectedCatalog.status === "ready" &&
        selectedCatalog.models.length === 0
          ? copy.noModels
          : null}
        {selectedModelUnavailable ? copy.modelUnavailable : null}
      </div>
    </div>
  );
}
