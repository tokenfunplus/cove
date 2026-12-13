import {
  useDeleteProvider,
  useDeleteProviderKey,
  useSaveProvider,
  useTestProviderConnection,
} from "@/api/hooks/useProviders";
import { useUpdateSettings } from "@/api/hooks/useSettings";

import { shouldDismissProviderDialog } from "@/components/providers/provider-feedback";
import type { WorkspaceState } from "@/hooks/workspace/use-workspace-state";
import type { WorkspaceUi } from "@/hooks/workspace/use-workspace-ui";
import type { ProviderProfile, ProviderProfileInput } from "@cove/api-contract";
import type { ModelSelection } from "./use-model-selection";

type Dependencies = Pick<
  WorkspaceState,
  "activeModelSet" | "setActiveModelSet" | "settings" | "setSettings"
> &
  Pick<WorkspaceUi, "setSettingsEntry"> &
  Pick<ModelSelection, "clearActiveSelectionForProvider">;

export function useProviderActions({
  activeModelSet,
  setActiveModelSet,
  settings,
  setSettings,
  setSettingsEntry,
  clearActiveSelectionForProvider,
}: Dependencies) {
  const deleteProviderKey = useDeleteProviderKey().mutateAsync;
  const deleteProviderProfile = useDeleteProvider().mutateAsync;
  const handleSaveProvider = useSaveProvider().mutateAsync;
  const testProviderConnection = useTestProviderConnection().mutateAsync;
  const updateSettings = useUpdateSettings().mutateAsync;

  // The profile and its credentials are already saved. Retry only the
  // workspace selection and expose a target once the service confirms it.
  async function handleFinishProviderSetup(saved: ProviderProfile) {
    if (!shouldDismissProviderDialog(saved)) return true;
    if (activeModelSet.length === 0) {
      try {
        const updated = await updateSettings({
          ...settings,
          active_model_set: [{ provider_id: saved.id, model_id: saved.model_id }],
        });
        const [target] = updated.active_model_set;
        if (
          updated.active_model_set.length !== 1 ||
          target?.provider_id !== saved.id ||
          target.model_id !== saved.model_id
        ) {
          return false;
        }
        setSettings(updated);
        setActiveModelSet([
          { providerId: target.provider_id, modelId: target.model_id },
        ]);
      } catch {
        return false;
      }
    }
    setSettingsEntry(undefined);
    return true;
  }

  async function handleTestProvider(input: ProviderProfileInput) {
    return testProviderConnection(input);
  }

  async function handleDeleteProvider(id: string) {
    await deleteProviderProfile(id);

    await clearActiveSelectionForProvider(id);
  }

  async function handleDeleteProviderKey(id: string) {
    await deleteProviderKey(id);

    await clearActiveSelectionForProvider(id);
  }

  return {
    handleSaveProvider,
    handleFinishProviderSetup,
    handleTestProvider,
    handleDeleteProvider,
    handleDeleteProviderKey,
  };
}
