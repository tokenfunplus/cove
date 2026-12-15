import { WebSearchTrace } from "./WebSearchTrace";
import { GenerationActivity, FailureActions } from "./ChatExperience";
import { AnswerActions, type AnswerSource } from "@/components/chat/AnswerActions";
import { MessageMeta } from "./MessageMeta";
import type { GenerationMetrics as Metrics } from "@cove/api-contract";
import { comparisonStyles } from "@/styles/comparison";
import { messagesStyles } from "@/styles/messages";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { generationFailureMessage } from "@/components/chat/generation-status";
import { AssistantMessage } from "@/components/chat/AssistantMessage";
import {
  type VerificationRefresh,
} from "@/components/verification/VerificationDetailsButton";
import { type SecureInferenceMode } from "@/lib/inference/secure-inference";
import { type ApplicationCopy } from "@/messages";
import {
  type GenerationVerification,
  type ProviderSnapshot,
} from "@cove/api-contract";
import { type ReactNode } from "react";

export type ModelAnswerPhase =
  | "pending"
  | "verifying_environment"
  | "streaming"
  | "verifying_response"
  | "completed"
  | "stopped"
  | "failed"
  | "unknown";

export function ModelAnswerCard({
  webSearch,
  webSearchEnabled,
  activity,
  answer,
  metrics,
  targetId,
  providerName,
  modelId,
  snapshot,
  verification,
  mode,
  body,
  reasoning,
  phase,
  errorCode,
  createdAt,
  actions,
  selected = false,
  showSelectionBadge = true,
  copy,
  onVerifyAgain,
  onStop,
}: {
  webSearch?: import("@cove/api-contract").WebSearchInfo;
  webSearchEnabled?: boolean;
  activity?: string;
  answer?: AnswerSource;
  metrics?: Metrics;
  targetId: string;
  providerName?: string;
  modelId: string;
  snapshot?: ProviderSnapshot;
  verification?: GenerationVerification;
  mode?: SecureInferenceMode;
  body: string;
  reasoning?: string;
  phase: ModelAnswerPhase;
  errorCode?: string;
  createdAt?: string;
  actions?: ReactNode;
  selected?: boolean;
  showSelectionBadge?: boolean;
  copy: ApplicationCopy;
  onVerifyAgain?: VerificationRefresh;
  onStop?: () => void;
}) {
  const waiting =
    phase === "pending" ||
    phase === "verifying_environment" ||
    phase === "streaming" ||
    phase === "verifying_response";
  const stateMessage =
    phase === "stopped"
      ? copy.generationStopped
      : phase === "failed"
        ? generationFailureMessage(
            errorCode ?? verification?.failure_code,
            copy,
            verification?.evidence_summary,
          )
        : phase === "unknown"
          ? copy.generationDeliveryUnknown
          : "";
  const content = (body || reasoning) && (
    <AssistantMessage
      content={body}
      reasoning={reasoning}
      streaming={phase === "streaming"}
    />
  );
  return (
    <article
      className={cn(
        comparisonStyles.modelAnswerCard,
        `model-answer-card--${phase}`,
        selected && "model-answer-card--selected",
      )}
      data-generation-target={targetId}
    >
      <header className={comparisonStyles.modelAnswerCard_header}>
        <h3 className="sr-only">{providerName ? `${modelId} · ${providerName}` : modelId}</h3>
        <MessageMeta
          stacked
          modelId={modelId}
          providerName={providerName}
          snapshot={snapshot}
          metrics={metrics}
          createdAt={createdAt}
          verification={verification}
          mode={mode}
          copy={copy}
          onVerifyAgain={onVerifyAgain}
        />
        {selected && showSelectionBadge && (
          <span className={comparisonStyles.modelAnswerCard_selected}>
            <Check aria-hidden="true" className="size-3.5" />
            {copy.selectedAnswer}
          </span>
        )}
      </header>
      <div className={comparisonStyles.modelAnswerCard_body}>
        {waiting && activity && (
          <p role="status" className="text-xs text-muted-foreground">{activity}</p>
        )}
        {waiting && (
          <GenerationActivity
            onStop={onStop}
            stopWhenStalledOnly
            phase={phase}
            body={body}
            reasoning={reasoning}
          />
        )}
        {answer ? (
          <AnswerActions source={answer} actions={actions}>
            {content}
          </AnswerActions>
        ) : content}
        {stateMessage && (
          <p className={cn(messagesStyles.message_body, "message__state")}>
            {stateMessage}
          </p>
        )}
        {phase === "failed" && (
          <FailureActions targetId={targetId} code={errorCode ?? verification?.failure_code} />
        )}
      </div>
      {!waiting && webSearchEnabled && <WebSearchTrace info={webSearch} />}
      {!answer && actions && (
        <footer className={comparisonStyles.modelAnswerCard_actions}>
          {actions}
        </footer>
      )}
    </article>
  );
}
