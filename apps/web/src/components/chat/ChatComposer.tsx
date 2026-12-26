import { useComposerApps } from "./use-composer-apps";
import { type ComposerDraft, useDraftText } from "@/hooks/chat/use-composer-draft";
import {
  AppStarters,
  appDiscoveryIntent,
  ChatDiscoveryBridge,
} from "./AppDiscovery";
import { useNarrowLayout } from "@/hooks/use-media-query";
import { DeliveryTarget } from "./DeliveryTarget";
import { DraftActions } from "./DraftActions";
import { DraftEstimate } from "../studio/DraftEstimate";
import { deliverySummary } from "@/lib/chat/delivery";
import { ComposerCardReference } from "@/components/interactive/ComposerCardReference";
import { Checkbox } from "@/components/ui/checkbox";
import { TaskEntry } from "@/components/tasks/TaskEntry";
import { ComposerLocalTools } from "./ComposerLocalTools";
import { ProjectInputSummary } from "@/components/projects/ProjectInputSummary";
import {
  ArrowUp,
  Globe,
  HardDrive,
  LoaderCircle,
  LockKeyhole,
  Square,
} from "lucide-react";
import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useRef,
  useMemo,
  type ReactNode,
  type RefObject,
} from "react";
import { AppMentionMenu } from "@/components/browserapps/AppMentionMenu";
import {
  type ConversationView,
  type MiniAppTurnScope,
  type ProviderProfile,
} from "@cove/api-contract";
import { type ActiveModelSet } from "@/components/providers/model-selection";
import { composerShortcut, shouldSubmitComposerKey } from "@/components/chat/composer-keyboard";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { Textarea } from "@/components/ui/textarea";
import { type ApplicationCopy } from "@/messages";
import { chatStyles } from "@/styles/chat";
import { cn } from "@/lib/utils";
import {
  AttachmentDraft,
  type AttachmentAction,
} from "@/components/chat/AttachmentDraft";
import { DraftContext } from "@/components/chat/DraftContext";
import { lazyPanel } from "@/components/ui/lazy-panel";
import { type AttachmentDraft as AttachmentDraftState } from "@/hooks/chat/use-attachment-draft";

const QuickPanelTools = lazyPanel(
  "Quick Panel tools",
  async () => (await import("./QuickPanelTools")).QuickPanelTools,
);
const MealEditSuggestion = lazyPanel(
  "menu suggestion",
  async () => (await import("./MealEditSuggestion")).MealEditSuggestion,
  undefined,
  () => null,
);
const ComposerAppPicker = lazy(() => import("./ComposerAppPicker"));

