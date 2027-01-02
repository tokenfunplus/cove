import {
  useDeleteProvider,
  useDeleteProviderKey,
  useSaveProvider,
  useTestProviderConnection,
} from "@/api/hooks/useProviders";
import { useRef } from "react";

import { shouldDismissProviderDialog } from "@/components/providers/provider-feedback";
import type { WorkspaceUi } from "@/hooks/workspace/use-workspace-ui";
import type { ProviderProfile, ProviderProfileInput } from "@cove/api-contract";
import type { ModelSelection } from "./use-model-selection";

type Dependencies = Pick<WorkspaceUi, "setSettingsEntry"> &
  Pick<ModelSelection, "selectInitialModel" | "clearActiveSelectionForProvider">;

export function useProviderActions({
  selectInitialModel,
  setSettingsEntry,
  clearActiveSelectionForProvider,
}: Dependencies) {
  const deleteProviderKey = useDeleteProviderKey().mutateAsync;
  const deleteProviderProfile = useDeleteProvider().mutateAsync;
  const handleSaveProvider = useSaveProvider().mutateAsync;
  const testProviderConnection = useTestProviderConnection().mutateAsync;
  // A settings refresh can finish while a Provider command is in flight.
  const selection = useRef({ selectInitialModel, clearActiveSelectionForProvider });
  selection.current = { selectInitialModel, clearActiveSelectionForProvider };

  // The profile and its credentials are already saved. Retry only the
  // workspace selection and expose a target once the service confirms it.
  async function handleFinishProviderSetup(saved: ProviderProfile) {
    if (!shouldDismissProviderDialog(saved)) return true;
    if (!(await selection.current.selectInitialModel(saved))) return false;
    setSettingsEntry(undefined);
    return true;
  }

  async function handleTestProvider(input: ProviderProfileInput) {
    return testProviderConnection(input);
  }

  async function handleDeleteProvider(id: string) {
    await deleteProviderProfile(id);

    await selection.current.clearActiveSelectionForProvider(id);
  }

  async function handleDeleteProviderKey(id: string) {
    await deleteProviderKey(id);

    await selection.current.clearActiveSelectionForProvider(id);
  }

  return {
    handleSaveProvider,
    handleFinishProviderSetup,
    handleTestProvider,
    handleDeleteProvider,
    handleDeleteProviderKey,
  };
}
