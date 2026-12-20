import { useMemo, useState } from "react";
import type { ConversationView, GenerationBatch } from "@cove/api-contract";
import type { HistoryPages } from "@/api/hooks/useHistoryPages";
import { inlineIntent, suggestPlan } from "../tasks/plan";
import { receiptFields, reviewNotice } from "../tasks/fields";
import { suggestionForAnswer } from "@/lib/chat/app-suggestions";
import { historyIndex, indexTurns } from "@/lib/chat/history-index";
import { windowThreshold } from "./HistoryWindow";

// Live deltas and draft text do not participate in the saved-message indexes.
export function useConversationPresentation({
  view, generationBatches, generationBatch, history, quickPanel, isSending, navigationBusy,
}: {
  view?: ConversationView;
  generationBatches: GenerationBatch[];
  generationBatch?: GenerationBatch;
  history?: HistoryPages;
  quickPanel?: boolean;
  isSending?: boolean;
  navigationBusy?: boolean;
}) {
  const allGenerationBatches = useMemo(() =>
    generationBatch &&
    !generationBatches.some((batch) => batch.id === generationBatch.id)
      ? [...generationBatches, generationBatch]
      : generationBatches,[generationBatches,generationBatch]);
  const {
    turns, turnByKey, messagesByID, batchesByID, detachedFailures,
  } = useMemo(
    () => indexTurns(view?.messages ?? [], allGenerationBatches, view?.history_index, view?.history_total),
    [view?.messages, allGenerationBatches, view?.history_index, view?.history_total],
  );
  const [showAllFor, setShowAllFor] = useState<string>();
  const longHistory = history?.paged || turns.length >= windowThreshold;
  const windowed = longHistory && (history ? !history.all : showAllFor !== view?.id);
  const lastBatch = allGenerationBatches.at(-1);
  const lastAnswer = view?.messages.at(-1);
  const appSuggestion = useMemo(() => {
    if (!view || !lastBatch || !lastAnswer || quickPanel || isSending || navigationBusy ||
        view.archived || view.debate_id) return;
    const suggestion = suggestionForAnswer(lastBatch, lastAnswer);
    // Never infer a financial action from generated text, files or a pasted passage.
    if (suggestion && !lastBatch.attachments?.length &&
      lastBatch.targets[0]?.generation.verification?.status !== "pending" &&
      suggestion.instruction === lastBatch.submitted_prompt?.trim() &&
      Number.isFinite(Date.parse(lastBatch.created_at)) &&
      suggestPlan(suggestion.instruction, false, false)[0] === "receipt" &&
      inlineIntent(suggestion.instruction, false, "receipt") === "show" &&
      !reviewNotice("receipt", suggestion.instruction) &&
      Number(receiptFields(suggestion.instruction).amount) > 0) {
      suggestion.expense = { conversationId: view.id, projectId: view.project_id, submittedAt: lastBatch.created_at };
    }
    return suggestion;
  }, [view, lastBatch, lastAnswer, quickPanel, isSending, navigationBusy]);
  const userPrompts = useMemo(() => {
    const prompts = new Map<string, string>();
    for (const message of view?.messages ?? []) {
      if (message.role === "user") prompts.set(message.id, message.body);
    }
    return prompts;
  }, [view?.messages]);
  const {
    batchTargetByAssistantMessageID, assistantMessageIDByTargetOrGenerationID,
    appSourceByBatch, userBatches, cardBatches, comparisonFirstAssistantMessageID,
  } = useMemo(
    () => historyIndex(allGenerationBatches, view?.messages ?? [], userPrompts),
    [allGenerationBatches, view?.messages, userPrompts],
  );
  return {
    allGenerationBatches, turns, turnByKey, messagesByID, batchesByID, detachedFailures,
    setShowAllFor, longHistory, windowed, lastBatch, lastAnswer, appSuggestion, userPrompts,
    batchTargetByAssistantMessageID, assistantMessageIDByTargetOrGenerationID,
    appSourceByBatch, userBatches, cardBatches, comparisonFirstAssistantMessageID,
  };
}
