import { useState } from "react";
import { Plus, Search } from "lucide-react";
import type { ProviderProfile } from "@cove/api-contract";
import type { ApplicationCopy } from "@/messages";
import { modelCatalogCopy } from "@/messages/model-catalog";
import { modelsStyles } from "@/styles/models";
import { primitivesStyles } from "@/styles/primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ModelOptionLabel, modelSearchText } from "./ModelOptionLabel";
import { availableModelsForAddedTarget, type ActiveModelSet, type ModelCatalogs } from "./model-selection";
import {
  Combobox,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
  Popover,
  PopoverButton,
  PopoverPanel,
} from "@headlessui/react";

export function AddModelMenu({
  configuredProfiles,
  targets,
  targetCatalogs,
  copy,
  connectionNames,
  disabled,
  onAddModel,
}: {
  configuredProfiles: ProviderProfile[];
  targets: ActiveModelSet;
  targetCatalogs: ModelCatalogs;
  copy: ApplicationCopy;
  connectionNames: Map<string, string>;
  disabled?: boolean;
  onAddModel: (profile: ProviderProfile, modelId: string) => void;
}) {
  const [addModelQuery, setAddModelQuery] = useState("");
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
  if (!addableProfiles.length) return null;
  return (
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
  );
}
