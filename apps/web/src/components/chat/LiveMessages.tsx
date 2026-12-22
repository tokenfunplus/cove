import type { ComponentProps } from "react";
import type { LiveTurn } from "@/lib/chat/live-turn";
import { cn } from "@/lib/utils";
import { messagesStyles } from "@/styles/messages";
import { Button } from "@/components/ui/button";
import { inferenceModeForSnapshot } from "@/components/providers/model-selection";
import { LiveModelComparisonGrid } from "./ModelComparison";
import { FailureActions } from "./ChatExperience";
import { MessageMeta } from "./MessageMeta";
import { MiniAppSourceLinks } from "./MiniAppSourceLinks";
import { LiveBody } from "./LiveBody";
import { WebSearchTrace } from "./WebSearchTrace";
import { generationFailureMessage } from "./generation-status";
import { StopGenerationButton } from "./StopGenerationButton";

type Grid = ComponentProps<typeof LiveModelComparisonGrid>;
type Props = Pick<Grid, "copy" | "onCancelTarget" | "onRetry" | "onSelectAnswer" | "onVerifyAgain"> & {
  liveTurn?: LiveTurn;
  liveBatch?: Grid["batch"];
  liveTargets: Grid["targets"];
  comparisonTabs: Grid["tabs"];
  liveUserAlreadyPersisted: boolean;
  liveComparison: boolean;
  liveComparisonAlreadyInHistory: boolean;
  liveAppSource?: string;
  quickPanel: boolean;
  retryLocalOnly: boolean;
  isSending: boolean;
  contextChangePending: boolean;
  canStopFromComposer: boolean;
  visualReplies: boolean;
  interactive?: boolean;
  onCancel?: () => void;
};

// This tail is outside the measured history. Completed answers move into
// their saved turn, including partial comparisons with other targets running.
export function LiveMessages({
  liveTurn, liveBatch, liveTargets, comparisonTabs, liveUserAlreadyPersisted,
  liveComparison, liveComparisonAlreadyInHistory, liveAppSource, copy, quickPanel,
  retryLocalOnly, isSending, contextChangePending, canStopFromComposer,
  visualReplies, interactive, onCancelTarget, onRetry, onSelectAnswer, onVerifyAgain, onCancel,
}: Props) {
  return (
    <>
      {liveTurn && !liveUserAlreadyPersisted ? (
        <article
          data-timeline-anchor={liveTurn.userMessageId}
          data-quick-panel-question={quickPanel ? "" : undefined}
          className={cn(
            messagesStyles.message,
            "message--user message--live",
          )}
        >
          <p
            className={cn(
              messagesStyles.message_bubble,
              messagesStyles.message_body,
            )}
          >
            {liveTurn.userBody}
          </p>
          <MiniAppSourceLinks userBody={liveTurn.userBody} />
        </article>
      ) : null}
      {liveTargets.length > 0 &&
      liveComparison &&
      !liveComparisonAlreadyInHistory ? (
        <LiveModelComparisonGrid
          tabs={comparisonTabs}
          requestId={liveTurn?.clientRequestId}
          appSourcePrompt={liveAppSource}
          localOnly={retryLocalOnly}
          busy={isSending || contextChangePending}
          batch={liveBatch}
          copy={copy}
          onCancelTarget={onCancelTarget}
          onRetry={onRetry}
          onSelectAnswer={onSelectAnswer}
          onVerifyAgain={onVerifyAgain}
          targets={liveTargets}
        />
      ) : !liveComparison ? (
        liveTargets.map((target) => {
          const liveGeneration = liveBatch?.targets.find(
            (candidate) => candidate.id === target.targetId,
          )?.generation;
          const liveVerification = liveGeneration?.verification;
          const liveWaiting =
            target.phase === "pending" ||
            target.phase === "verifying_environment" ||
            target.phase === "streaming" ||
            target.phase === "verifying_response";
          return (
            <article
              className={cn(
                messagesStyles.message,
                `message message--assistant message--live-assistant${target.phase === "stopped" ? " message--stopped" : ""}`,
              )}
              data-generation-target={target.targetId ?? target.key}
              key={target.key}
            >
              <MessageMeta
                snapshot={target.snapshot}
                modelId={target.snapshot?.model_id ?? target.modelId}
                metrics={liveGeneration?.metrics}
                showDetails={Boolean(target.assistantBody) || !liveWaiting}
                copy={copy}
                verification={liveVerification}
                onVerifyAgain={
                  target.targetId && onVerifyAgain
                    ? (kind) => onVerifyAgain(target.targetId!, kind)
                    : undefined
                }
                mode={inferenceModeForSnapshot(target.snapshot)}
              />
              {liveWaiting && target.activity && (
                <p
                  role="status"
                  className="my-2 text-xs text-muted-foreground"
                >
                  {target.activity}
                </p>
              )}
              <LiveBody
                targetId={target.targetId}
                waiting={liveWaiting}
                stopWhenStalledOnly={canStopFromComposer}
                phase={target.phase}
                body={target.assistantBody}
                reasoning={target.reasoningBody}
                hideContent={!!liveGeneration?.configuration_snapshot.mini_app}
                visualReplies={visualReplies}
                interactive={!!(liveBatch?.interactive || interactive)}
                onStop={target.generationId && liveBatch && onCancelTarget
                  ? () => onCancelTarget(liveBatch.id, target.generationId!)
                  : onCancel}
              />
              <MiniAppSourceLinks userBody={liveAppSource} />
              {target.phase === "stopped" ? (
                <p className={messagesStyles.message_state}>
                  {copy.generationStopped}
                </p>
              ) : null}
              {target.phase === "failed" ? (
                <p className={messagesStyles.message_state}>
                  {generationFailureMessage(
                    target.errorCode ??
                      liveVerification?.failure_code,
                    copy,
                    target.errorMessage ??
                      liveVerification?.evidence_summary,
                  )}
                </p>
              ) : null}
              {target.phase === "unknown" ? (
                <p className={messagesStyles.message_state}>
                  {copy.generationDeliveryUnknown}
                </p>
              ) : null}
              {!liveWaiting &&
                liveGeneration?.configuration_snapshot.web_search && (
                  <WebSearchTrace info={liveGeneration.web_search} />
                )}
              {!canStopFromComposer &&
              liveWaiting &&
              target.assistantBody &&
              liveBatch &&
              target.generationId &&
              onCancelTarget ? (
                <StopGenerationButton
                  copy={copy}
                  onClick={() =>
                    onCancelTarget(liveBatch.id, target.generationId!)
                  }
                />
              ) : null}
              {(target.phase === "failed" ||
                target.phase === "stopped") &&
              (target.targetId || target.generationId) &&
              onRetry ? (
                <Button
                  disabled={
                    isSending ||
                    (retryLocalOnly &&
                      target.providerId !== "cove-local")
                  }
                  variant="outline"
                  type="button"
                  onClick={() =>
                    onRetry(
                      liveBatch?.id ?? "",
                      target.targetId ?? target.generationId!,
                    )
                  }
                >
                  {copy.retryGeneration}
                </Button>
              ) : null}
              {(target.phase === "failed" ||
                target.phase === "stopped") && (
                <FailureActions
                  targetId={target.targetId}
                  code={target.errorCode}
                  busy={isSending}
                />
              )}
            </article>
          );
        })
      ) : null}
    </>
  );
}
