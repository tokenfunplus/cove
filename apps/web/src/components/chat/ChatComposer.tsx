import {
  AppStarters,
  appDiscoveryIntent,
  ChatDiscoveryBridge,
  type chatApps,
} from "./AppDiscovery";
import { useNarrowLayout } from "@/hooks/use-media-query";
import { DraftActions } from "./DraftActions";
import { DraftEstimate } from "../studio/SmartContext";
import { NextContext } from "./NextContext";
import { deliverySummary } from "@/lib/chat/delivery";
import { ComposerCardReference } from "@/components/interactive/ComposerCardReference";
import { Checkbox } from "@/components/ui/checkbox";
import { ComposerLocalTools } from "./ComposerLocalTools";
import { ProjectInputSummary } from "@/components/projects/ProjectInputSummary";
import {
  ArrowUp,
  Cloud,
  Laptop,
  Server,
  ChevronDown,
  Globe,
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
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useAppWorkspace, useAppDraftScope } from "@/components/browserapps/AppWorkspaceContext";
import { AppMentionMenu } from "@/components/browserapps/AppMentionMenu";
import { useAppDraftTarget } from "@/components/browserapps/use-app-draft-target";
import { mentionAt } from "@/lib/browser-app-workspace";
import {
  type ConversationView,
  type GenerationBatch,
  type MiniAppTurnScope,
  type ProviderProfile,
} from "@cove/api-contract";
import { type ActiveModelSet } from "@/components/providers/model-selection";
import { shouldSubmitComposerKey } from "@/components/chat/composer-keyboard";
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
import { QuickPanelTools } from "@/components/chat/QuickPanelTools";
import { type AttachmentDraft as AttachmentDraftState } from "@/hooks/chat/use-attachment-draft";

const ComposerAppPicker = lazy(() => import("./ComposerAppPicker"));

