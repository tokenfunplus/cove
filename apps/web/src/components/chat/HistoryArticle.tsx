import { LoadingStatus } from "@/components/ui/loading-status";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { type ComposerDraft } from "@/hooks/chat/use-composer-draft";
import type { BrowserApp } from "@/api/browser-apps";
import { memo, lazy, Suspense, useState, type ComponentProps } from "react";
import {
  type ConversationView,
  type GenerationBatch,
  type Message,
  type VerificationEvidence,
} from "@cove/api-contract";
import { type ApplicationCopy } from "@/messages";
import { PencilLine } from "lucide-react";
import { formatTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import { messagesStyles } from "@/styles/messages";
import { Button } from "@/components/ui/button";
import { inferenceModeForSnapshot } from "@/components/providers/model-selection";
import { lazyPanel } from "@/components/ui/lazy-panel";
import type { CardContinue } from "@/components/interactive/InteractiveAnswer";
import { BatchSources, ContextSnapshotButton } from "./SourceDocuments";
import { AssistantMessage } from "./AssistantMessage";
import { MiniAppSourceLinks } from "./MiniAppSourceLinks";
import { CurrentReply } from "./CurrentReply";
import { MessageMeta } from "./MessageMeta";
import { SavedReply } from "./SavedReply";
import { WebSearchTrace } from "./WebSearchTrace";

const InteractiveAnswer = lazyPanel(
  "interactive reply",
  async () => (await import("@/components/interactive/InteractiveAnswer")).InteractiveAnswer,
);
const PromptToApp = lazyPanel(
  "live app",
  async () => (await import("./PromptToApp")).PromptToApp,
  undefined,
  () => null,
);
const AppTurnAnswer = lazy(() => import("./AppTurnAnswer"));

type Props = {
  message: Message;
  generationTarget?: { batch: GenerationBatch; target: GenerationBatch["targets"][number] };
  snapshot?: Message["provider_snapshot"];
  userBatch?: GenerationBatch;
  cardGenerationId?: string;
  viewId: ConversationView["id"];
  archived: boolean;
  quickPanel: boolean;
  copy: ApplicationCopy;
  onVerifyAgain?: (
    id: string,
    kind: "model" | "gateway",
  ) => Promise<VerificationEvidence | undefined> | void;
  prompt?: string;
  visualReplies: boolean;
  onDraft?: (v: string) => void;
  suggestion?: ComponentProps<typeof SavedReply>["suggestion"];
  appDraft: string | ComposerDraft;
  onDraftChange?: (v: string) => void;
  retryLocalOnly: boolean;
  busy: boolean;
  singleModel: boolean;
  destination: string;
  onContinue?: CardContinue;
  appSource?: string;
  sharePrompt?: string;
  localOnly?: boolean;
  stageReply?: AttachmentDraft["stageReply"];
  liveSelection?: ComponentProps<typeof CurrentReply>["live"];
  savedSelection?: ComponentProps<typeof CurrentReply>["saved"];
  editable: boolean;
  hasDraft: boolean;
  setEditError: (error?: string) => void;
  setEditing: (v: { batch: GenerationBatch; body: string }) => void;
};
export const HistoryArticle = memo(function HistoryArticle({
  message,
  generationTarget,
  snapshot,
  userBatch,
  cardGenerationId,
  viewId,
  archived,
  quickPanel,
  copy,
  onVerifyAgain,
  prompt,
  visualReplies,
  onDraft,
  suggestion,
  appDraft,
  onDraftChange,
  retryLocalOnly,
  busy,
  singleModel,
  destination,
  onContinue,
  appSource,
  sharePrompt, stageReply, localOnly, liveSelection, savedSelection,
  editable,
  hasDraft,
  setEditError,
  setEditing,
}: Props) {
  const [chosen, choose] = useState<BrowserApp>();
  const source = {
    messageId: message.id,
    conversationId: message.conversation_id,
    body: message.body,
    snapshot,
  };
  const historyVerification = generationTarget?.target.generation.verification;
  return (
    <article
      className={cn(messagesStyles.message, `message message--${message.role}`)}
      data-app-selection-source={viewId}
      data-saved-message={message.id}
      data-generation-target={generationTarget?.target.id}
      data-timeline-anchor={message.role === "user" ? message.id : undefined}
      data-quick-panel-question={quickPanel && message.role === "user" ? "" : undefined}
      key={message.id}
    >
      <CurrentReply live={liveSelection} saved={savedSelection} answer={message.body}>
      {message.role === "user" ? (
        <>
          <span className="sr-only" data-message-meta="user">
            {copy.you}
          </span>
          {userBatch && <BatchSources batch={userBatch} />}
        </>
      ) : (
        <MessageMeta
          snapshot={snapshot}
          metrics={generationTarget?.target.generation.metrics}
          createdAt={message.created_at}
          copy={copy}
          verification={historyVerification}
          onVerifyAgain={
            generationTarget && onVerifyAgain
              ? (kind) => onVerifyAgain(generationTarget.target.id, kind)
              : undefined
          }
          mode={inferenceModeForSnapshot(generationTarget?.target.generation.snapshot ?? snapshot)}
        />
      )}
      {message.role === "assistant" ? (
        <SavedReply
          prompt={prompt}
          visualReplies={visualReplies && !message.reasoning}
          onDraft={onDraft}
          copyMode={
            generationTarget?.target.generation.configuration_snapshot.mini_app
              ? "app"
              : cardGenerationId
                ? "interactive"
                : "text"
          }
          suggestion={chosen && sharePrompt ? undefined : suggestion}
          onOpenLive={sharePrompt && suggestion?.submitted ? choose : undefined}
          source={source}
        >
          {generationTarget?.target.generation.configuration_snapshot.mini_app ? (
            <Suspense fallback={<LoadingStatus>Opening app response…</LoadingStatus>}>
              <AppTurnAnswer
                key={message.id}
                generationId={generationTarget.target.generation.id}
                reasoning={message.reasoning}
                verifiedGeneration={
                  generationTarget.target.generation.snapshot.provider_kind === "nearai"
                    ? generationTarget.target.generation.id
                    : undefined
                }
                verification={generationTarget.target.generation.verification?.status}
                scope={generationTarget.target.generation.configuration_snapshot.mini_app}
                body={message.body}
                draft={appDraft}
                change={onDraftChange}
                localRequired={retryLocalOnly || Boolean(generationTarget.batch.local_only)}
                disabled={!!archived || busy}
              />
            </Suspense>
          ) : cardGenerationId ? (
            <InteractiveAnswer
              generationId={cardGenerationId}
              visual={{ source, enabled: visualReplies, onDraft }}
              content={message.body}
              reasoning={message.reasoning}
              busy={busy || !singleModel}
              onContinue={onContinue}
              destination={destination}
            />
          ) : (
            <AssistantMessage content={message.body} reasoning={message.reasoning} />
          )}
        </SavedReply>
      ) : (
        <p className={cn(messagesStyles.message_bubble, messagesStyles.message_body)}>
          {message.body}
        </p>
      )}
      </CurrentReply>
      {sharePrompt && chosen && <PromptToApp text={sharePrompt} app={chosen} close={() => choose(undefined)}
        localOnly={localOnly} slot={stageReply ? { messageId: message.id, stage: stageReply } : undefined} />}
      <MiniAppSourceLinks
        userBody={
          message.role === "user"
            ? message.body.includes("cove://open/")
              ? message.body
              : undefined
            : appSource
        }
      />
      {message.role === "user" && (
        <div className={messagesStyles.message_promptTools}>
          {message.created_at && (
            <time className={messagesStyles.message_timestamp} dateTime={message.created_at}>
              {formatTime(message.created_at)}
            </time>
          )}
          {userBatch && <ContextSnapshotButton batch={userBatch} userBody={message.body} />}
          {editable && userBatch && (
            <Button
              variant="ghost"
              size="icon-sm"
              className={messagesStyles.message_promptAction}
              type="button"
              disabled={busy || hasDraft || archived}
              title={
                hasDraft
                  ? "Send or clear your current draft before editing a saved prompt."
                  : "Edit prompt and branch"
              }
              onClick={() => {
                setEditError(undefined);
                setEditing({ batch: userBatch, body: message.body });
              }}
            >
              <PencilLine aria-hidden="true" className="size-3.5" />
              <span className="sr-only">Edit and resend</span>
            </Button>
          )}
        </div>
      )}
      {message.role === "assistant" &&
        generationTarget?.target.generation.configuration_snapshot.web_search && (
          <WebSearchTrace info={generationTarget.target.generation.web_search} />
        )}
    </article>
  );
});
