import type { ReceiptDraft } from "./ReceiptSuggestion";
import { InlineSuggestions, useInlineSuggestions } from "../chat/InlineSuggestions";
import { LocalDocumentsDialog, LocalFileToolsDialog } from "../settings/LocalTools";
import type { LocalFileTool } from "@/lib/local-file-tools";
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  type Ref,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { PersonalSkill, TaskStep } from "@cove/api-contract";
import { Workflow, ArrowUpRight, X } from "lucide-react";
import { browserSessionHeaders } from "@/api/client";
import { localSuggestions } from "@/api/local-suggestions";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { Button } from "@/components/ui/button";
import { useSuggestionPreferences } from "@/lib/suggestion-preferences";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { inlineIntent, matchesTrigger, suggestPlan, proposedRecipe, labels, type Scope } from "./plan";

const Suggestions = lazy(() =>
  import("../chat/LocalSuggestionsDialog").then((m) => ({ default: m.LocalSuggestionsDialog })),
);
const ImageSkill = lazy(() => import("../chat/LocalImageSkill"));
const fileSkills: Record<string, LocalFileTool> = {
  ocr: "ocr",
  transcribe: "transcription",
  "remove-background": "background_removal",
};
const ReceiptSuggestion = lazy(() => import("./ReceiptSuggestion"));
const TaskDialog = lazy(() => import("./TaskDialog"));
const Selection = createContext<{ text?: string; set: (text?: string) => void } | undefined>(undefined);
export function TaskSelection({ children, scope }: { children: ReactNode; scope: string }) {
  const [choice, select] = useState<{ scope: string; text: string }>();
  useEffect(() => select(undefined), [scope]);
  return (
    <Selection
      value={{
        text: choice?.scope === scope ? choice.text : undefined,
        set: (text) => select(text ? { scope, text } : undefined),
      }}
    >
      {children}
    </Selection>
  );
}

export function SelectionTaskButton({ text, disabled }: { text: string; disabled: boolean }) {
  const selection = useContext(Selection);
  return (
    selection && (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => selection.set(text)}
      >
        <Workflow aria-hidden="true" />
        Tasks
      </Button>
    )
  );
}

type Props = Scope & {
  destinations?: string[];
  onApp?: (id: string) => void;
  draft: string;
  disabled: boolean;
  paused: boolean;
  host: HTMLElement | null;
  quick: boolean;
  menuAction?: Ref<() => void>;
  dismissAction?: Ref<() => void>;
  refocus?: () => void;
  shortViewport?: boolean;
  attachments: AttachmentDraft;
  append: (text: string) => void;
};

