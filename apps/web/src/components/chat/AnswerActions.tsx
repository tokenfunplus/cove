import { isReplyReference, replyFilename } from "@/hooks/chat/use-attachment-draft";
import { LoadingStatus } from "@/components/ui/loading-status";
import { useStudio } from "../studio/StudioContext";
import type { AppSuggestionInput } from "@/lib/chat/app-suggestions";
import { answerToolsCopy as toolCopy } from "@/messages/answer-tools";
import { englishConversationCopy as copy } from "@/messages";
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type UIEventHandler,
} from "react";
import type { ProviderSnapshot } from "@cove/api-contract";
import { SelectionTaskButton } from "@/components/tasks/TaskSelection";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { answerProse } from "@/lib/chat/reasoning";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { answerToolsStyles as styles } from "@/styles/answer-tools";
import { BookOpen, Check, Copy, Highlighter, MessageSquarePlus, SquarePen } from "lucide-react";
import { ChatHighlightsButton, SaveAnswerButton, useHighlightSource } from "./ChatHighlights";
import { highlightKey, quoteReference, type HighlightRef } from "@/lib/chat/answer-highlights";
import { ReadAloudButton, useLocalSpeech } from "./LocalSpeech";

import { useSourceNavigation } from "./SourceDocuments";
const SuggestedAppAction = lazy(async () => ({
  default: (await import("./SuggestedAppAction")).SuggestedAppAction,
}));
const Reader = lazy(() => import("../studio/Reader"));
const BrowserAppReplyViews=lazy(()=>import("@/components/browserapps/BrowserAppReplyViews").then(module=>({default:module.BrowserAppReplyViews})));

export interface AnswerSource {
  messageId: string;
  conversationId: string;
  body: string;
  snapshot?: ProviderSnapshot;
  canvas?: import("@cove/api-contract").LibraryItem;
  initialBody?: string;
  saveProjectId?: string;
}

export const AnswerToolsContext = createContext<
  | {
      busy: boolean;
      ask: (source: AnswerSource, quote: string, question?: string) => void;
      edit: (source: AnswerSource) => void;
      append?: (source: AnswerSource, text: string) => boolean;
    }
  | undefined
>(undefined);

