import type { GenerationBatch } from "@cove/api-contract";
import { Check, SkipForward } from "lucide-react";
import { englishConversationCopy as copy } from "@/messages";
import { Button } from "@/components/ui/button";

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
    <div
      role="status"
      className="mb-2 flex min-w-0 flex-wrap items-center gap-2 rounded-lg bg-accent px-3 py-1.5 text-xs text-accent-foreground"
    >
      {batch.context_skipped ? (
        <SkipForward aria-hidden="true" className="size-4" />
      ) : (
        <Check aria-hidden="true" className="size-4" />
      )}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {batch.context_skipped ? (
          "This question and all its replies stay in history and are excluded from the next prompt."
        ) : (
          <>
            Next context includes your question and the reply from{" "}
            <strong>
              {selected?.provider_name} · {selected?.model_id}
            </strong>
            .
          </>
        )}
      </span>
      {skip && !batch.context_skipped && (
        <Button type="button" variant="ghost" size="xs" onClick={skip}>
          {copy.continueWithoutAnswer}
        </Button>
      )}
    </div>
  );
}
