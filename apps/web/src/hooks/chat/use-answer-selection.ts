import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useConversationCache } from "@/api/hooks/useConversations";
import { useSelectGenerationAnswer, useSkipGenerationBatchContext } from "@/api/hooks/useGenerations";
import { conversationKeys } from "@/api/queryKeys";
import { generationErrorMessage } from "@/lib/error-messages";
import type { useGenerationCommands } from "./use-generation-commands";

type ContextChange = "saving" | "stale" | null;
type Inputs = Pick<Parameters<typeof useGenerationCommands>[0],
  "selectedId" | "selectedIdRef" | "isSending" | "pendingSubmissionRef" |
  "setFeedback" | "setGenerationBatch" | "copy"
>;

export function useAnswerSelection({
  selectedId, selectedIdRef, isSending, pendingSubmissionRef, setFeedback, setGenerationBatch, copy,
}: Inputs) {
  const cache = useQueryClient();
  const { loadConversation: getConversation } = useConversationCache();
  const selectGenerationAnswer = useSelectGenerationAnswer().mutateAsync;
  const skipGenerationBatchContext =
    useSkipGenerationBatchContext().mutateAsync;
  // Chat and Answer Tools can show the same conversation. Both observe the
  // hold and check it synchronously before React renders disabled controls.
  const { data: contextStatus } = useQuery<ContextChange>({
    queryKey: conversationKeys.contextChange(selectedId),
    queryFn: skipToken,
  });
  const contextChange = (id: string) =>
    cache.getQueryData<ContextChange>(conversationKeys.contextChange(id));

  function markContext(id: string, status: ContextChange) {
    cache.setQueryData<ContextChange>(conversationKeys.contextChange(id), status);
  }

  async function changeContext(save?: () => Promise<void>) {
    if (!selectedId || isSending || pendingSubmissionRef.current) return;
    const status = contextChange(selectedId);
    if (save ? status != null : status !== "stale") return;
    markContext(selectedId, "saving");
    try {
      await save?.();
    } catch (error) {
      if (selectedIdRef.current === selectedId)
        setFeedback(generationErrorMessage(error, copy));
    }
    // A lost write response can still mean the choice was committed. Never
    // reuse an in-flight read that might have seen the previous disposition.
    try {
      const view = await getConversation(selectedId, { requireFresh: true });
      if (selectedIdRef.current === selectedId) {
        setGenerationBatch(current =>
          current && view.generation_batches?.find(batch => batch.id === current.id),
        );
      }
      markContext(selectedId, null);
    } catch {
      markContext(selectedId, "stale");
    }
  }

  function handleSelectAnswer(_batchID: string, generationID: string) {
    return changeContext(() => selectGenerationAnswer(generationID));
  }

  function handleSkipContext(batchID: string) {
    return changeContext(() => skipGenerationBatchContext(batchID));
  }

  return {
    contextChange, handleSelectAnswer, handleSkipContext,
    contextChangePending: contextStatus != null,
    retryContextRefresh: contextStatus === "stale" ? () => changeContext() : undefined,
  };
}
