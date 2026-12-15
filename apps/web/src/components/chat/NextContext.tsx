import type { GenerationBatch } from "@cove/api-contract";
import { CheckCheck, SkipForward } from "lucide-react";
import { englishConversationCopy as copy } from "@/messages";
import { Button } from "@/components/ui/button";
import { comparisonStyles } from "@/styles/comparison";

export function NextContext({
  batch,
  skip,
}: {
  batch: GenerationBatch;
  skip?: () => void;
}) {
  const selected =
    batch.selected_answer ??
    batch.targets.find(
      (target) => target.generation.id === batch.selected_generation_id,
    )?.generation.snapshot;
  if (batch.context_frozen || (!selected && !batch.context_skipped))
    return null;
  return (
    <div role="status" className={comparisonStyles.context}>
      {batch.context_skipped ? (
        <SkipForward aria-hidden="true" />
      ) : (
        <CheckCheck aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {batch.context_skipped ? (
          "This question and its replies are excluded from the next prompt."
        ) : (
          <>
            Next context includes your question and the reply from{" "}
            <strong>
              {selected?.model_id} · {selected?.provider_name}
            </strong>
            .
          </>
        )}
      </span>
      {skip && !batch.context_skipped && (
        <Button type="button" variant="ghost" size="sm" className={comparisonStyles.skip} onClick={skip}>
          {copy.continueWithoutAnswer}
        </Button>
      )}
    </div>
  );
}
