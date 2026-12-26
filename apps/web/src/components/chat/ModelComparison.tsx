import { Check, CircleAlert, CircleStop, CornerDownRight, LoaderCircle, Trophy, Lock, Maximize2, Minimize2 } from "lucide-react";
import { ArenaContext, arenaName, shuffleReplies } from "../studio/ArenaState";
import { lazyPanel as deferArena } from "@/components/ui/lazy-panel";
import { useContext, useId, useRef, useState, type ComponentProps, type UIEvent } from "react";
import { MiniAppSourceLinks } from "./MiniAppSourceLinks";
import { ComparisonSummary } from "@/components/chat/ComparisonSummary";
import { comparisonStyles as styles } from "@/styles/comparison";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { RadioCard, RadioGroup } from "@/components/ui/radio-group";
import { StopGenerationButton } from "@/components/chat/StopGenerationButton";
import { ModelAnswerCard } from "@/components/chat/ModelAnswerCard";
import { ModelBrandIcon } from "@/components/providers/ModelBrandIcon";
import { inferenceModeForSnapshot, isNearAISnapshot } from "@/components/providers/model-selection";
import { type LiveTurn } from "@/lib/chat/live-turn";
import { type ConversationNavigation } from "@/lib/workspace-types";
import { type ApplicationCopy } from "@/messages";
import {
  type ConversationView,
  type GenerationBatch,
  type GenerationTargetAttempt,
  type VerificationEvidence,
} from "@cove/api-contract";
const BlindReplies = deferArena("blind replies", async () => (await import("../studio/Arena")).BlindReplies);
const ArenaActions = deferArena("comparison tools", async () => (await import("../studio/Arena")).ArenaActions);

// Match reading progress, not pixels. Ignore scroll events caused by mirroring
// the other columns, which can round their positions to different device pixels.
function useComparisonScroll() {
  const grid = useRef<HTMLDivElement>(null);
  const mirrored = useRef(new WeakMap<HTMLElement, number>());
  function sync(event: UIEvent<HTMLDivElement>) {
    const source = event.currentTarget;
    const expected = mirrored.current.get(source);
    mirrored.current.delete(source);
    if (expected === source.scrollTop || !grid.current) return;
    const extent = source.scrollHeight - source.clientHeight;
    if (extent <= 0) return;
    const progress = Math.min(1, Math.max(0, source.scrollTop / extent));
    for (const other of grid.current.querySelectorAll<HTMLElement>("[data-comparison-scroll]")) {
      if (other === source || other.scrollHeight <= other.clientHeight) continue;
      other.scrollTop = progress * (other.scrollHeight - other.clientHeight);
      mirrored.current.set(other, other.scrollTop);
    }
  }
  return { grid, sync };
}


// A live comparison can move into history while another target is streaming.
// Keep its viewing position separate from the answer chosen for future prompts.
export function useComparisonTabs(conversationId?: string, navigation?: ConversationNavigation) {
  const search = navigation?.conversationId === conversationId ? navigation : undefined;
  const [tabs, setTabs] = useState(() => ({
    conversationId,
    positions: new Map<string, { position: number; searchId?: string }>(),
  }));
  return {
    viewed: (requestId: string, batch?: GenerationBatch) => {
      const tab = tabs.conversationId === conversationId ? tabs.positions.get(requestId) : undefined;
      // Reveal an exact search hit once. The user may then browse other replies.
      if (search && search.requestId !== tab?.searchId) {
        const hit = batch?.targets.find(({ generation }) => generation.assistant_message_id === search.messageId);
        if (hit) return hit.position;
      }
      // The grid and the composer resolve the same target even when the
      // history window has unmounted the comparison cards.
      const targets = batch?.targets ?? [];
      const current = targets.find(target => target.position === tab?.position);
      const selected = targets.find(target => target.generation.id === batch?.selected_generation_id);
      return current?.position ?? selected?.position ??
        (targets.length ? Math.min(...targets.map(target => target.position)) : tab?.position);
    },
    show: (requestId: string, position: number) => {
      setTabs((previous) => {
        const positions = new Map(previous.conversationId === conversationId
          ? previous.positions : undefined);
        positions.set(requestId, { position, searchId: search?.requestId });
        return { conversationId, positions };
      });
    },
  };
}

// Mirror generationSelectable for the latest attempt. The Local Service
// rechecks both eligibility and the frozen context before applying a choice.
export function canUseReply(generation?: GenerationTargetAttempt) {
  return generation?.state === "completed" && !!generation.assistant_message_id &&
    (!isNearAISnapshot(generation.snapshot) || generation.verification?.status === "verified_model");
}

