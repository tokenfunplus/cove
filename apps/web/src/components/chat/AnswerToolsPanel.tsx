import { reduceChatMotion } from "@/theme/motion";
import { useDraftText } from "@/hooks/chat/use-composer-draft";
import { answerProse } from "@/lib/chat/reasoning";
import { answerToolsCopy as toolCopy } from "@/messages/answer-tools";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp, Copy, Download, MessagesSquare, NotebookPen,
  Redo2, SquarePen, Undo2, WandSparkles, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogOverlay,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConversationPanel } from "@/components/chat/ConversationPanel";
import { AnswerToolsContext } from "@/components/chat/AnswerActions";
import { CanvasPreview } from "../studio/CanvasPreview";
import { CanvasActions } from "../studio/CanvasActions";
import { LiveStreamContext } from "@/hooks/chat/use-live-stream";
import { ModelAnswerCard } from "@/components/chat/ModelAnswerCard";
import { inferenceModeForSnapshot } from "@/components/providers/model-selection";
import type { AnswerTools } from "@/hooks/chat/use-answer-tools";
import { DraftDiff } from "../studio/DraftDiff";
import { copyText } from "@/lib/clipboard";
import { workspaceStyles } from "@/styles/workspace";
import { answerToolsStyles as styles } from "@/styles/answer-tools";

const wordSegmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "word" })
  : undefined;

function countWords(text: string) {
  if (!wordSegmenter) return text.match(/\S+/g)?.length ?? 0;
  let count = 0;
  for (const word of wordSegmenter.segment(text)) {
    if (word.isWordLike) count++;
  }
  return count;
}