export function AnswerActions({
  source,
  suggestion,
  onOpenLive,
  actions,
  syncScroll,
  copyMode = "text",
  children,
}: {
  source: AnswerSource;
  suggestion?: AppSuggestionInput;
  onOpenLive?: React.ComponentProps<typeof SuggestedAppAction>["onOpenLive"];
  actions?: ReactNode;
  syncScroll?: UIEventHandler<HTMLDivElement>;
  copyMode?: "text" | "interactive" | "app";
  children: ReactNode;
}) {
  const sources=useSourceNavigation();
  const appReferences = (sources.forMessage?.(source.messageId) ?? []).flatMap(({ document, batchId }) => {
    if (!document.app_context) return [];
    const selectionCandidate = document.name === replyFilename;
    if (selectionCandidate && isReplyReference(document.app_context)) return [];
    return document.deferred && batchId
      ? [{ ...document.app_context, savedSource: { batchId, documentId: document.id, selectionCandidate } }]
      : [document.app_context];
  });
  const tools = useContext(AnswerToolsContext);
  const speech = useLocalSpeech();
  const studio = useStudio();
  const askLabel = source.body.length > 8000 ? toolCopy.askExcerpt : toolCopy.askAnswer;
  const root = useRef<HTMLDivElement>(null);
  const prose = useMemo(() => {
    if (copyMode === "app") return "";
    return answerProse(source.body, copyMode === "interactive");
  }, [source.body, copyMode]);
  const [reading, read] = useState(false);
  const highlights = useHighlightSource(root, source, prose);
  const [selection, setSelection] = useState<{
    text: string;
    quote?: HighlightRef;
    x: number;
    y: number;
  }>();
  const quote = selection?.quote;
  const saved = quote && highlights?.entries.some(item => highlightKey(item) === highlightKey(quote));
  useEffect(() => {
    if (!tools) return;
    const clear = () => setSelection(undefined);
    document.addEventListener("scroll", clear, true);
    const onSelectionChange = () => {
      const current = window.getSelection();
      if (
        !current?.toString().trim() ||
        !root.current?.contains(current.anchorNode) ||
        !root.current.contains(current.focusNode)
      )
        clear();
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      document.removeEventListener("scroll", clear, true);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [Boolean(tools)]);
  function captureSelection() {
    const current = window.getSelection();
    if (
      !current ||
      current.isCollapsed ||
      !root.current?.contains(current.anchorNode) ||
      !root.current.contains(current.focusNode)
    ) {
      setSelection(undefined);
      return;
    }
    const text = current.toString().trim();
    if (!text || text.length > 8000) {
      setSelection(undefined);
      return;
    }
    const range = current.getRangeAt(0);
    const rectangle = range.getBoundingClientRect();
    setSelection({
      text,
      quote: highlights && prose && root.current ? quoteReference(root.current, source.messageId, range) : undefined,
      x: Math.max(12, Math.min(rectangle.left, window.innerWidth - 510)),
      y: Math.max(12, Math.min(rectangle.bottom + 6, window.innerHeight - 130)),
    });
  }
  return (
    <>
      <div
        ref={root}
        data-answer-source={source.messageId}
        data-comparison-scroll={syncScroll ? "" : undefined}
        className={syncScroll ? "relative @min-[620px]/comparison:max-h-[42dvh] @min-[620px]/comparison:overflow-y-auto @min-[620px]/comparison:pr-2" : undefined}
        onScroll={syncScroll}
        tabIndex={syncScroll ? 0 : undefined}
        aria-label={syncScroll ? "Synchronized reply · " + source.snapshot?.model_id : undefined}
        role={syncScroll ? "region" : undefined}
        onPointerUp={captureSelection}
        onKeyUp={captureSelection}
      >
        {children}
        {!!appReferences.length && <Suspense fallback={<LoadingStatus>Loading App references…</LoadingStatus>}><BrowserAppReplyViews references={appReferences}/></Suspense>}
      </div>
      {!actions && highlights && <ChatHighlightsButton answerId={source.messageId} />}
      {(tools || speech || suggestion || actions) && (
        <div className={cn(styles.actions, actions ? styles.comparisonActions : styles.inlineActions)}>
          {tools && prose.trim() && <CopyAnswerButton text={prose} />}
          {tools && studio && (prose.length >= 450 || /^#{1,3} /m.test(prose)) && (
            <Tooltip content="Reading room" suppressRestoredFocus>
              <Button size="icon-sm" variant="ghost" className={styles.action} aria-label="Reading room" onClick={() => read(true)}><BookOpen /></Button>
            </Tooltip>
          )}
          {reading && <Suspense fallback={null}><Reader source={source} prose={prose} close={() => read(false)} /></Suspense>}
          <ReadAloudButton source={source} />
          {tools && prose.trim() && <SaveAnswerButton id={source.messageId} />}
          {tools && (
            <>
              <Tooltip content={askLabel} suppressRestoredFocus>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className={styles.action}
                  disabled={tools.busy}
                  onClick={() => tools.ask(source, source.body.slice(0, 8000))}
                >
                  <MessageSquarePlus aria-hidden="true" />
                  <span className="sr-only">{askLabel}</span>
                </Button>
              </Tooltip>
              {!actions && <span className={styles.divider} aria-hidden="true" />}
              <Button
                size={actions ? "icon-sm" : "xs"}
                variant="ghost"
                className={actions ? styles.action : styles.edit}
                title={toolCopy.editAnswer}
                disabled={tools.busy || source.body.length > 120000}
                onClick={() => tools.edit(source)}
              >
                <SquarePen className="size-4" aria-hidden="true" />
                <span className={actions ? "sr-only" : styles.actionLabel}>{toolCopy.editAnswer}</span>
              </Button>
            </>
          )}
          {suggestion && !tools?.busy && (
            <Suspense fallback={null}>
              <SuggestedAppAction messageId={source.messageId} input={suggestion} onOpenLive={onOpenLive} />
            </Suspense>
          )}
          {actions}
        </div>
      )}
      {tools && selection && (
        <div
          role="toolbar"
          aria-label={toolCopy.selectedTextActions}
          className={styles.toolbar}
          style={{ left: selection.x, top: selection.y }}
          onPointerDown={(event) => event.preventDefault()}
        >
          {tools.append && (
            <Button
              size="sm"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => {
                tools.append?.(source, selection.text);
                setSelection(undefined);
              }}
            >
              Add to canvas
            </Button>
          )}
          {studio && tools.append && (
            <Button
              size="sm"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => {
                studio.open("memory", { selection: selection.text, origin: { conversationId: source.conversationId, messageId: source.messageId } });
                setSelection(undefined);
              }}
            >
              Remember
            </Button>
          )}
          {highlights && quote && (
            <Button type="button" size="sm" variant="ghost" className="text-highlight-quote-foreground"
              aria-pressed={!!saved}
              onClick={() => {
                highlights.toggleRef(quote);
                window.getSelection()?.removeAllRanges();
                setSelection(undefined);
              }}>
              <Highlighter aria-hidden="true" />
              {saved ? "Remove quote" : "Keep quote"}
            </Button>
          )}
          {[
            [toolCopy.explain, toolCopy.explainQuestion],
            [toolCopy.example, toolCopy.exampleQuestion],
            [toolCopy.askSelection, ""],
          ].map(([label, question]) => (
            <Button
              key={label}
              size="sm"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => {
                tools.ask(source, selection.text, question);
                setSelection(undefined);
              }}
            >
              {label}
            </Button>
          ))}
          <SelectionTaskButton text={selection.text} disabled={tools.busy}/>
          <ReadAloudButton source={source} selection={selection.text}/>
        </div>
      )}
    </>
  );
}

function CopyAnswerButton({ text }: { text: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (status === "idle") return;
    const timer = window.setTimeout(() => setStatus("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [status]);
  return (
    <>
      <Tooltip content={status === "copied" ? copy.copied : toolCopy.copyAnswer}>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={styles.action}
          aria-label={toolCopy.copyAnswer}
          onClick={async () => setStatus((await copyText(text)) ? "copied" : "failed")}
        >
          {status === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </Button>
      </Tooltip>
      {status === "failed" && <span role="alert" className="text-xs text-destructive">{copy.copyFailed}</span>}
      {status === "copied" && <span role="status" className="sr-only">{copy.copied}</span>}
    </>
  );
}
