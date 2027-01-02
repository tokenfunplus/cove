import { useRef } from "react";
import { useUpdateSettings } from "@/api/hooks/useSettings";

import {
  activeModelSetFromWorkspaceSettings,
  availableModelsForAddedTarget,
  isDuplicateModelTarget,
  type ActiveSelection,
  type ActiveModelSet,
  type ModelCatalogs,
} from "@/components/providers/model-selection";
import { providerErrorMessage } from "@/components/providers/provider-feedback";
import { type GenerationState } from "@/hooks/chat/use-generation-state";
import { type WorkspaceState } from "@/hooks/workspace/use-workspace-state";
import { type WorkspaceUi } from "@/hooks/workspace/use-workspace-ui";
import { type ApplicationCopy } from "@/messages";
import {
  type ProviderProfile,
  type WorkspaceSettings,
} from "@cove/api-contract";

type Dependencies = Pick<GenerationState, "isSending"> &
  Pick<
    WorkspaceState,
    | "setActiveModelSet"
    | "activeModelSet"
    | "settings"
    | "setSettings"
    | "providerProfiles"
  > &
  Pick<WorkspaceUi, "setFeedback"> & {
    catalogs: ModelCatalogs;
    copy: ApplicationCopy;
  };

export function useModelSelection({
  isSending,
  setActiveModelSet,
  setFeedback,
  activeModelSet,
  catalogs,
  copy,
  settings,
  setSettings,
  providerProfiles,
}: Dependencies) {
  const updateSettings = useUpdateSettings(settings);
  const selectionRevisionRef = useRef(0);
  const pickerBase = useRef<WorkspaceSettings | undefined>(undefined);

  function handleProviderChange(providerId: string) {
    if (isSending) {
      return;
    }
    selectionRevisionRef.current += 1;
    pickerBase.current = providerId ? settings : undefined;
    setActiveModelSet(providerId ? [{ providerId, modelId: "" }] : []);
    setFeedback(undefined);
  }

  async function handleApplyModelSet(targets: ActiveModelSet) {
    if (
      isSending ||
      !targets.length ||
      targets.length > 4 ||
      targets.some(
        (target, index) =>
          !providerProfiles.some(
            (profile) => profile.id === target.providerId && profile.configured,
          ) ||
          catalogs[target.providerId]?.status !== "ready" ||
          !catalogs[target.providerId]?.models.includes(target.modelId) ||
          isDuplicateModelTarget(targets, target, index),
      )
    )
      return false;
    const revision = ++selectionRevisionRef.current;
    try {
      const updated = await updateSettings({
        ...settings,
        active_model_set: targets.map((target) => ({
          provider_id: target.providerId,
          model_id: target.modelId,
        })),
      });
      if (revision !== selectionRevisionRef.current) return;
      setSettings(updated);
      setActiveModelSet(
        activeModelSetFromWorkspaceSettings(updated, providerProfiles),
      );
      setFeedback(undefined);
      return true;
    } catch (error) {
      if (revision !== selectionRevisionRef.current) return;
      setFeedback(providerErrorMessage(error, copy));
      return false;
    }
  }

  async function handleModelChange(modelId: string) {
    await handleTargetModelChange(0, modelId);
  }

  // Repair one slot at a time even if other catalogs have also failed.
  // A whole saved combination still needs every target to be available.
  async function handleTargetModelChange(targetIndex: number, modelId: string, providerId?: string) {
    const target = activeModelSet[targetIndex];
    if (isSending || !target) return;
    const nextTarget = { providerId: providerId ?? target.providerId, modelId };
    const targetCatalog = catalogs[nextTarget.providerId];
    if (
      !providerProfiles.some(profile => profile.id === nextTarget.providerId && profile.configured) ||
      targetCatalog?.status !== "ready" ||
      !targetCatalog.models.includes(modelId)
    ) {
      return;
    }
    if (isDuplicateModelTarget(activeModelSet, nextTarget, targetIndex)) {
      setFeedback(copy.modelAlreadyInComparison);
      return;
    }
    const revision = ++selectionRevisionRef.current;
    // A picker can stay open across a focus refresh. Preserve its initial
    // revision so completing it cannot silently replace a concurrent choice.
    const original = target.modelId ? settings : pickerBase.current ?? settings;
    try {
      const nextModelSet = activeModelSet.map((candidate, index) =>
        index === targetIndex ? nextTarget : candidate,
      );
      const updated = await updateSettings({
        ...original,
        active_model_set: nextModelSet.map((candidate) => ({
          provider_id: candidate.providerId,
          model_id: candidate.modelId,
        })),
      }, original);
      if (revision !== selectionRevisionRef.current) return;
      pickerBase.current = undefined;
      setSettings(updated);
      setActiveModelSet(
        activeModelSetFromWorkspaceSettings(updated, providerProfiles),
      );
      setFeedback(undefined);
    } catch (error) {
      if (revision !== selectionRevisionRef.current) return;
      pickerBase.current = undefined;
      setFeedback(providerErrorMessage(error, copy));
    }
  }

  async function handleAddModel(profile: ProviderProfile, modelId: string) {
    const availableModels = availableModelsForAddedTarget(
      profile,
      activeModelSet,
      catalogs[profile.id],
    );
    if (
      isSending ||
      !profile.configured ||
      !availableModels.includes(modelId) ||
      activeModelSet.length >= 4
    )
      return;
    const nextModelSet = [
      ...activeModelSet,
      { providerId: profile.id, modelId },
    ];
    const revision = ++selectionRevisionRef.current;
    try {
      const updated = await updateSettings({
        ...settings,
        active_model_set: nextModelSet.map((target) => ({
          provider_id: target.providerId,
          model_id: target.modelId,
        })),
      });
      if (revision !== selectionRevisionRef.current) return;
      setSettings(updated);
      setActiveModelSet(
        activeModelSetFromWorkspaceSettings(updated, providerProfiles),
      );
    } catch (error) {
      if (revision !== selectionRevisionRef.current) return;
      setFeedback(providerErrorMessage(error, copy));
    }
  }

  async function handleRemoveModel(target: ActiveSelection) {
    if (isSending) return;
    const nextModelSet = activeModelSet.filter(
      (candidate) =>
        candidate.providerId !== target.providerId ||
        candidate.modelId !== target.modelId,
    );
    const revision = ++selectionRevisionRef.current;
    try {
      const updated = await updateSettings({
        ...settings,
        active_model_set: nextModelSet.map((candidate) => ({
          provider_id: candidate.providerId,
          model_id: candidate.modelId,
        })),
      });
      if (revision !== selectionRevisionRef.current) return;
      setSettings(updated);
      setActiveModelSet(
        activeModelSetFromWorkspaceSettings(updated, providerProfiles),
      );
    } catch (error) {
      if (revision !== selectionRevisionRef.current) return;
      setFeedback(providerErrorMessage(error, copy));
    }
  }

  async function handleSaveSettings(next: WorkspaceSettings) {
    const updated = await updateSettings({
      ...next,
      active_model_set: settings.active_model_set,
    });
    setSettings(updated);
  }

  async function handleToggleTheme() {
    const effective =
      settings.theme === "system"
        ? typeof window !== "undefined" &&
          window.matchMedia?.("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : settings.theme;
    const next = effective === "dark" ? "light" : "dark";
    try {
      await handleSaveSettings({ ...settings, theme: next });
    } catch {
      setFeedback(copy.settingsFailed);
    }
  }

  async function selectInitialModel(saved: ProviderProfile) {
    if (activeModelSet.length || settings.active_model_set.length) return true;
    const revision = ++selectionRevisionRef.current;
    try {
      const updated = await updateSettings({
        ...settings,
        active_model_set: [{ provider_id: saved.id, model_id: saved.model_id }],
      });
      if (revision !== selectionRevisionRef.current) return true;
      const [target] = updated.active_model_set;
      if (
        updated.active_model_set.length !== 1 ||
        target?.provider_id !== saved.id ||
        target.model_id !== saved.model_id
      ) return false;
      setSettings(updated);
      setActiveModelSet(activeModelSetFromWorkspaceSettings(updated, providerProfiles));
      return true;
    } catch {
      return revision !== selectionRevisionRef.current;
    }
  }

  async function clearActiveSelectionForProvider(providerId: string) {
    // Only persisted targets belong in this patch. The visible picker may
    // contain a different provider with an incomplete model name.
    const remaining = settings.active_model_set.filter(target => target.provider_id !== providerId);
    const nextSettings = { ...settings, active_model_set: remaining };
    if (activeModelSet.some(target => target.providerId === providerId)) {
      pickerBase.current = undefined;
      setActiveModelSet(activeModelSetFromWorkspaceSettings(nextSettings, providerProfiles));
    }
    if (remaining.length === settings.active_model_set.length) return;
    const revision = ++selectionRevisionRef.current;
    try {
      const updated = await updateSettings(nextSettings);
      if (revision !== selectionRevisionRef.current) return;
      if (pickerBase.current && pickerBase.current.revision === settings.revision) {
        pickerBase.current = updated;
      }
      setSettings(updated);
    } catch {
      if (revision !== selectionRevisionRef.current) return;
      setFeedback(copy.settingsFailed);
    }
  }

  return {
    handleProviderChange,
    handleApplyModelSet,
    handleModelChange,
    handleTargetModelChange,
    handleAddModel,
    handleRemoveModel,
    handleSaveSettings,
    handleToggleTheme,
    selectInitialModel,
    clearActiveSelectionForProvider,
  };
}

export type ModelSelection = ReturnType<typeof useModelSelection>;