export function AnswerToolsPanel({ tools }: { tools: AnswerTools }) {
  const {
    open,
    setOpen,
    tab,
    setTab,
    state,
    busy,
    externalBusy,
    history,
    documentSource,
  } = tools;
  const [view, setView] = useState<"edit" | "split" | "preview" | "changes">("edit");
  useEffect(() => setView("edit"), [documentSource?.messageId]);
  const preview = useDeferredValue(history.content);
  const words = useMemo(() => countWords(preview), [preview]);
  const revisionAction = tools.revisionRange ? toolCopy.rewriteSelection : toolCopy.reviseDraft;
  const switchLabel = tab === "ask" ? toolCopy.workbench : toolCopy.sideConversation;
  const editor = useRef<HTMLTextAreaElement>(null);
  const revisionReview = useRef<HTMLElement>(null);
  useEffect(() => {
    if (tools.candidate === undefined) return;
    revisionReview.current?.scrollIntoView({ block: "nearest", behavior: reduceChatMotion() ? "instant" : "smooth" });
  }, [tools.candidate]);
  const question = useDraftText(open && tab === "ask" && !tools.sideConversation ? state.draft : "");
  const disabled = busy || externalBusy;
  const revisionBatch = tools.sideConversation?.generation_batches?.find(
    (batch) => batch.id === state.generationBatch?.id,
  );
  const revisionMessages =
    tools.revisionTask?.sideId === tools.sideConversation?.id
      ? (tools.sideConversation?.messages.filter(
          (message) =>
            message.role === "assistant" &&
            message.generation_batch_id === state.generationBatch?.id,
        ) ?? [])
      : [];
  const savedRevisionAttempts = new Set(
    revisionBatch?.targets.filter(target => revisionMessages.some(message => message.id === target.generation.assistant_message_id))
      .map(target => target.generation.id),
  );
  const liveRevisionTargets = state.liveTurn?.targets?.filter(target =>
    busy || target.phase !== "completed" || !savedRevisionAttempts.has(target.generationId ?? ""),
  ) ?? [];
  const canApply = tools.revisionTask?.base === history.content;
  const proposals = useMemo(() => {
    const eligible = new Map<string, string>();
    if (!revisionBatch || tools.revisionTask?.sideId !== tools.sideConversation?.id)
      return eligible;
    for (const { generation } of revisionBatch.targets) {
      if (
        generation.state !== "completed" ||
        ["failed", "pending"].includes(generation.verification?.status ?? "")
      ) continue;
      const message = tools.sideConversation?.messages.find(
        (m) => m.role === "assistant" && m.generation_batch_id === revisionBatch.id &&
          m.id === generation.assistant_message_id,
      );
      if (!message) continue;
      const prose = answerProse(message.body, revisionBatch.interactive);
      if (prose.trim()) eligible.set(message.id, prose);
    }
    return eligible;
  }, [revisionBatch, tools.sideConversation, tools.revisionTask?.sideId]);
  if (!open) return null;
  const currentProposal = tools.candidate !== undefined &&
    Array.from(proposals.values()).includes(tools.candidate);
  const candidateRange = tools.revisionTask?.range;
  const candidateDocument =
    tools.candidate === undefined
      ? undefined
      : candidateRange && candidateRange.end > candidateRange.start
        ? history.content.slice(0, candidateRange.start) +
          tools.candidate +
          history.content.slice(candidateRange.end)
        : tools.candidate;
  function downloadDraft() {
    const url = URL.createObjectURL(
      new Blob([history.content], { type: "text/markdown;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "cove-workbench.md";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    tools.markExported();
  }
  return (
    <AnswerToolsContext.Provider value={undefined}>
      <aside aria-label={toolCopy.title} aria-busy={busy} className={styles.panel} data-tool={tab}>
        {tab === "write" && documentSource && (
          <div className={styles.draftBar}>
            <div className={styles.modes}>
              {[
                ["edit", toolCopy.edit],
                ["split", "Split"],
                ["preview", toolCopy.preview],
                ["changes", toolCopy.changes],
              ].map(([value, label]) => (
                <Button
                  key={value}
                  size="xs"
                  variant="ghost"
                  className={styles.mode}
                  aria-pressed={view === value}
                  onClick={() => {
                    tools.dispatch({ type: "checkpoint" });
                    setView(value as typeof view);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
            <div className={styles.draftControls}>
              <div className={styles.draftActions}>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={toolCopy.undo}
                  title={toolCopy.undo}
                  disabled={!history.past.length || busy}
                  onClick={() => tools.dispatch({ type: "undo" })}
                >
                  <Undo2 />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={toolCopy.redo}
                  title={toolCopy.redo}
                  disabled={!history.future.length || busy}
                  onClick={() => tools.dispatch({ type: "redo" })}
                >
                  <Redo2 />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  title={toolCopy.copy}
                  onClick={() =>
                    void copyText(history.content).then((ok) =>
                      tools.setFeedback(
                        ok ? toolCopy.copied : toolCopy.copyFailed,
                      ),
                    )
                  }
                >
                  <Copy />
                  <span className="sr-only">{toolCopy.copy}</span>
                </Button>
                <Button size="icon-xs" variant="ghost" title={toolCopy.download} onClick={downloadDraft}>
                  <Download />
                  <span className="sr-only">{toolCopy.download}</span>
                </Button>
              </div>
              <CanvasActions key={documentSource.messageId} tools={tools} />
            </div>
          </div>
        )}
        <header className={styles.header}>
          {tab === "write" ? (
            <>
              <h2 className={styles.draftLabel}>
                <NotebookPen size={15} aria-hidden="true" />
                {documentSource ? toolCopy.workingDraft : toolCopy.workbench}
              </h2>
              {documentSource?.canvas && (
                <span className="text-xs text-muted-foreground">v{documentSource.canvas.revision}</span>
              )}
              {documentSource?.snapshot?.model_id && (
                <span className="truncate text-xs text-muted-foreground" title={documentSource.snapshot.model_id}>
                  from {documentSource.snapshot.model_id}
                </span>
              )}
            </>
          ) : (
            <h2 className={`${workspaceStyles.sectionTitle} flex items-center gap-2`}>
              <MessagesSquare size={18} aria-hidden="true" className="text-primary" />
              {toolCopy.sideConversation}
            </h2>
          )}
          <div className={styles.tabs} role="group" aria-label={toolCopy.toolChoice}>
            <Button
              title={switchLabel}
              disabled={busy}
              size="xs"
              variant="ghost"
              className={styles.tab}
              onClick={() => setTab(tab === "ask" ? "write" : "ask")}
            >
              {tab === "ask" ? <SquarePen /> : <MessagesSquare />}
              <span className="@max-[25rem]/tools:sr-only">{switchLabel}</span>
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={toolCopy.close}
              title={toolCopy.close}
              className="size-7"
              onClick={() => setOpen(false)}
            >
              <X />
            </Button>
          </div>
        </header>
        {tools.feedback && (
          <div
            role="status"
            className="border-b border-border bg-muted px-4 py-2 text-xs"
          >
            {tools.feedback}
          </div>
        )}
        {tab === "ask" ? (
          <>
            <div className="space-y-2 border-b border-border p-4">
              {tools.quote && (
                <blockquote className={styles.quote}>{tools.quote}</blockquote>
              )}
              <p className={styles.hint}>{toolCopy.sideNotice}</p>
            </div>
            {tools.sideConversation ? (
              <ConversationPanel
                contextChangePending={tools.commands.contextChangePending}
                retryContextRefresh={tools.commands.retryContextRefresh}
                focusMode
                composerId="side-generation-input"
                privateMode={tools.privateMode}
                history={tools.sideHistory}
                view={tools.sideConversation}
                copy={tools.copy}
                attachmentDraft={tools.attachments}
                imageTargetWarning={tools.commands.imageTargetWarning}
                draft={state.draft}
                onDraftChange={state.setDraft}
                onSend={() => void tools.sendQuestion()}
                onCancel={() => void tools.cancel()}
                isSending={busy}
                navigationBusy={externalBusy}
                liveTurn={state.liveTurn}
                liveStream={state.liveStream}
                generationBatch={state.generationBatch}
                generationBatches={
                  tools.sideConversation.generation_batches ?? []
                }
                activeModelSet={tools.activeModelSet}
                profiles={tools.providerProfiles}
                providerStatus={tools.selectionStatus}
                onRetry={(batchId, targetId) =>
                  void tools.commands.handleRetry(batchId, targetId)
                }
                onSelectAnswer={(batchId, generationId) =>
                  void tools.commands.handleSelectAnswer(batchId, generationId)
                }
                onSkipContext={(batchId) =>
                  void tools.commands.handleSkipContext(batchId)
                }
                onCancelTarget={(batchId, generationId) =>
                  void tools.commands.handleCancelTarget(batchId, generationId)
                }
              />
            ) : (
              <div className={`${styles.body} flex flex-col justify-end gap-3`}>
                <label htmlFor="side-question" className="text-sm font-medium">
                  {toolCopy.questionLabel}
                </label>
                <Textarea
                  id="side-question"
                  value={question}
                  onChange={(event) => state.setDraft(event.target.value)}
                  placeholder={toolCopy.questionPlaceholder}
                  disabled={disabled}
                />
                <Button
                  disabled={
                    disabled ||
                    !tools.quote ||
                    !question.trim() ||
                    tools.selectionStatus !== "ready"
                  }
                  onClick={() => void tools.sendQuestion()}
                >
                  {toolCopy.sendQuestion}
                </Button>
                {busy && (
                  <Button variant="outline" onClick={() => void tools.cancel()}>
                    {toolCopy.stop}
                  </Button>
                )}
              </div>
            )}
          </>
        ) : documentSource ? (
          <>
            <div className={styles.draftBody}>
              {documentSource.canvas && (
                <h3 className={styles.draftTitle}>{documentSource.canvas.title}</h3>
              )}
              {view === "edit" || view === "split" ? (
                <div className={view === "split" ? styles.draftSplit : "flex min-h-28 flex-1"}>
                  <Textarea
                    ref={editor}
                    aria-label={toolCopy.workingDraft}
                    className={styles.editor}
                    value={history.content}
                    maxLength={120000}
                    disabled={busy}
                    onChange={(event) =>
                      tools.dispatch({
                        type: "edit",
                        content: event.target.value,
                      })
                    }
                    onBlur={() => tools.dispatch({ type: "checkpoint" })}
                    onSelect={(event) => {
                      const { selectionStart: start, selectionEnd: end } = event.currentTarget;
                      tools.setRevisionRange(end > start ? { start, end } : undefined);
                    }}
                  />
                  {view === "split" && (
                    <section className={styles.livePreview} aria-label="Live preview" data-draft-preview>
                      <CanvasPreview body={preview} />
                    </section>
                  )}
                </div>
              ) : view === "preview" ? (
                <div data-draft-preview><CanvasPreview body={history.content} /></div>
              ) : (
                <DraftDiff before={documentSource.body} after={history.content} />
              )}
              {tools.revisionTask && liveRevisionTargets.length > 0 && (
                <div className="space-y-2" role="status">
                  {busy && <p className={styles.hint}>{toolCopy.preparingRevision}</p>}
                  <LiveStreamContext value={state.liveStream}>
                    {liveRevisionTargets.map((target) => (
                      <ModelAnswerCard
                        key={target.key}
                        targetId={target.targetId ?? target.key}
                        modelId={target.modelId}
                        body={target.assistantBody}
                        reasoning={target.reasoningBody}
                        phase={target.phase}
                        snapshot={target.snapshot}
                        errorCode={target.errorCode}
                        copy={tools.copy}
                      />
                    ))}
                  </LiveStreamContext>
                </div>
              )}
              {!busy &&
                revisionMessages.map((message) => {
                  const attempt = revisionBatch?.targets.find(
                    (target) =>
                      target.generation.assistant_message_id === message.id,
                  )?.generation;
                  return (
                    <section
                      key={message.id}
                      className="space-y-2 rounded-xl border border-border p-3"
                      aria-label={toolCopy.proposedRevision}
                    >
                      <ModelAnswerCard
                        targetId={attempt?.id ?? message.id}
                        modelId={
                          message.provider_snapshot?.model_id ?? "Assistant"
                        }
                        providerName={message.provider_snapshot?.provider_name}
                        body={message.body}
                        reasoning={message.reasoning}
                        phase="completed"
                        copy={tools.copy}
                        snapshot={message.provider_snapshot}
                        verification={attempt?.verification}
                        mode={inferenceModeForSnapshot(
                          message.provider_snapshot,
                        )}
                        metrics={attempt?.metrics}
                        actions={
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!canApply || !proposals.has(message.id)}
                            onClick={() => tools.setCandidate(proposals.get(message.id))}
                          >
                            {toolCopy.reviewChanges}
                          </Button>
                        }
                      />
                      {!canApply && (
                        <p className={styles.hint}>{toolCopy.staleRevision}</p>
                      )}
                    </section>
                  );
                })}
              {candidateDocument !== undefined && (
                <section
                  ref={revisionReview}
                  className="space-y-3 rounded-xl border border-primary/30 p-3"
                  aria-label={toolCopy.reviewRevision}
                >
                  <h3 className="text-sm font-semibold">
                    {toolCopy.proposedChanges}
                  </h3>
                  <DraftDiff
                    before={history.content}
                    after={candidateDocument}
                  />
                  <div className={styles.actions}>
                    <Button
                      size="sm"
                      disabled={!canApply || !currentProposal}
                      onClick={() => {
                        tools.applyCandidate();
                        setView("edit");
                        requestAnimationFrame(() => editor.current?.scrollIntoView({ block: "nearest", behavior: reduceChatMotion() ? "instant" : "smooth" }));
                      }}
                    >
                      {toolCopy.applyRevision}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => tools.setCandidate(undefined)}
                    >
                      {toolCopy.dismiss}
                    </Button>
                  </div>
                </section>
              )}
            </div>
            <div className={styles.footer}>
              <div className="flex items-center justify-between gap-3 px-1 text-[11px] text-muted-foreground">
                <span className="shrink-0 tabular-nums">{words} {words === 1 ? "word" : "words"}</span>
                <span className="text-right" title="Edits stay separate from chat history and context.">
                  {documentSource.conversationId ? "Original chat preserved" : "Edits stay separate from chat"}
                </span>
              </div>
              {history.content.length > 120000 && (
                <p role="alert" className={styles.hint}>{toolCopy.draftTooLong}</p>
              )}
              {tools.revisionRange && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>
                    {tools.revisionRange.end - tools.revisionRange.start}{" "}
                    characters selected for rewriting
                  </span>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => tools.setRevisionRange(undefined)}
                  >
                    {toolCopy.wholeDraft}
                  </Button>
                </div>
              )}
              <div className={styles.revisionBox}>
                <WandSparkles aria-hidden="true" size={16} className="mt-2 shrink-0 text-muted-foreground" />
                <Textarea
                  aria-label={toolCopy.revisionRequest}
                  aria-describedby="revision-notice"
                  rows={1}
                  className={styles.revisionField}
                  value={tools.revisionInstruction}
                  onChange={(event) =>
                    tools.setRevisionInstruction(event.target.value)
                  }
                  placeholder={toolCopy.revisionPlaceholder}
                  disabled={disabled}
                />
                <Button
                  size="icon-sm"
                  className="rounded-full"
                  title={revisionAction}
                  disabled={
                    disabled ||
                    history.content.length > 120000 ||
                    !tools.revisionInstruction.trim() ||
                    !history.content.trim() ||
                    tools.selectionStatus !== "ready"
                  }
                  onClick={() => void tools.requestRevision()}
                >
                  <ArrowUp />
                  <span className="sr-only">{revisionAction}</span>
                </Button>
                {busy && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void tools.cancel()}
                  >
                    {toolCopy.stop}
                  </Button>
                )}
              </div>
              <p
                id="revision-notice"
                className={`${styles.hint} ${!tools.revisionInstruction && !busy ? "hidden group-focus-within/revision:block" : ""}`}
              >
                {toolCopy.revisionNotice}{" "}
                {documentSource.conversationId
                  ? "The source chat’s current project context also applies."
                  : "This opens a new ungrouped chat."}
              </p>
            </div>
          </>
        ) : (
          <div className={`${styles.body} flex`}>
            <div className="m-auto flex max-w-xs flex-col items-center gap-3 text-center">
              <h3 className={styles.draftTitle}>Open a draft</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{toolCopy.emptyWorkbench}</p>
              <CanvasActions tools={tools} />
            </div>
          </div>
        )}
      </aside>
      <Dialog
        open={Boolean(tools.replacement)}
        onClose={() => tools.setReplacement(undefined)}
        label={toolCopy.replaceDraft}
        className="fixed inset-0 z-50 grid place-items-center p-4"
      >
        <DialogOverlay />
        <DialogContent className="w-full max-w-sm space-y-4 rounded-2xl p-5">
          <DialogTitle>{toolCopy.replaceDraftTitle}</DialogTitle>
          <p className={styles.hint}>{toolCopy.replaceDraftNotice}</p>
          <div className={styles.actions}>
            <Button
              variant="outline"
              onClick={() => tools.setReplacement(undefined)}
            >
              {toolCopy.keepDraft}
            </Button>
            <Button disabled={disabled} onClick={tools.confirmReplacement}>
              {toolCopy.replaceDraft}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </AnswerToolsContext.Provider>
  );
}
