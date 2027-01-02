import * as api from "@/api";
import { providerKeys, settingsKey } from "@/api/queryKeys";
import type { WorkspaceSettings } from "@cove/api-contract";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

// The selection may refer to a profile configured in the other window.
// Refresh only the profile list. Catalog reads can prompt for Keychain access.
function refreshWorkspace(cache: QueryClient) {
  return Promise.all([
    cache.invalidateQueries({ queryKey: settingsKey, exact: true }),
    cache.invalidateQueries({ queryKey: providerKeys.list, exact: true }),
  ]);
}

export function useSettings() {
  const cache = useQueryClient();
  useEffect(() => {
    // A native panel can take focus without a visibility change in the browser.
    const refresh = () => void refreshWorkspace(cache);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [cache]);
  return useQuery({
    queryKey: settingsKey,
    queryFn: api.getSettings,
    retry: false,
    refetchOnWindowFocus: true,
  });
}

export function useUpdateSettings(base: WorkspaceSettings) {
  const cache = useQueryClient();
  // Keep the originating snapshot even when a focus refresh finishes mid-save.
  // The caller publishes only results that still own the selection.
  const mutation = useMutation({
    mutationFn: async ({ next, original }: { next: WorkspaceSettings; original: WorkspaceSettings }) => {
      const saved = await api.updateSettings(next, original);
      const pending = cache.isFetching({ queryKey: settingsKey, exact: true }) > 0;
      if (pending) await cache.cancelQueries({ queryKey: settingsKey, exact: true });
      const current = cache.getQueryData<WorkspaceSettings>(settingsKey);
      // A focus read can overlap the write on either side of its commit.
      // Revisions are opaque, so replace an overlapping read with a fresh one.
      const changed = current?.revision && current.revision !== original.revision;
      if (pending || (changed && current.revision !== saved.revision)) {
        try {
          return await cache.fetchQuery({ queryKey: settingsKey, queryFn: api.getSettings, staleTime: 0, retry: false });
        } catch {
          // The PATCH succeeded. Keep any independently refreshed snapshot
          // and let the next focus retry the read without repeating the write.
          return changed ? current : saved;
        }
      }
      return saved;
    },
    retry: false,
    onError: (error) => {
      if (api.settingsChanged(error)) return refreshWorkspace(cache);
    },
  });
  return (next: WorkspaceSettings, original = base) => mutation.mutateAsync({ next, original });
}
