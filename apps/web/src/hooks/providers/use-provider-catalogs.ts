import { providerCatalogQueryOptions } from "@/api/hooks/useProviders";
import {
  providerSelectionStatus,
  type ActiveModelSet,
  type ModelCatalogs,
  type ModelCatalogState,
  type ProviderSelectionStatus,
} from "@/components/providers/model-selection";
import type { ProviderProfile } from "@cove/api-contract";
import { useQueries } from "@tanstack/react-query";

const emptyCatalog: ModelCatalogState = {
  status: "idle",
  models: [],
  metadata: {},
};

export function useProviderCatalogs(
  profiles: ProviderProfile[],
  targets: ActiveModelSet,
  localOnly = false,
  enabled = true,
) {
  const configured = profiles.filter((profile) => profile.configured && (!localOnly || profile.kind === "local"));
  const queries = useQueries({
    queries: configured.map((profile) => {
      const options = providerCatalogQueryOptions(profile.id);
      return { ...options, enabled: enabled && options.enabled };
    }),
  });
  const catalogs: ModelCatalogs = {};
  for (const [index, profile] of configured.entries()) {
    const query = queries[index]!;
    catalogs[profile.id] = query.isPending
      ? { status: "loading", models: [], metadata: {} }
      : query.isError
        ? { status: "error", models: [], metadata: {} }
        : {
            status: "ready",
            models: query.data.models,
            metadata: Object.fromEntries(
              (query.data.model_metadata ?? []).map((model) => [
                model.id,
                model,
              ]),
            ),
          };
  }
  const activeSelection = targets[0] ?? { providerId: "", modelId: "" };
  const selectionStatus: ProviderSelectionStatus =
    targets.length === 0
      ? "unconfigured"
      : (targets
          .map((target) =>
            providerSelectionStatus(
              profiles.find((profile) => profile.id === target.providerId),
              catalogs[target.providerId] ?? emptyCatalog,
              target.modelId,
            ),
          )
          .find((status) => status !== "ready") ?? "ready");
  function retryCatalogs() {
    if (!enabled) return;
    configured.forEach((profile, index) => {
      const state = catalogs[profile.id];
      if (!state || state.status === "loading") return;
      const needsRefresh = targets.some(
        target => target.providerId === profile.id &&
          (state.status === "error" || !state.models.includes(target.modelId)),
      );
      if (needsRefresh) void queries[index]?.refetch();
    });
  }
  return {
    retryCatalogs,
    refreshing: queries.some((query, index) => query.isFetching && targets.some(t => configured[index]?.id === t.providerId)),
    catalogs,
    activeSelection,
    catalog: catalogs[activeSelection.providerId] ?? emptyCatalog,
    selectionStatus,
  };
}
