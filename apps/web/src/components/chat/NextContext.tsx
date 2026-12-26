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
import type { ActiveModelSet } from "@/components/providers/model-selection";

type RecipientChoice = {
  recipients?: ActiveModelSet;
  changeRecipients?: (targets: ActiveModelSet) => Promise<boolean | undefined>;
  changingRecipients?: boolean;
  localOnly?: boolean;
};

function RecipientChoice({
  batch, recipients, changeRecipients, changingRecipients, localOnly, busy,
}: RecipientChoice & { batch: GenerationBatch; busy: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!changeRecipients || !recipients) return null;
  const targets = [...batch.targets].sort((a, b) => a.position - b.position);
  const all = targets.map(t => ({ providerId: t.provider_id, modelId: t.model_id }));
  const options = targets.map((t, index) => {
    const full = t.model_id + " · " + (t.generation.snapshot.provider_name || t.provider_id);
    return {
      name: targets.some(other => other !== t && other.model_id === t.model_id) ? full : t.model_id,
      full,
      models: [all[index]],
    };
  });
  options.push({ name: targets.length === 2 ? "Both" : "All", full: "All comparison models", models: all });
  const matches = (models: ActiveModelSet) => models.length === recipients.length &&
    models.every((m, i) => recipients[i].providerId === m.providerId && recipients[i].modelId === m.modelId);
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span>{changingRecipients ? "Updating…" : "Send to"}</span>
      <div className="flex min-w-0 flex-1 gap-0.5 rounded-xl border bg-popover p-0.5"
        role="group" aria-label="Send to" aria-busy={changingRecipients}>
        {options.map(({ name, full, models }, i) => {
          const current = matches(models);
          return (
            <Button key={i} type="button" variant="ghost" size="xs" title={full}
              className={cn("h-7 min-w-0 rounded-lg px-2 font-medium aria-pressed:bg-accent aria-pressed:text-primary pointer-coarse:min-h-10",
                i < targets.length && "flex-1 shrink")}
              aria-pressed={current}
              disabled={busy || changingRecipients || (localOnly && models.some(m => m.providerId !== "cove-local"))}
              onClick={async () => {
                if (current) return;
                setFailed(false);
                setFailed(await changeRecipients(models) === false);
              }}>
              <span className="truncate">{name}</span>
            </Button>
          );
        })}
      </div>
      {failed ? (
        <span role="alert" className="basis-full text-destructive">Could not switch. Check the model picker.</span>
      ) : !options.some(o => matches(o.models)) && (
        <span className="basis-full">Using the selection beside Send.</span>
      )}
    </div>
  );
}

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
  batch, tabs, contentRef, focusMode, copy, busy, onSkip, onSelect, ...recipientChoice
}: RecipientChoice & {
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
  const paired = comparison && !blind && !!recipientChoice.changeRecipients && !focusMode;

  if (!selected && !skipped && !onSkip && !onSelect) return null;
  return (
    <div className={cn(chatStyles.noteBand, focusMode && chatStyles.focusNoteBand)}
      data-next-context={skipped ? "skipped" : selected ? "selected" : "choice"}>
      <div className={cn(
        chatStyles.noteBand_inner, focusMode && chatStyles.focusNoteInner,
        (target || paired) && styles.contextStack,
        paired && "rounded-xl border bg-muted/50 px-2 py-1.5",
      )}>
        <div
          role="status"
          aria-atomic="true"
          className={cn(
            chatStyles.noteBand_text, focusMode && chatStyles.focusNoteText,
            styles.context, (target || (paired && tabbed)) && "basis-full",
            paired && !tabbed && "max-w-[40%]",
          )}
        >
          <Icon aria-hidden="true" />
          {blind ? copy.contextBlind : paired && (available || selected || skipped) ? (
            <span className="truncate" title={skipped ? copy.contextExcluded : nextName}>
              Context · <strong>{skipped ? copy.contextSkipped : nextName ?? copy.contextNotChosen}</strong>
              <span className="sr-only">{skipped ? copy.contextExcluded : selected ? copy.contextIncluded + " " + nextName : copy.contextDispositionNote}</span>
            </span>
          ) : tabbed && (available || selected || skipped) ? (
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
        {paired && (
          <div className={cn("min-w-0 flex-1", tabbed && "basis-full")}>
            <RecipientChoice key={batch.id} {...recipientChoice} batch={batch} busy={busy} />
          </div>
        )}
      </div>
    </div>
  );
}
