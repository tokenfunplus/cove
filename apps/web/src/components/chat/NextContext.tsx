import type { GenerationBatch } from "@cove/api-contract";
import { CheckCheck, CornerDownRight, Eye, SkipForward } from "lucide-react";
import { useContext, useLayoutEffect, useState, type RefObject } from "react";
import { type ApplicationCopy } from "@/messages";
import { Button } from "@/components/ui/button";
import { chatStyles } from "@/styles/chat";
import { comparisonStyles as styles } from "@/styles/comparison";
import { cn } from "@/lib/utils";
import { ArenaContext } from "../studio/ArenaState";
import { canUseReply, type useComparisonTabs } from "./ModelComparison";

// The comparison switcher follows the reading column, not the viewport.
// Measure its stable parent even when the cards are outside the history window.
function useTabbedComparison(contentRef: RefObject<HTMLElement | null>, enabled: boolean) {
  const [tabbed, setTabbed] = useState(false);
  useLayoutEffect(() => {
    const node = contentRef.current;
    if (!node || !enabled) return;
    const measure = (width: number) => setTabbed(width > 0 && width < 620);
    measure(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) measure(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [contentRef, enabled]);
  return enabled && tabbed;
}

export function NextContext({
  batch, tabs, contentRef, focusMode, copy, busy, onSkip, onSelect,
}: {
  batch?: GenerationBatch;
  tabs: ReturnType<typeof useComparisonTabs>;
  contentRef: RefObject<HTMLElement | null>;
  focusMode: boolean;
  copy: ApplicationCopy;
  busy: boolean;
  onSkip?: (batchID: string) => void;
  onSelect?: (batchID: string, generationID: string) => void;
}) {
  const arena = useContext(ArenaContext);
  const comparison = !!batch && batch.targets.length > 1;
  const tabbed = useTabbedComparison(contentRef, comparison && !batch.context_frozen);
  if (!batch || batch.context_frozen || batch.state === "pending" || batch.state === "streaming") return null;

  const selectedTarget = batch.targets.find(t => t.generation.id === batch.selected_generation_id);
  const selected = batch.selected_answer ?? selectedTarget?.generation.snapshot;
  const skipped = batch.context_skipped;
  const blind = comparison && !selected && !skipped && arena?.hidden(batch.client_request_id);
  const available = batch.targets.some(t => canUseReply(t.generation));
  const viewed = tabs.viewed(batch.client_request_id, batch);
  const target = tabbed && !blind && available
    ? batch.targets.find(t => t.position === viewed && t.generation.id !== batch.selected_generation_id)
    : undefined;
  const useViewed = target && onSelect && canUseReply(target.generation);
  const currentName = target && [target.model_id, target.generation.snapshot.provider_name].join(" · ");
  const duplicateName = target && batch.targets.some(t => t.id !== target.id && t.model_id === target.model_id);
  const nextName = selected && [
    !selectedTarget && copy.contextEarlierReply, selected.model_id, selected.provider_name,
  ].filter(Boolean).join(" · ");
  const Icon = skipped ? SkipForward : selected ? CheckCheck : CornerDownRight;

  if (!selected && !skipped && !onSkip && !onSelect) return null;
  return (
    <div className={cn(chatStyles.noteBand, focusMode && chatStyles.focusNoteBand)}
      data-next-context={skipped ? "skipped" : selected ? "selected" : "choice"}>
      <div className={cn(
        chatStyles.noteBand_inner, focusMode && chatStyles.focusNoteInner,
        target && styles.contextStack,
      )}>
        <div
          role="status"
          aria-atomic="true"
          className={cn(
            chatStyles.noteBand_text, focusMode && chatStyles.focusNoteText,
            styles.context, target && "basis-full",
          )}
        >
          <Icon aria-hidden="true" />
          {blind ? copy.contextBlind : tabbed && (available || selected || skipped) ? (
            <span className="truncate" title={skipped ? copy.contextExcluded : nextName}>
              {copy.nextTurn} · <strong>{skipped ? copy.contextSkipped : nextName ?? copy.contextNotChosen}</strong>
            </span>
          ) : skipped ? copy.contextExcluded : selected ? (
            <span className="line-clamp-2 [overflow-wrap:anywhere]" title={nextName}>
              {copy.contextIncluded} <strong>{nextName}</strong>.
            </span>
          ) : !available ? copy.contextUnavailable : focusMode ? copy.focusContextChoice : (
            <span title={copy.contextDispositionNote}>
              {copy.nextTurn} · <strong>{copy.contextNotChosen}</strong>
              <span className="sr-only">. {copy.contextDispositionNote}</span>
            </span>
          )}
        </div>
        {target && (
          <span className={styles.viewing} title={currentName}>
            <span className="flex items-center gap-1">
              <Eye aria-hidden="true" className="size-3 shrink-0" />
              {copy.viewingReply} {target.position + 1}/{batch.targets.length}
            </span>
            <span className="block truncate font-medium text-foreground">
              {duplicateName ? target.generation.snapshot.provider_name || target.provider_id : target.model_id}
            </span>
          </span>
        )}
        {useViewed && (
          <Button
            type="button" size="sm" variant="outline" disabled={busy}
            data-use-viewed=""
            className={cn(styles.useViewed, focusMode && chatStyles.focusNoteAction)}
            aria-label={`${copy.useViewedReply} · ${currentName}`}
            onClick={() => onSelect(batch.id, target.generation.id)}
          >
            {copy.useViewedReply}
          </Button>
        )}
        {onSkip && !skipped && (
          <Button
            type="button" size="sm" variant="ghost" disabled={busy}
            className={cn(chatStyles.noteBand_cta, styles.skip, focusMode && chatStyles.focusNoteAction)}
            title={copy.contextSkipHint}
            onClick={() => onSkip(batch.id)}
          >
            {copy.continueWithoutAnswer}
          </Button>
        )}
      </div>
    </div>
  );
}