type GridProps = {
  busy?: boolean;
  localOnly?: boolean;
  appSourcePrompt?: string;
  tabs: ReturnType<typeof useComparisonTabs>;
  onCancelTarget?: (batchID: string, generationID: string) => void;
  onRetry?: (batchID: string, targetID: string) => void;
  onSelectAnswer?: (batchID: string, generationID: string) => void;
  onVerifyAgain?: (
    targetID: string,
    kind: "model" | "gateway",
  ) => Promise<VerificationEvidence | undefined> | void;
  copy: ApplicationCopy;
};

export type Reply = {
  key: string;
  position: number;
  providerId: string;
  generationId?: string;
  cancelId?: string;
  retryId?: string;
  card: Omit<ComponentProps<typeof ModelAnswerCard>, "copy">;
};

export function ModelComparisonResultGrid({
  batch,
  messages,
  messagesByID = new Map(messages.map((message) => [message.id, message])),
  liveTargets,
  ...props
}: GridProps & {
  batch: GenerationBatch;
  messages: ConversationView["messages"];
  messagesByID?: ReadonlyMap<string, ConversationView["messages"][number]>;
  liveTargets?: NonNullable<LiveTurn["targets"]>;
}) {
  const replies: Reply[] = [...batch.targets]
    .sort((left, right) => left.position - right.position)
    .map((target) => {
      const { generation } = target;
      const message = generation.assistant_message_id
        ? messagesByID.get(generation.assistant_message_id)
        : undefined;
      const live = liveTargets?.find((candidate) => candidate.targetId === target.id);
      const snapshot = message
        ? message.provider_snapshot ?? generation.snapshot
        : live?.snapshot ?? generation.snapshot;
      return {
        key: target.id,
        position: target.position,
        providerId: target.provider_id,
        generationId: generation.id,
        cancelId: live?.generationId,
        retryId: target.id,
        card: {
          targetId: target.id,
          modelId: target.model_id,
          providerName: snapshot.provider_name,
          phase: message ? "completed" : (live?.phase ?? generation.state),
          selected: batch.selected_generation_id === generation.id,
          webSearch: generation.web_search,
          webSearchEnabled: Boolean(generation.configuration_snapshot.web_search),
          activity: live?.activity,
          answer: message ? {
            messageId: message.id,
            conversationId: message.conversation_id,
            body: message.body,
            snapshot,
          } : undefined,
          metrics: generation.metrics,
          body: message?.body ?? live?.assistantBody ?? "",
          reasoning: message?.reasoning ?? live?.reasoningBody,
          createdAt: message?.created_at ?? batch.updated_at,
          errorCode: live?.errorCode ?? generation.error_code,
          mode: inferenceModeForSnapshot(snapshot),
          snapshot,
          verification: generation.verification,
        },
      };
    });
  return (
    <ComparisonGrid {...props} requestId={batch.client_request_id} batch={batch} replies={replies} />
  );
}

export function LiveModelComparisonGrid({
  batch,
  targets,
  requestId,
  ...props
}: GridProps & {
  batch?: GenerationBatch;
  requestId?: string;
  targets: NonNullable<LiveTurn["targets"]>;
}) {
  const replies: Reply[] = targets.map((target, index) => {
    const generation = batch?.targets.find((item) => item.id === target.targetId)?.generation;
    return {
      key: target.key,
      position: index,
      providerId: target.providerId,
      generationId: target.generationId,
      cancelId: target.generationId,
      retryId: target.targetId ?? target.generationId,
      card: {
        targetId: target.targetId ?? target.key,
        modelId: target.modelId,
        providerName: target.snapshot?.provider_name,
        phase: target.phase,
        selected: Boolean(target.generationId && batch?.selected_generation_id === target.generationId),
        webSearch: generation?.web_search,
        webSearchEnabled: Boolean(batch?.web_search),
        activity: target.activity,
        metrics: generation?.metrics,
        body: target.assistantBody,
        reasoning: target.reasoningBody,
        errorCode: target.errorCode,
        mode: inferenceModeForSnapshot(target.snapshot),
        snapshot: target.snapshot,
        verification: generation?.verification,
      },
    };
  });
  return (
    <ComparisonGrid
      {...props}
      live
      requestId={batch?.client_request_id ?? requestId ?? ""}
      batch={batch}
      replies={replies}
    />
  );
}