export function TaskEntry(props: Props) {
  const { draft, conversationId, projectId, host, quick, disabled, paused, attachments } = props;
  const active = useWorkspaceActive();
  const selection = useContext(Selection);
  const selected = selection?.text;
  const { automatic } = useSuggestionPreferences();
  const [skills, setSkills] = useState<PersonalSkill[]>([]);
  const [history] = useState(() => new Map<string, number>());
  const [open, setOpen] = useState<{ skill?: PersonalSkill; steps?: TaskStep[] }>();
  useImperativeHandle(
    props.menuAction,
    () => () => {
      if (!disabled) setOpen({});
    },
    [disabled],
  );
  const [ready, setReady] = useState<{ draft: string; image: boolean }>();
  const [receipt, setReceipt] = useState<ReceiptDraft>();
  const [hidden, hide] = useState(false);
  const image = !!attachments.hasImage;
  const [review, setReview] = useState<{
    page?: "matches" | "memories" | "settings";
    draft: string;
    proposals: string[];
  }>();
  const [tool, setTool] = useState<string>();
  const checkSession = !!browserSessionHeaders()["X-Cove-Session-Token"];
  const inline = useInlineSuggestions(
    { draft, conversationId, projectId },
    !!(quick || disabled || paused || !host || !checkSession || open || selected || review || tool),
  );
  function showReview(page?: "matches" | "memories" | "settings") {
    setOpen(undefined);
    setReview({ page, draft, proposals: inline.proposals });
  }
  const available = !review && !tool && active && !disabled && !paused && !open && !selected && automatic;
  const checkSkills = active && !disabled && !paused && automatic && !!draft.trim() && checkSession;

  useEffect(() => {
    if (!checkSkills) {
      setSkills((previous) => (previous.length ? [] : previous));
      return;
    }
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const values = await localSuggestions.skills(conversationId, projectId, controller.signal);
        if (!controller.signal.aborted && Array.isArray(values)) setSkills(values);
      } catch {
        /* Manual Tasks can retry a failed lookup. */
      }
    };
    const timer = window.setTimeout(refresh, 400);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [checkSkills, conversationId, projectId]);

  useEffect(() => {
    hide(false);
    setReceipt(undefined);
  }, [draft, image]);
  useEffect(() => {
    setReady(undefined);
    if (
      !available ||
      hidden ||
      !host ||
      (!draft && !image) ||
      draft.length > 60000 ||
      /(?:^|\s)@|^\//.test(draft)
    )
      return;
    const timer = window.setTimeout(() => {
      if (!document.hidden) setReady({ draft, image });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [draft, host, available, hidden, image]);

  // A late skill lookup must not remove the button during a click.
  const suppressTask = inline.dismissed || inline.pending || inline.data?.suppressed;
  const current = useMemo(() => {
    if (suppressTask || !available || hidden || ready?.draft !== draft || ready.image !== image) return;
    const matches = skills.filter((item) => matchesTrigger(draft, item));
    const teaching = !!proposedRecipe(draft);
    const skill = matches.length === 1 && !teaching ? matches[0] : undefined;
    const steps = skill?.steps ?? suggestPlan(draft, image, quick);
    if (steps.length) return { skill, steps, teaching };
  }, [suppressTask, ready, draft, image, available, hidden, skills, quick]);

  const presentation =
    quick || current?.skill || current?.teaching || !(current || inline.data)
      ? "show"
      : inlineIntent(draft, image, current?.steps[0]);
  const quietTask = presentation === "quiet" && current ? labels[current.steps[0]] : undefined;

  function close() {
    setOpen(undefined);
    selection?.set();
    setReview(undefined);
    setTool(undefined);
  }
  useEffect(() => {
    if (disabled || !active) close();
  }, [disabled, active]);
  const action = current && (
    <Button
      type="button"
      size="xs"
      variant="secondary"
      className="min-w-0 shrink"
      onClick={() => setOpen({ skill: current.skill, steps: current.steps })}
    >
      <Workflow aria-hidden="true" />
      <span className="truncate">
        {current.teaching ? "Create skill" : (current.skill?.name ?? labels[current.steps[0]])}
      </span>
      {current.steps.length > 1 && (
        <span className="text-muted-foreground">· {current.steps.length} steps</span>
      )}
      <ArrowUpRight />
    </Button>
  );
  const suggestions = {
    primary: presentation === "show" ? action : undefined,
    data: (presentation === "show" ? inline.data : undefined) ?? {
      matches: [],
      memory_count: 0,
      proposals: [],
    },
    proposals: inline.proposals,
    onOpen: showReview,
    onSkill: setTool,
    onApp: props.onApp,
    onDismiss() {
      hide(true);
      inline.dismiss();
      props.refocus?.();
    },
  };
  useImperativeHandle(props.dismissAction, () => suggestions.onDismiss);
  const expense =
    presentation === "show" &&
    current &&
    !current.skill &&
    !current.teaching &&
    current.steps.length === 1 &&
    current.steps[0] === "receipt" &&
    !attachments.attachments?.length &&
    !image &&
    inline.data &&
    /[\d¥\uffe5$€£]/.test(draft);
  return (
    <>
      {!props.menuAction && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Tasks"
          aria-description={quietTask}
          title={quietTask ? "Tasks · " + quietTask : "Tasks"}
          className={quietTask ? "relative text-primary" : undefined}
          disabled={disabled}
          onClick={() => setOpen({})}
        >
          <Workflow aria-hidden="true" />
          {quietTask && (
            <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
          )}
        </Button>
      )}
      {host &&
        (current || inline.data) &&
        createPortal(
          quick ? (
            current && (
              <div className="mb-1 flex min-w-0 items-center gap-1">
                {action}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Dismiss task"
                  onClick={() => hide(true)}
                >
                  <X />
                </Button>
              </div>
            )
          ) : expense ? (
            <Suspense fallback={null}>
              <ReceiptSuggestion
                key={JSON.stringify([conversationId, projectId, draft])}
                shortViewport={props.shortViewport}
                refocus={props.refocus}
                state={receipt}
                update={setReceipt}
                source={draft}
                scope={{ conversationId, projectId }}
                suggestions={suggestions}
              />
            </Suspense>
          ) : (
            <InlineSuggestions {...suggestions} />
          ),
          host,
        )}
      {active && !disabled && review && (
        <Suspense fallback={null}>
          <Suggestions
            conversationId={conversationId}
            projectId={projectId}
            draft={draft}
            destinations={props.destinations ?? []}
            disabled={disabled}
            onClose={close}
            initialPage={review.page}
            onDismissProposal={inline.ignore}
            proposedMemories={inline.extraction && draft === review.draft ? review.proposals : undefined}
            onSkill={setTool}
            onApp={props.onApp}
            onAttach={(item) => attachments.addRetrievedSources([item])}
          />
        </Suspense>
      )}
      {tool === "search-documents" && (
        <LocalDocumentsDialog
          initialQuery={Array.from(draft).slice(0, 320).join("")}
          onClose={close}
          onUseSources={(sources) => attachments.addRetrievedSources(sources)}
        />
      )}
      {tool === "generate-image" && (
        <Suspense fallback={null}>
          <ImageSkill draft={draft} onClose={close} />
        </Suspense>
      )}
      {tool && Object.hasOwn(fileSkills, tool) && (
        <LocalFileToolsDialog
          tool={fileSkills[tool]}
          onClose={close}
          onUseText={(value) => {
            props.append(value);
            return true;
          }}
        />
      )}
      {active && !disabled && (open || selected) && (
        <Suspense fallback={null}>
          <TaskDialog
            scope={{ conversationId, projectId }}
            suggestions={!selected && !quick ? () => showReview() : undefined}
            source={selected ?? draft}
            quick={quick}
            selected={!!selected}
            skill={open?.skill}
            initialSteps={open?.steps}
            attachments={attachments}
            append={props.append}
            close={close}
            refresh={setSkills}
            history={history}
          />
        </Suspense>
      )}
    </>
  );
}