export type ComposerProps = {
  completion?: string;
  interactive?: boolean;
  visualReplies?: boolean;
  execution?: {
    localOnly: boolean;
    setLocalOnly: (value: boolean) => void;
    openLocalModels: () => void;
    localChoice?: { name: string; select: () => void };
    discover?: (purpose:"speak"|"image_generation") => void;
  };
  webSearch?: {
    enabled: boolean;
    busy: boolean;
    toggle: () => void;
    budgetLabel?: string;
    searchProvider?: string;
  };
  composerId?: string;
  compact?: boolean;
  quickPanel?: boolean;
  quickPanelModelControl?: ReactNode;
  modelPickerRef?: (node: HTMLDivElement | null) => void;
  connectionReady?: boolean;
  attachmentDraft?: AttachmentDraftState;
  fileInputRef?: RefObject<HTMLInputElement | null>;
  imageTargetWarning?: string;
  view: ConversationView;
  copy: ApplicationCopy;
  activeModelSet: ActiveModelSet;
  profiles: ProviderProfile[];
  draft: string | ComposerDraft;
  onDraftChange: (value: string) => void;
  onSend: (scope?: MiniAppTurnScope, accepted?: () => void) => void;
  onCancel?: () => void;
  isSending: boolean;
  navigationBusy?: boolean;
  catalogLoading: boolean;
  privateMode: boolean;
  onChooseModel?: () => void;
  requiresContextChoice: boolean;
  composerRef: RefObject<HTMLTextAreaElement | null>;
};
export function ChatComposer({
  completion,
  interactive,
  visualReplies,
  execution,
  webSearch,
  composerId = "generation-input",
  compact = false,
  quickPanel = false,
  quickPanelModelControl,
  modelPickerRef,
  connectionReady = true,
  attachmentDraft,
  fileInputRef,
  imageTargetWarning,
  view,
  copy,
  activeModelSet,
  profiles,
  draft: draftSource,
  onDraftChange,
  onSend,
  onCancel,
  isSending,
  navigationBusy = false,
  catalogLoading,
  privateMode,
  composerRef,
  requiresContextChoice,
  onChooseModel,
}: ComposerProps) {
  const draft = useDraftText(draftSource);
  const [composing, setComposing] = useState(false);
  const [suggestionHost, setSuggestionHost] = useState<HTMLDivElement | null>(null);
  const dismissSuggestions = useRef<(() => void) | undefined | null>(null);
  const mainComposer = !quickPanel && composerId === "generation-input";
  const standardComposer = mainComposer && !compact;
  const belowComposer = mainComposer && !view.messages.length;
  const shortViewport = useNarrowLayout("(max-height: 620px)");
  const focusTasks = useRef<(() => void) | null>(null);
  const tasksInTools = compact && mainComposer;
  const narrow = useNarrowLayout("(width < 490px)");
  const {
    appWorkspace, bindAppDraft, mention, mentionVisible, mentionKeyboard, setCaret,
    setDismissedMention, selectedApp, setAppTurn, appTargetAllowed, appsOpen,
    openApps, closeApps, discoveryPrompt, initialApp, availableApps, setAvailableApps, submit: submitChat,
  } = useComposerApps({
    view, quickPanel, draft, isSending, navigationBusy, attachmentDraft, onDraftChange, activeModelSet, webSearch, profiles, onSend,
  });
  useEffect(() => {
    const textarea = composerRef.current;
    if (!compact || !textarea) return;
    const resize = () => {
      textarea.style.height = "auto";
      textarea.style.height = `${textarea.scrollHeight}px`;
    };
    resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      textarea.style.removeProperty("height");
    };
  }, [compact, draft, composerRef]);

  const localMismatch = Boolean(
    execution?.localOnly &&
      (webSearch?.enabled ||
        activeModelSet.some(
          (target) =>
            profiles.find((p) => p.id === target.providerId)?.kind !== "local",
        )),
  );
  const retrieved = attachmentDraft?.attachments.some(
    (item) => item.snapshot?.retrieval,
  );
  const delivery = useMemo(
    () => deliverySummary(activeModelSet, profiles),
    [activeModelSet, profiles],
  );
  const { recipients: targets, destinations, mixed, allLocal } = delivery;
  const searchNotice = webSearch?.enabled
    ? "Search queries may go to " + (webSearch.searchProvider ?? "your search provider") + ". Opening pages contacts their websites."
    : undefined;
  const executionNotice = allLocal
    ? "Experimental local model. Check facts, code and citations."
    : "Your question, selected history, project context and attachments go to the selected models.";
  const toolsDisabled = isSending || navigationBusy || !connectionReady;
  const [dismissedHint, dismissHint] = useState<string>();
  const replyId = view.messages.at(-1)?.id;
  const hint = completion && replyId && dismissedHint !== replyId && !draft && !composing &&
    !toolsDisabled && !requiresContextChoice && !compact && !quickPanel && !selectedApp &&
    !mention && !appsOpen && !appWorkspace?.panel && !attachmentDraft?.attachments.length
    ? completion : undefined;
  function acceptHint() {
    if (!hint) return;
    dismissHint(replyId);
    useText(hint);
  }
  const webSearchDisabled = Boolean(
    webSearch?.busy ||
      isSending ||
      navigationBusy ||
      execution?.localOnly ||
      (allLocal && !webSearch?.enabled),
  );
  const localWarning = localMismatch && (
    <p role="alert" className="text-destructive">
      Choose an installed local chat model to send in this mode.{" "}
      <Button type="button" variant="link" size="xs" className="h-auto max-w-full whitespace-normal" disabled={toolsDisabled}
        onClick={execution?.localChoice?.select ?? execution?.openLocalModels}>
        {execution?.localChoice ? "Use " + execution.localChoice.name : "Choose local model"}
      </Button>
    </p>
  );
  function useText(value: string) {
    onDraftChange(value);
    requestAnimationFrame(() => composerRef.current?.focus());
  }
  const canSend =
    connectionReady &&
    !localMismatch &&
    !imageTargetWarning &&
    (!selectedApp || appTargetAllowed) &&
    !navigationBusy &&
    !attachmentDraft?.invalid &&
    !isSending &&
    !catalogLoading &&
    !requiresContextChoice &&
    Boolean(draft.trim() || attachmentDraft?.hasImage);
  const canDiscover =
    !selectedApp &&
    !quickPanel &&
    connectionReady &&
    !navigationBusy &&
    !isSending &&
    appDiscoveryIntent(draft, availableApps).discover;
  const source = attachmentDraft?.attachments.length === 1 ? attachmentDraft.attachments[0] : undefined;
  const selection = source?.selection;
  const editor = appWorkspace?.mealEditor;
  const menu = mainComposer && !selectedApp && !webSearch?.enabled && activeModelSet.length === 1 &&
    selection && editor?.selection === selection && editor.messageId === selection.messageId && view.messages.at(-1)?.id === selection.messageId &&
    source.snapshot?.app_context?.instance === editor.app.id &&
    source.snapshot.app_context.release === editor.app.releaseId ? editor : undefined;
  const edit = menu && selection && menu.matches(draft, selection.text) ? menu : undefined;
  const canSubmit = !editor?.busy && (canSend || (!edit && canDiscover));
  function submit() {
    if (!edit) return submitChat();
    if (edit.submit(draft.trim())) useText("");
  }
  const actionLabel = isSending ? copy.stopGeneration : edit ? "Update menu in " + edit.name : copy.sendMessage;
  function renderInput(attach?: AttachmentAction, webpage?: AttachmentAction) {
    const groupTools = !quickPanel && (compact || narrow);
    const localTools = (context?: { open: () => void; disabled: boolean }) => attachmentDraft && (
      <ComposerLocalTools
        key={view.id}
        attachments={attachmentDraft}
        projectId={view.project_id}
        disabled={toolsDisabled}
        onApps={() => openApps()}
        onTasks={tasksInTools ? () => focusTasks.current?.() : undefined}
        onManage={execution?.openLocalModels}
        onUseText={text => {
          useText(draft.trim() ? draft + "\n\n" + text : text);
          return true;
        }}
        onDiscover={execution?.discover}
        onWrite={instruction => useText(instruction + "\n\n" + draft)}
        compact={compact}
        attach={compact ? attach : undefined}
        webpage={groupTools ? webpage : undefined}
        context={context}
      />
    );
    const contextAction = attachmentDraft ? (
      <DraftContext
        interactive={interactive}
        visualReplies={visualReplies}
        compact
        destinations={targets.map(target => target.detail)}
        hasLocal={targets.some(target => target.local)}
        searchNotice={searchNotice}
        conversationId={view.id}
        body={draft}
        attachments={attachmentDraft}
        disabled={
          isSending || navigationBusy || (quickPanel && !connectionReady)
        }
        showTrigger={!quickPanel && !groupTools}
        renderTools={
          quickPanel
            ? (open, disabled) => (
                <QuickPanelTools
                  attachments={attachmentDraft}
                  disabled={toolsDisabled}
                  webpage={webpage}
                  context={view.id ? { open, disabled } : undefined}
                  webSearch={
                    webSearch && { ...webSearch, disabled: webSearchDisabled }
                  }
                  localOnly={
                    execution && {
                      enabled: execution.localOnly,
                      disabled: Boolean(webSearch?.busy),
                      toggle: execution.setLocalOnly,
                    }
                  }
                  onUseText={text => useText(draft.trim() ? draft + "\n\n" + text : text)}
                  onApps={() => openApps()}
                  onManage={execution?.openLocalModels}
                />
              )
            : (open, disabled) => localTools(groupTools ? { open, disabled } : undefined)
        }
      />
    ) : (
      <span
        className={cn(
          chatStyles.generationComposer_contextNote,
          compact && "sr-only",
        )}
      >
        {copy.contextSnapshot.toUpperCase()} ·{" "}
        {
          (view.generation_batches ?? []).filter(
            (batch) => batch.context_frozen,
          ).length
        }{" "}
        TURNS
      </span>
    );
    return (
      <>
        <ChatDiscoveryBridge enabled={!quickPanel} change={setAvailableApps} />
        {!quickPanel && !view.messages.length && !draft && !attachmentDraft?.attachments.length && (
          <AppStarters
            apps={availableApps}
            open={(id, question) => {
              if (question && !draft.trim()) onDraftChange(question);
              openApps(id);
            }}
          />
        )}
        {selectedApp && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>
              Next message · {selectedApp.name} ·{" "}
              {selectedApp.scope.actions.length} selected actions
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setAppTurn(undefined)}
            >
              Remove app
            </Button>
            {!appTargetAllowed && (
              <p role="status">
                Select one model and turn off web search to use these actions.
              </p>
            )}
          </div>
        )}
        {appsOpen && (
          <Suspense fallback={null}>
            <ComposerAppPicker
              key={view.id}
              surface={quickPanel ? "panel" : "chat"}
              draft={draft}
              localRequired={execution?.localOnly}
              close={closeApps}
              initialInstance={initialApp}
              introduction={
                discoveryPrompt ? (
                  <div className="grid gap-2 text-sm">
                    <p>
                      Choose an installed app and the actions it may use for
                      this message. Your draft stays here until you send it.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canSend}
                      onClick={() => {
                        closeApps();
                        onSend();
                      }}
                    >
                      Send message without app actions
                    </Button>
                  </div>
                ) : undefined
              }
              onScope={
                quickPanel
                  ? undefined
                  : (scope, name) => {
                      setAppTurn({ conversation: view.id, scope, name });
                      closeApps();
                    }
              }
              change={onDraftChange}
              busy={isSending || !!navigationBusy}
            />
          </Suspense>
        )}
        {view.project_id && (
          <ProjectInputSummary
            id={view.project_id}
            attachments={attachmentDraft}
          />
        )}
        {interactive && activeModelSet.length === 1 && (
          <ComposerCardReference
            view={view}
            disabled={isSending || navigationBusy}
          />
        )}
        {!belowComposer && <div ref={setSuggestionHost} className="min-w-0 basis-full empty:hidden" />}
        {menu && selection && !edit && !menu.busy && canSend && draft.trim() && draft.length <= 360 &&
          menu.app.grants.includes("ai.generate") && (
            <MealEditSuggestion
              key={JSON.stringify([source.key, draft, activeModelSet, execution?.localOnly])}
              editor={menu} summary={selection.text} request={draft.trim()}
              localOnly={!!execution?.localOnly} onApplied={() => useText("")}
            />
          )}
        {edit && <div className="flex items-center justify-between gap-2 text-xs" role="status">
          <span>Update menu in <strong>{edit.name}</strong> · Local edit</span>
          <Button size="xs" type="button" variant="outline" disabled={!canSend || edit.busy}
            onClick={submitChat}>Ask the model instead</Button>
        </div>}
        <label htmlFor={composerId}>{copy.sendMessage}</label>
        {mentionVisible && mention && (
          <AppMentionMenu
            key={mention.query}
            query={mention.query}
            id={composerId + "-apps"}
            keyboard={mentionKeyboard}
            anchor={composerRef}
            dismiss={() =>
              setDismissedMention(`${mention.start}:${mention.query}`)
            }
            choose={(app) => {
              const value =
                draft.slice(0, mention.start) + draft.slice(mention.end);
              onDraftChange(value);
              appWorkspace!.open(bindAppDraft(), app.id, true);
              setCaret(-1);
              requestAnimationFrame(() => {
                composerRef.current?.focus();
                composerRef.current?.setSelectionRange(
                  mention.start,
                  mention.start,
                );
              });
            }}
          />
        )}
        <div className={compact ? "contents" : "relative"}>
          <Textarea
            className={cn("focus-visible:ring-0 focus-visible:outline-none focus-visible:bg-transparent", hint && "!pr-14")}
            aria-description={hint ? "Press Tab to insert the suggestion, or Escape to dismiss it." : undefined}
            id={composerId}
            onCompositionStart={() => {
              if (hint) dismissHint(replyId);
              setComposing(true);
            }}
            onCompositionEnd={()=>setComposing(false)}
            value={draft}
            disabled={navigationBusy}
            placeholder={
              hint ?? (quickPanel
                ? "Ask anything…"
                : compact
                  ? copy.focusComposerPlaceholder
                  : view.messages.length ? copy.followUpPlaceholder : copy.composerPlaceholder)
            }
            rows={compact ? 1 : undefined}
            aria-controls={mentionVisible ? composerId + "-apps" : undefined}
            onChange={(event) => {
              if (hint && event.target.value) dismissHint(replyId);
              onDraftChange(event.target.value);
              setCaret(event.target.selectionStart);
              setDismissedMention("");
            }}
            aria-keyshortcuts={quickPanel ? undefined : (hint ? "Tab Escape " : "") + "Control+/ Meta+/ Control+Shift+U Meta+Shift+U"}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
            onBlur={() => setCaret(-1)}
            ref={composerRef}
            onKeyDown={(event) => {
              if (mentionVisible && mentionKeyboard.current?.(event)) return;
              if (hint && !event.currentTarget.value && !event.nativeEvent.isComposing &&
                  event.nativeEvent.keyCode !== 229 && !event.shiftKey && !event.ctrlKey &&
                  !event.metaKey && !event.altKey && !event.repeat && (event.key === "Tab" || event.key === "Escape")) {
                event.preventDefault();
                event.stopPropagation();
                if (event.key === "Tab") acceptHint();
                else dismissHint(replyId);
                return;
              }
              if (!quickPanel && !event.nativeEvent.isComposing && !toolsDisabled) {
                if (event.key === "Escape" && !composing && dismissSuggestions.current) {
                  event.preventDefault();
                  event.stopPropagation();
                  dismissSuggestions.current();
                  return;
                }
                const shortcut = composerShortcut(event);
                if (shortcut === "models" && onChooseModel) {
                  event.preventDefault();
                  onChooseModel();
                  return;
                }
                if (shortcut === "files" && attach && !attach.disabled) {
                  event.preventDefault();
                  attach.open();
                  return;
                }
              }
              if (
                !isSending &&
                shouldSubmitComposerKey({
                  ...event,
                  isComposing: event.nativeEvent.isComposing,
                })
              ) {
                event.preventDefault();
                if (canSubmit) submit();
              }
            }}
          />
          {hint && (
            <Button type="button" variant="outline" size="xs" tabIndex={-1} aria-label="Insert suggested reply"
              title="Insert suggested reply" className="absolute right-1 top-0 inline-flex h-6 items-center rounded-md border bg-muted/40 px-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              onMouseDown={event => event.preventDefault()} onClick={acceptHint}>
              <kbd className="font-sans">Tab</kbd>
            </Button>
          )}
        </div>
        <div
          className={cn(
            chatStyles.generationComposer_bar,
            standardComposer
              ? chatStyles.composerToolbar
              : compact ? "mt-0 shrink-0 gap-1" : "@max-[422px]:flex-wrap @max-[422px]:gap-y-1",
          )}
        >
          <div className={cn("flex min-w-0 items-center gap-0.5", standardComposer && chatStyles.composerActions)}>
            {(!compact || quickPanel) && attach?.button}
            {contextAction}
            {!quickPanel && !groupTools && webpage?.button}
            {(quickPanel || composerId === "generation-input") && attachmentDraft && (
              <TaskEntry
                key={view.id + "/" + (view.project_id ?? "")}
                conversationId={view.id}
                projectId={view.project_id}
                draft={draft}
                quick={quickPanel}
                menuAction={tasksInTools ? focusTasks : undefined}
                inConversation={!!view.messages.length}
                host={suggestionHost}
                shortViewport={shortViewport && !quickPanel}
                dismissAction={dismissSuggestions}
                refocus={() => composerRef.current?.focus({ preventScroll: true })}
                attachments={attachmentDraft}
                disabled={toolsDisabled}
                destinations={targets.map(target => target.detail)}
                onApp={appWorkspace && !quickPanel ? id => appWorkspace.open(bindAppDraft(), id) : undefined}
                paused={Boolean(composing || selectedApp || mention || appsOpen || appWorkspace?.panel)}
                append={text => useText(draft.trim() ? draft + "\n\n" + text : text)}
              />
            )}
            {!compact && !groupTools && !quickPanel && draft.length > 36 && <DraftEstimate body={draft} />}
            {!quickPanel && webSearch && (
              <Tooltip
                content={
                  <>
                    <span className="block font-medium">
                      Web search {webSearch.enabled ? "on" : "off"}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {webSearch.enabled
                        ? (webSearch.budgetLabel ??
                          "Models can search when needed.")
                        : "Let models search for current information and sources."}
                    </span>
                  </>
                }
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Web search"
                  aria-pressed={webSearch.enabled}
                  aria-busy={webSearch.busy}
                  disabled={webSearchDisabled}
                  className={cn(
                    "rounded-lg",
                    webSearch.enabled
                      ? "bg-accent text-primary ring-1 ring-primary/15"
                      : "text-muted-foreground",
                  )}
                  onClick={webSearch.toggle}
                >
                  {webSearch.busy ? (
                    <LoaderCircle
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Globe className="size-4" aria-hidden="true" />
                  )}
                </Button>
              </Tooltip>
            )}
          </div>
          <div className={cn("flex min-w-0 items-center justify-end gap-1.5", !compact && "@max-[422px]:ml-auto")}>
            {modelPickerRef && !compact && (
              <div className="model-selector min-w-0" ref={modelPickerRef} />
            )}
            {privateMode && (
              <span
                className={cn(
                  chatStyles.generationComposer_mode,
                  compact ? "hidden" : "@max-[600px]:sr-only",
                )}
                hidden={compact}
              >
                <span />
                {copy.privateMode}
              </span>
            )}
            <Tooltip content={actionLabel}>
              <Button
                variant="default"
                aria-label={actionLabel}
                className={cn(
                  chatStyles.generationComposer_send,
                  standardComposer && "size-[34px]",
                  compact && "size-8 rounded-lg",
                )}
                type={isSending ? "button" : "submit"}
                onClick={isSending ? onCancel : undefined}
                disabled={
                  navigationBusy || (isSending ? !onCancel : !canSubmit)
                }
              >
                {isSending ? (
                  <Square
                    aria-hidden="true"
                    className="size-3"
                    fill="currentColor"
                    strokeWidth={0}
                  />
                ) : (
                  <ArrowUp aria-hidden="true" size={16} strokeWidth={2} />
                )}
              </Button>
            </Tooltip>
          </div>
        </div>
      </>
    );
  }
  return (
    <form
      onDragOver={(event) => {
        if (!quickPanel && event.dataTransfer.types.includes("Files"))
          event.preventDefault();
      }}
      onDrop={(event) => {
        if (quickPanel || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        if (!navigationBusy && !isSending && attachmentDraft)
          void attachmentDraft.addAttachments(
            Array.from(event.dataTransfer.files),
          );
      }}
      className={cn(
        chatStyles.generationComposer,
        standardComposer && "[&_textarea]:min-h-10 md:[&_textarea]:text-[15px]",
        compact && chatStyles.focusComposer,
        quickPanel && "[&_textarea]:max-h-[120px]",
      )}
      data-composer-style="nearai"
      data-compact={compact ? "true" : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (event.target === event.currentTarget && canSubmit) submit();
      }}
    >
      {/* Quick Panel assigns a conversation ID before the first send is accepted.
          Keep the shortcut with the pending draft so a rejection restores both. */}
      {((quickPanel && (isSending || draft.trim())) || Boolean(attachmentDraft?.attachments.length)) && (
        <DraftActions
          key={quickPanel && !view.messages.length ? "quick-draft" : view.id}
          draft={draft}
          attachments={attachmentDraft}
          change={useText}
          disabled={toolsDisabled || Boolean(selectedApp)}
        />
      )}
      <div
        className={cn(
          chatStyles.generationComposer_box,
          standardComposer && chatStyles.composerBox,
          compact && chatStyles.focusComposerBox,
        )}
      >
        {attachmentDraft ? (
          <AttachmentDraft
            fileInputRef={fileInputRef}
            localOnly={execution?.localOnly}
            state={attachmentDraft}
            disabled={isSending || navigationBusy || !connectionReady}
            compact={compact}
            quickPanel={quickPanel}
            draft={draft}
          >
            {renderInput}
          </AttachmentDraft>
        ) : (
          renderInput()
        )}
      </div>
      {quickPanel ? (
        <div
          className="mt-1 grid gap-1 text-[11px] leading-4 text-muted-foreground"
          aria-label="Execution locations"
        >
          <div className="flex min-w-0 items-center gap-2">
            {quickPanelModelControl}
            {webSearch?.busy ? (
              <span
                role="status"
                className="inline-flex items-center gap-1 whitespace-nowrap"
              >
                <LoaderCircle
                  className="size-3 animate-spin"
                  aria-hidden="true"
                />
                Checking search settings
              </span>
            ) : (
              webSearch?.enabled && (
                <span className="whitespace-nowrap">Web search on</span>
              )
            )}
            {(execution?.localOnly || destinations.length > 0) && (
              <Tooltip
                content={
                  <>
                    {retrieved && (
                      <span className="block">
                        Document search: On this Mac
                      </span>
                    )}
                    {destinations.length > 0 && (
                      <span className="block font-medium">
                        Answer: {destinations.join(" + ")}
                      </span>
                    )}
                    {executionNotice}
                  </>
                }
              >
                <span
                  tabIndex={0}
                  className="ml-auto flex min-w-0 items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {execution?.localOnly && (
                    <LockKeyhole
                      className="size-3 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate">
                    {execution?.localOnly
                      ? "Only on this Mac"
                      : allLocal
                        ? "On this Mac"
                        : mixed ?? `Send to ${destinations.join(" + ")}`}
                  </span>
                </span>
              </Tooltip>
            )}
          </div>
          {localWarning}
        </div>
      ) : (
        execution && (
          <div
            className={cn(
              "mt-2 grid gap-1.5 px-1 text-xs text-muted-foreground",
              standardComposer && "@container/delivery mt-1.5 text-[11px]",
              compact && "mt-1 gap-1 text-[10px] leading-4",
            )}
            aria-label="Execution locations"
          >
            <div className={cn(
              "flex min-w-0 items-center gap-y-1",
              standardComposer ? chatStyles.composerDelivery : "flex-wrap justify-between gap-x-3",
            )}>
              {standardComposer && (
                <span className="hidden shrink-0 items-center gap-1.5 @min-[560px]/delivery:inline-flex">
                  <HardDrive aria-hidden="true" className="size-3.5" />
                  {copy.localHistory}
                  <span aria-hidden="true">·</span>
                </span>
              )}
              <div className={cn("min-w-0", standardComposer ? "[&_button]:text-[11px]" : "flex-1")}>
                <DeliveryTarget
                  key={view.id}
                  delivery={delivery}
                  notice={executionNotice}
                  retrieved={!!retrieved}
                  compact={compact}
                  narrow={narrow}
                  disabled={toolsDisabled}
                  onChooseModel={onChooseModel}
                />
              </div>
              <label className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                <span className={standardComposer ? "@max-[480px]/delivery:sr-only" : "max-sm:sr-only"}>Only on this Mac</span>
                <span className={standardComposer ? "@min-[480px]/delivery:hidden" : "sm:hidden"} aria-hidden="true">Local only</span>
                <Checkbox
                  aria-label="Only on this Mac"
                  className={chatStyles.localOnly}
                  checked={execution.localOnly}
                  disabled={isSending || navigationBusy || webSearch?.busy}
                  onCheckedChange={(checked) => execution.setLocalOnly(checked === true)}
                />
              </label>
            </div>
            {localWarning}
            {allLocal && !compact && <p className="text-muted-foreground">{executionNotice}</p>}
          </div>
        )
      )}
      {imageTargetWarning && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {imageTargetWarning}{" "}
          {onChooseModel && <Button type="button" variant="link" size="xs" disabled={toolsDisabled} onClick={onChooseModel}>Change model</Button>}
        </p>
      )}
      {searchNotice && <p className="mt-1 text-xs text-muted-foreground" role="status">{searchNotice}</p>}
      {/* The welcome composer is vertically centered. Use the space below
          it so a delayed suggestion never moves the caret or Send. */}
      {belowComposer && (
        <div className="relative">
          <div ref={setSuggestionHost} className="absolute inset-x-0 top-2 min-w-0 pb-3 empty:hidden" />
        </div>
      )}
    </form>
  );
}