type Props = {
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
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (scope?: MiniAppTurnScope, accepted?: () => void) => void;
  onCancel?: () => void;
  isSending: boolean;
  navigationBusy?: boolean;
  catalogLoading: boolean;
  privateMode: boolean;
  onChooseModel?: () => void;
  latestComparison?: GenerationBatch;
  onSkipComparison?: () => void;
  requiresContextChoice: boolean;
  composerRef: RefObject<HTMLTextAreaElement | null>;
};
export function ChatComposer({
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
  draft,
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
  latestComparison,
  onSkipComparison,
}: Props) {
  const appWorkspace = useAppWorkspace();
  const narrow = useNarrowLayout("(width < 490px)");
  const scope = useAppDraftScope();
  const bindLocalAppDraft = useAppDraftTarget({
    id: view.id,
    draft,
    busy: isSending || navigationBusy,
    change: onDraftChange,
    addContext: attachmentDraft?.addAppContext,
  });
  const bindAppDraft=scope??bindLocalAppDraft;
  const [caret, setCaret] = useState(-1);
  const [dismissedMention, setDismissedMention] = useState("");
  const mentionKeyboard = useRef<
    ((event: KeyboardEvent<HTMLTextAreaElement>) => boolean) | null
  >(null);
  const mention =
    !quickPanel && appWorkspace && !isSending && !navigationBusy && caret >= 0
      ? mentionAt(draft, caret)
      : undefined;
  const mentionVisible =
    mention && dismissedMention !== `${mention.start}:${mention.query}`;
  const [appsOpen, setAppsOpen] = useState(false);
  const [discoveryPrompt, setDiscoveryPrompt] = useState(false);
  const [initialApp, setInitialApp] = useState<string>();
  const [availableApps, setAvailableApps] = useState<
    ReturnType<typeof chatApps>
  >([]);
  function openApps(instance?: string) {
    if (!quickPanel && appWorkspace) {
      appWorkspace.open(bindAppDraft(), instance);
      return;
    }
    setInitialApp(instance);
    setAppsOpen(true);
  }
  function closeApps() {
    setAppsOpen(false);
    setInitialApp(undefined);
    setDiscoveryPrompt(false);
  }

  const [appTurn, setAppTurn] = useState<{
    conversation: string;
    name: string;
    scope: MiniAppTurnScope;
  }>();
  const selectedApp = appTurn?.conversation === view.id ? appTurn : undefined;
  const appTargetAllowed =
    activeModelSet.length === 1 &&
    !webSearch?.enabled &&
    profiles.some((profile) => profile.id === activeModelSet[0].providerId);
  function submit() {
    if (selectedApp) {
      onSend(selectedApp.scope, () =>
        setAppTurn((current) =>
          current === selectedApp ? undefined : current,
        ),
      );
    } else {
      const { matches, discover } = appDiscoveryIntent(draft, availableApps);
      if (!quickPanel && discover) {
        setDiscoveryPrompt(true);
        openApps(matches.length === 1 ? matches[0].instance.id : undefined);
        return;
      }
      onSend();
    }
  }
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
  const { recipients: targets, destinations, summary: modelSummary, mixed, allLocal } =
    deliverySummary(activeModelSet, profiles);
  const DestinationIcon = allLocal ? Laptop : targets.length && targets.every(target => target.server) ? Server : Cloud;
  const destinationLabel = mixed
    ? mixed + " · " + modelSummary
    : compact ? modelSummary
    : allLocal ? "Runs on this Mac" : "Send to " + (targets.length > 1 ? modelSummary : destinations.join(" + "));
  const searchNotice = webSearch?.enabled
    ? "Search queries may go to " + (webSearch.searchProvider ?? "your search provider") + ". Opening pages contacts their websites."
    : undefined;
  const executionNotice = allLocal
    ? "Experimental local model. Check facts, code and citations."
    : "Your question, selected history, project context and attachments go to the selected models.";
  const toolsDisabled = isSending || navigationBusy || !connectionReady;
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
  const canSubmit = canSend || canDiscover;
  const actionLabel = isSending ? copy.stopGeneration : copy.sendMessage;
  function renderInput(attach?: AttachmentAction, webpage?: AttachmentAction) {
    const groupTools = !quickPanel && (compact || narrow);
    const localTools = (context?: { open: () => void; disabled: boolean }) => attachmentDraft && (
      <ComposerLocalTools
        key={view.id}
        attachments={attachmentDraft}
        projectId={view.project_id}
        disabled={toolsDisabled}
        onApps={() => openApps()}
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
        <label htmlFor={composerId}>{copy.sendMessage}</label>
        {mentionVisible && (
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
        <Textarea
          className="focus-visible:ring-0 focus-visible:outline-none focus-visible:bg-transparent"
          id={composerId}
          value={draft}
          disabled={navigationBusy}
          placeholder={
            quickPanel
              ? "Ask anything…"
              : compact
                ? copy.focusComposerPlaceholder
                : view.messages.length ? copy.followUpPlaceholder : copy.composerPlaceholder
          }
          rows={compact ? 1 : undefined}
          aria-controls={mentionVisible ? composerId + "-apps" : undefined}
          onChange={(event) => {
            onDraftChange(event.target.value);
            setCaret(event.target.selectionStart);
            setDismissedMention("");
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onBlur={() => setCaret(-1)}
          ref={composerRef}
          onKeyDown={(event) => {
            if (mentionVisible && mentionKeyboard.current?.(event)) return;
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
        <div
          className={cn(
            chatStyles.generationComposer_bar,
            compact ? "mt-0 shrink-0 gap-1" : "@max-[422px]:flex-wrap @max-[422px]:gap-y-1",
          )}
        >
          <div className="flex min-w-0 items-center gap-0.5">
            {(!compact || quickPanel) && attach?.button}
            {!quickPanel && !groupTools && webpage?.button}
            {contextAction}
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
      {latestComparison && !isSending && <NextContext batch={latestComparison} skip={onSkipComparison} />}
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
              compact && "mt-1 gap-1 text-[10px] leading-4",
            )}
            aria-label="Execution locations"
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1">
                {onChooseModel ? (
                  <Tooltip content={modelSummary ? <><span className="block font-medium">{modelSummary}</span>{executionNotice}</> : "Choose a model"}>
                    <Button type="button" variant="ghost" size="xs"
                      className={cn("max-w-full justify-start gap-1.5 px-1 text-left text-xs font-normal", compact ? "h-4 text-[11px]" : "h-auto py-1")}
                      onClick={onChooseModel} disabled={toolsDisabled} aria-label={"Change answer models · " + (mixed ? destinationLabel : modelSummary)}>
                      {targets.length > 0 && !compact && <DestinationIcon className="size-3.5 shrink-0" aria-hidden="true" />}
                      <span className={compact ? "truncate" : "min-w-0 whitespace-normal [overflow-wrap:anywhere]"}>
                        {retrieved && !mixed && "Local search → "}{targets.length ? destinationLabel : "Choose a model"}
                      </span>
                      <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
                    </Button>
                  </Tooltip>
                ) : <span className="block truncate">{modelSummary || "Choose a model"}</span>}
              </div>
              <label className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                <span className="max-sm:sr-only">Only on this Mac</span>
                <span className="sm:hidden" aria-hidden="true">Local only</span>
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
    </form>
  );
}
