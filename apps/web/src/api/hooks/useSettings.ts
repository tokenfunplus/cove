import * as api from "@/api";
import { settingsKey } from "@/api/queryKeys";
import type { WorkspaceSettings } from "@cove/api-contract";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

export function useSettings() {
  const cache = useQueryClient();
  useEffect(() => {
    // A native panel can take focus without a visibility change in the browser.
    const refresh = () => void cache.invalidateQueries({ queryKey: settingsKey });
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
      await cache.cancelQueries({ queryKey: settingsKey });
      const current = cache.getQueryData<WorkspaceSettings>(settingsKey);
      // A completed focus read may already contain a later commit. Revisions
      // are opaque, so read the current state before publishing either result.
      if (current?.revision && current.revision !== original.revision && current.revision !== saved.revision) {
        return cache.fetchQuery({ queryKey: settingsKey, queryFn: api.getSettings, staleTime: 0, retry: false });
      }
      return saved;
    },
    retry: false,
    onError: (error) => {
      if (api.settingsChanged(error)) return cache.invalidateQueries({ queryKey: settingsKey });
    },
  });
  return (next: WorkspaceSettings, original = base) => mutation.mutateAsync({ next, original });
}
