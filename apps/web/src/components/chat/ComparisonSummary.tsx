import { CheckCheck, Columns2, Eye, Shuffle, Trophy } from "lucide-react";
import { useContext } from "react";
import { ArenaContext } from "@/components/studio/ArenaState";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/button";
import { type ApplicationCopy } from "@/messages";
import { comparisonStyles as styles } from "@/styles/comparison";

export function ComparisonSummary({
  targetCount,
  completed,
  verifiedCount,
  skipped,
  blind,
  round,
  copy,
}: {
  targetCount: number;
  completed: boolean;
  verifiedCount: number;
  skipped: boolean;
  blind: boolean;
  round?: string;
  copy: ApplicationCopy;
}) {
  const arena = useContext(ArenaContext);
  const studio = useStudio();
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
        <span className="tabular-nums">{copy.verificationVerified} {verifiedCount}/{targetCount}</span>
        {skipped && <span>{copy.skippedContextHint}</span>}
      </div>
      {arena && (
        <div className="flex flex-wrap items-center gap-2">
          {round && (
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
          {blind && round && (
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
