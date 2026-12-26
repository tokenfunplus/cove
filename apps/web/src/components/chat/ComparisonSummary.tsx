import { CheckCheck, Columns2, Eye, Shuffle, Trophy } from "lucide-react";
import { useContext, type ReactNode } from "react";
import { ArenaContext } from "@/components/studio/ArenaState";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/button";
import { type ApplicationCopy } from "@/messages";
import { comparisonStyles as styles } from "@/styles/comparison";
import type { Reply } from "./ModelComparison";
import { verificationSummary } from "./ResponseDetails";

function ComparisonVerification({ replies }: { replies: Reply[] }) {
  const counts = { model: 0, gateway: 0, failed: 0, pending: 0, unavailable: 0 };
  for (const { card } of replies) {
    const result = verificationSummary(card.verification, card.mode);
    if (!result || card.verification?.failure_code === "stream_failed") {
      if (card.phase === "completed" || card.phase === "failed") counts.unavailable++;
    } else if (result.status === "verified") {
      counts[result.model ? "model" : "gateway"]++;
    } else {
      counts[result.status]++;
    }
  }
  return (
    <>
      {!!counts.failed && <span className="font-medium text-destructive">{counts.failed} failed verification</span>}
      {!!counts.model && <span>{counts.model} model-verified</span>}
      {!!counts.gateway && <span>{counts.gateway} gateway-verified</span>}
      {!!counts.pending && <span>{counts.pending} pending verification</span>}
      {!!counts.unavailable && <span title="No verification evidence is available for these replies.">
        {counts.unavailable === replies.length ? "No verification data" : counts.unavailable + " without evidence"}
      </span>}
    </>
  );
}

export function ComparisonSummary({
  replies,
  readingControls,
  completed,
  skipped,
  blind,
  round,
  copy,
}: {
  replies: Reply[];
  readingControls?: ReactNode;
  completed: boolean;
  skipped: boolean;
  blind: boolean;
  round?: string;
  copy: ApplicationCopy;
}) {
  const arena = useContext(ArenaContext);
  const studio = useStudio();
  const targetCount = replies.length;
  return (
    <header className={styles.modelComparisonGrid_spec}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <h2 className="text-sm font-semibold tracking-tight text-foreground">
          {blind ? "Blind comparison" : copy.modelComparison}
        </h2>
        <span className="rounded-md bg-muted px-2 py-1 text-[11px] font-medium">
          {targetCount} models
        </span>
        {completed && (
          <span className="hidden items-center gap-1 @min-[780px]/comparison:inline-flex">
            <CheckCheck className="size-3.5" aria-hidden="true" />
            {targetCount === 2 ? "Both complete" : "All complete"}
          </span>
        )}
        <ComparisonVerification replies={replies} />
        {skipped && <span>{copy.skippedContextHint}</span>}
      </div>
      {(arena || readingControls) && (
        <div className="flex flex-wrap items-center gap-2">
          {readingControls}
          {arena && round && (
            <div role="group" aria-label="Comparison mode for this window" className={styles.modeSwitcher}>
              <Button variant="ghost" size="sm" aria-pressed={!blind} className={styles.mode}
                title="Show model names for comparisons in this window"
                onClick={() => arena.setBlind(false)}>
                <Columns2 aria-hidden="true" /> Compare
              </Button>
              <Button variant="ghost" size="sm" aria-pressed={blind} className={styles.mode}
                title="Use blind comparison in this window"
                onClick={() => arena.setBlind(true)}>
                <Shuffle aria-hidden="true" /> Arena
              </Button>
            </div>
          )}
          {arena && blind && round && (
            <Button size="sm" variant="outline" className={styles.headerAction}
              onClick={() => arena.reveal(round)}>
              <Eye aria-hidden="true" className="@max-[340px]/comparison:hidden" /> Reveal models
            </Button>
          )}
          {studio && (
            <Button size="sm" variant="outline" className={styles.headerAction}
              aria-label="Personal picks" title="Personal picks" onClick={() => studio.open("arena")}>
              <Trophy aria-hidden="true" />
              <span className="@max-[900px]/comparison:sr-only">Personal picks</span>
            </Button>
          )}
        </div>
      )}
    </header>
  );
}