function ComparisonGrid({
  requestId,
  batch,
  replies,
  live,
  tabs,
  busy = false,
  localOnly = false,
  appSourcePrompt,
  onCancelTarget,
  onRetry,
  onSelectAnswer,
  onVerifyAgain,
  copy,
}: GridProps & {
  requestId: string;
  batch?: GenerationBatch;
  replies: Reply[];
  live?: boolean;
}) {
  const id = useId();
  const arena = useContext(ArenaContext);
  const { grid, sync } = useComparisonScroll();
  const [focused, setFocused] = useState(false);
  const [linked, setLinked] = useState(false);
  const viewed = tabs.viewed(requestId, batch);
  const active =
    replies.find((reply) => reply.position === viewed) ??
    replies.find((reply) => reply.card.selected) ??
    replies[0];
  const terminal =
    batch?.state === "completed" ||
    batch?.state === "completed_with_errors" ||
    batch?.state === "stopped" ||
    batch?.state === "failed";
  // Never conceal a resolved turn or reassign a letter from another window's vote.
  const round = arena && requestId && replies.length > 1 &&
    !batch?.context_frozen && !batch?.selected_generation_id && !batch?.context_skipped &&
    !arena.revealed.has(requestId) && !arena.choices.has(requestId)
    ? requestId : undefined;
  const blind = !!round && !!arena?.hidden(round);
  const canLink = terminal && replies.filter(r => r.card.answer).length > 1;
  const order = arena?.revealed.has(requestId) ? shuffleReplies(replies, requestId, arena.salt) : undefined;
  const winner = arena?.choices.get(requestId);
  const personalPick = winner?.generationId
    ? replies.find(reply => reply.generationId === winner.generationId && arenaName(reply) === winner.name)
    : undefined;
  const arenaLetter = (reply: Reply) => order && String.fromCharCode(65 + order.indexOf(reply));

  return (
    <section
      aria-label={copy.modelComparison}
      className={cn(styles.modelComparisonGrid, live && "model-comparison-grid--live")}
      data-generation-batch={batch?.id}
      data-app-selection-source={batch?.conversation_id}
    >
      <ComparisonSummary
        replies={replies}
        completed={batch?.state === "completed" && replies.every(({ card }) => card.phase === "completed")}
        skipped={Boolean(batch?.context_skipped)}
        blind={blind}
        round={round}
        readingControls={!blind && canLink && !focused && (
          <Button size="sm" variant="ghost" className={cn(styles.headerAction, "@max-[620px]/comparison:hidden")}
            aria-pressed={linked} title="Scroll long replies together by percentage"
            onClick={() => setLinked(!linked)}>
            <Lock aria-hidden="true" />
            Sync scroll
          </Button>
        )}
        copy={copy}
      />
      {blind ? (
        <BlindReplies
          replies={replies}
          round={requestId}
          terminal={terminal}
          onPick={(position) => tabs.show(requestId, position)}
          stop={batch && onCancelTarget ? (id) => onCancelTarget(batch.id, id) : undefined}
        />
      ) : <>
      {replies.length > 1 && (
        <RadioGroup
          aria-label="View a reply"
          className={cn(styles.switcher, replies.length === 3 && "grid-cols-3",
            focused && "@min-[620px]/comparison:grid")}
          value={String(active.position)}
          onValueChange={(position) => tabs.show(requestId, Number(position))}
        >
          {replies.map((reply) => {
            const { key, position, providerId, card } = reply;
            const letter = arenaLetter(reply);
            const { modelId, selected, phase } = card;
            const duplicate = replies.some(
              (reply) => reply.position !== position && reply.card.modelId === modelId,
            );
            const providerName = card.providerName ?? (duplicate ? providerId : undefined);
            const name = providerName ? `${modelId} · ${providerName}` : modelId;
            const verificationFailed = card.verification?.status === "failed";
            const status = [
              phase.replaceAll("_", " "),
              letter && "Answer " + letter,
              reply === personalPick && "Your pick",
              verificationFailed && "verification failed",
              selected && copy.selectedAnswer,
            ].filter(Boolean).join(", ");
            return (
              <RadioCard
                key={key}
                value={String(position)}
                aria-label={`${name}, ${status}`}
                aria-controls={`${id}-reply-${position}`}
                title={name}
                className={styles.switcherItem}
              >
                <ModelBrandIcon modelId={modelId} className={styles.switcherIcon} />
                <span className="min-w-0">
                  <span className="line-clamp-2 [overflow-wrap:anywhere]">
                    {letter && <strong>{letter} · </strong>}{modelId}
                  </span>
                  {duplicate && providerName && (
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {providerName}
                    </span>
                  )}
                </span>
                {reply === personalPick && (
                  <Trophy className="size-3.5 shrink-0 text-peach-foreground" aria-hidden="true" />
                )}
                {selected && (
                  <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                )}
                {verificationFailed || phase === "failed" || phase === "unknown" ? (
                  <CircleAlert className="size-3.5 shrink-0 text-destructive" aria-hidden="true" />
                ) : phase === "stopped" ? (
                  <CircleStop className="size-3.5 shrink-0" aria-hidden="true" />
                ) : phase !== "completed" ? (
                  <LoaderCircle className="size-3.5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                ) : null}
              </RadioCard>
            );
          })}
        </RadioGroup>
      )}
      <div ref={grid} className={cn(styles.modelComparisonGrid_cards,
        focused && "@min-[620px]/comparison:grid-cols-1")}>
        {replies.map((reply) => {
          const { key, position, providerId, generationId, cancelId, retryId, card } = reply;
          const { phase, selected, targetId } = card;
          const canSelect = terminal && !batch.context_frozen && phase === "completed"
            && !!generationId && !!onSelectAnswer;
          const selectable = canSelect && canUseReply(
            batch.targets.find(target => target.generation.id === generationId)?.generation,
          );
          const actions = (
            <>
              {(phase === "pending" ||
                phase === "verifying_environment" ||
                phase === "streaming" ||
                phase === "verifying_response") &&
              batch && cancelId && onCancelTarget ? (
                <StopGenerationButton
                  copy={copy}
                  onClick={() => onCancelTarget(batch.id, cancelId)}
                />
              ) : null}
              {(phase === "failed" || phase === "stopped") && retryId && onRetry ? (
                <Button
                  variant="outline"
                  disabled={busy || !terminal || (localOnly && providerId !== "cove-local")}
                  onClick={() => onRetry(batch?.id ?? "", retryId)}
                  type="button"
                  size="sm"
                >
                  {copy.retryGeneration}
                </Button>
              ) : null}
              {canSelect ? (
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(styles.pick, !selected && selectable && "@max-[620px]/comparison:hidden")}
                  disabled={busy || !selectable}
                  aria-pressed={selected}
                  aria-disabled={busy || !selectable || selected}
                  onClick={() => {
                    if (selectable && !selected) onSelectAnswer(batch.id, generationId);
                  }}
                  type="button"
                >
                  {selected ? <Check className="size-3.5" aria-hidden="true" /> :
                    <CornerDownRight className="size-3.5" aria-hidden="true" />}
                  {selected ? "In context" : copy.useForNextTurn}
                </Button>
              ) : null}
            </>
          );
          return (
            <div
              className={cn(styles.modelComparisonGrid_page, selected && "is-selected",
                focused && active !== reply && "@min-[620px]/comparison:hidden")}
              data-page-position={position}
              data-viewed={active === reply}
              id={`${id}-reply-${position}`}
              key={key}
            >
              <ModelAnswerCard
                {...card}
                copy={copy}
                actions={actions}
                syncScroll={canLink && linked && !focused ? sync : undefined}
                columnControl={
                  <Button type="button" variant="ghost" size="icon-sm"
                    className="shrink-0 text-muted-foreground @max-[620px]/comparison:hidden"
                    title={focused ? "Show all columns" : "Focus column"}
                    aria-label={(focused ? "Show all columns" : "Focus column") + " · " + arenaName(reply)}
                    onClick={() => {
                      tabs.show(requestId, position);
                      setFocused(!focused);
                    }}>
                    {focused ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                  </Button>
                }
                arenaLetter={arenaLetter(reply)}
                personalPick={reply === personalPick}
                showSelectionBadge={!canSelect}
                onVerifyAgain={onVerifyAgain
                  ? (kind) => onVerifyAgain(targetId, kind)
                  : undefined}
                onStop={onCancelTarget && batch && generationId
                  ? () => onCancelTarget(batch.id, generationId)
                  : undefined}
              />
            </div>
          );
        })}
      </div>
      </>}
      {winner && !personalPick && (
        <p className="mt-2 break-all text-xs font-medium text-primary">Picked model · {winner.name}</p>
      )}
      {terminal && <ArenaActions replies={replies} blind={blind} />}
      <MiniAppSourceLinks userBody={appSourcePrompt} />
    </section>
  );
}
