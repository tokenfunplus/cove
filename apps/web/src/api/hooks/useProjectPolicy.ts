import { useEffect } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getProject, projectKeys, setProjectLocalOnly } from "@/api/projects";

const channelName = "cove-project-policy";
const policyKey = (id?: string) => ["project-policy", id] as const;

export function useProjectLocalOnly(id?: string) {
  const cache = useQueryClient();
  const project = useQuery({
    queryKey: [...projectKeys, id],
    queryFn: () => getProject(id!),
    enabled: !!id,
    retry: false,
    refetchOnWindowFocus: "always",
  });
  const saving = useIsMutating({ mutationKey: policyKey(id) });
  useEffect(() => {
    // Other windows announce a change without sharing project IDs or content.
    // The service always rechecks policy even when this channel is unavailable.
    if (!window.BroadcastChannel) return;
    let channel: BroadcastChannel;
    try {
      channel = new window.BroadcastChannel(channelName);
    } catch {
      return;
    }
    channel.onmessage = () => void cache.invalidateQueries({ queryKey: projectKeys });
    return () => channel.close();
  }, [cache]);
  return !!id && (saving > 0 || !project.data || project.isError || !!project.data.local_only);
}

export function useUpdateProjectPolicy(id: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationKey: policyKey(id),
    mutationFn: (local: boolean) => setProjectLocalOnly(id, local),
    retry: false,
    onSettled: async () => {
      // A failed response can follow a committed change.
      try {
        const channel = new window.BroadcastChannel(channelName);
        channel.postMessage("refresh");
        channel.close();
      } catch { /* The next window focus also refreshes policy. */ }
      await cache.invalidateQueries({ queryKey: projectKeys });
    },
  });
}
