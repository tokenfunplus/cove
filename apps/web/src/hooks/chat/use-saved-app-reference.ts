import { useQuery } from "@tanstack/react-query";
import type { AppReference } from "@cove/api-contract";
import { getAttachmentSnapshot } from "@/api/generations";

// Compact history headers omit the result. Share one verified local read
// across the attachment label, the preceding answer and the saved view.
export function useSavedAppReference(
  reference: AppReference,
  source?: { batchId: string; documentId: string },
) {
  return useQuery({
    queryKey: ["app-reference", source?.batchId, source?.documentId, reference.instance, reference.release],
    enabled: !!source,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!source) throw new Error("Missing App source");
      const doc = await getAttachmentSnapshot(source.batchId, source.documentId, signal);
      const app = doc.app_context;
      if (!app || app.instance !== reference.instance || app.release !== reference.release)
        throw new Error("App reference unavailable");
      return app;
    },
  });
}
