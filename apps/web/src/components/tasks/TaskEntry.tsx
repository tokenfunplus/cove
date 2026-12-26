import type { ReceiptDraft } from "./ReceiptSuggestion";
import { InlineSuggestions, useInlineSuggestions } from "../chat/InlineSuggestions";
import { LocalDocumentsDialog, LocalFileToolsDialog } from "../settings/LocalTools";
import type { LocalFileTool } from "@/lib/local-file-tools";
import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  type Ref,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { PersonalSkill, TaskStep } from "@cove/api-contract";
import { Workflow, ArrowUpRight, X } from "lucide-react";
import { browserSessionHeaders } from "@/api/client";
import { localSuggestions } from "@/api/local-suggestions";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger, PopoverContent, PopoverAnchor } from "@/components/ui/popover";
import { SuggestionLight } from "../chat/SuggestionLight";
import { useAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import { copyLabel, useInstalled } from "./task-apps";
import { TaskSourceContext } from "./TaskSelection";
import { declaredAction, isDestination, readyCopies } from "./task-capabilities";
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

type Props = Scope & {
  destinations?: string[];
  onApp?: (id: string) => void;
  draft: string;
  disabled: boolean;
  paused: boolean;
  host: HTMLElement | null;
  quick: boolean;
  menuAction?: Ref<() => void>;
  compact?: boolean;
  dismissAction?: Ref<(() => void) | undefined>;
  refocus?: () => void;
  shortViewport?: boolean;
  inConversation?: boolean;
  attachments: AttachmentDraft;
  append: (text: string) => void;
};

export function TaskEntry(props: Props) {
  const { draft, conversationId, projectId, host, quick, disabled, paused, attachments } = props;
  const active = useWorkspaceActive();
  const selection = useContext(TaskSourceContext);
  const selected = selection?.source;
  const { automatic } = useSuggestionPreferences();
  const [skills, setSkills] = useState<PersonalSkill[]>([]);
  const history = useMemo(() => new Map<string, number>(), [conversationId, projectId]);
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
  const candidate = useMemo(() => {
    if (suppressTask || !available || hidden || ready?.draft !== draft || ready.image !== image) return;
    const matches = skills.filter((item) => matchesTrigger(draft, item));
    const teaching = !!proposedRecipe(draft);
    const skill = matches.length === 1 && !teaching ? matches[0] : undefined;
    const steps = skill?.steps ?? suggestPlan(draft, image, quick);
    if (steps.length) return { skill, steps, teaching };
  }, [suppressTask, ready, draft, image, available, hidden, skills, quick]);

  const appHints = useAppSuggestionsPreference();
  const [expanded, expand] = useState(false);
  const first = candidate?.steps[0];
  const destination =
    first && !candidate?.skill && !candidate?.teaching && isDestination(first) ? first : undefined;
  const matches = inline.data?.matches ?? [];
  const appMatch = matches.some((m) => m.kind === "app");
  const { apps } = useInstalled(!!(appHints && (destination || appMatch)));
  const copies = destination && apps ? readyCopies(apps, destination) : [];
  // The calendar can always produce an .ics file. Other app actions need
  // an enabled, compatible installation before Chat offers them.
  const current =
    destination && destination !== "calendar" && (!appHints || !copies.length) ? undefined : candidate;
  useEffect(() => expand(false), [draft, image, disabled, paused, conversationId, projectId]);
  const presentation =
    quick || current?.skill || current?.teaching || !(current || inline.data)
      ? "show"
      : inlineIntent(draft, image, first);
  const quietTask = presentation === "quiet" && current ? labels[current.steps[0]] : undefined;

  function close() {
    if (open && !quick && active && !disabled) props.refocus?.();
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
      onClick={() => {
        expand(false);
        setOpen({ skill: current.skill, steps: current.steps });
      }}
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
  // A declared task action belongs only in the review path. Incompatible
  // versions must not reappear as plain Open buttons for that same task.
  const panelIds = new Set(matches.filter((m) => m.kind === "app").map((m) => m.id));
  const panels =
    appHints && props.onApp && apps
      ? apps.filter(
          (app) => app.enabled && panelIds.has(app.id) && !(destination && declaredAction(app, destination)),
        )
      : [];
  const suggestions = {
    primary: presentation === "show" ? action : undefined,
    data: {
      ...inline.data,
      matches:
        presentation === "show"
          ? [
              ...matches.filter((m) => m.kind !== "app"),
              ...panels.map((app) => ({ kind: "app" as const, id: app.id, name: copyLabel(app, panels) })),
            ]
          : [],
      memory_count: presentation === "show" ? (inline.data?.memory_count ?? 0) : 0,
      proposals: inline.proposals,
    },
    proposals: inline.proposals,
    onOpen: (page: "matches" | "memories" | "settings") => {
      expand(false);
      showReview(page);
    },
    onSkill: (id: string) => {
      expand(false);
      setTool(id);
    },
    onApp:
      props.onApp &&
      ((id: string) => {
        expand(false);
        props.onApp?.(id);
      }),
    onDismiss() {
      if (destination) selection?.handled({ draft: draft.trim() });
      expand(false);
      hide(true);
      inline.dismiss();
      props.refocus?.();
    },
  };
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
  const visible = !!(
    suggestions.primary ||
    suggestions.data.matches.length ||
    suggestions.data.memory_count ||
    suggestions.proposals.length
  );
  const bulb =
    !quick &&
    !props.compact &&
    visible &&
    (props.inConversation || !!destination || suggestions.data.matches.some((m) => m.kind === "app"));
  useImperativeHandle(props.dismissAction, () => (visible ? suggestions.onDismiss : undefined), [
    visible,
    suggestions.onDismiss,
  ]);
  const content = expense ? (
    <Suspense fallback={<span className="text-xs">Checking expense…</span>}>
      <ReceiptSuggestion
        key={JSON.stringify([conversationId, projectId, draft])}
        shortViewport={!bulb && props.shortViewport}
        refocus={props.refocus}
        state={receipt}
        update={(value) => {
          if (value.outcome) selection?.handled({ draft: draft.trim() });
          setReceipt(value);
        }}
        source={draft}
        scope={{ conversationId, projectId }}
        suggestions={suggestions}
      />
    </Suspense>
  ) : (
    <InlineSuggestions {...suggestions} />
  );
  return (
    <>
      {bulb ? (
        <Popover open={expanded} onOpenChange={expand}>
          {host && (
            <PopoverAnchor
              virtualRef={{
                current:
                  host.closest("form")?.querySelector<HTMLElement>(".generation-composer__box") ?? host,
              }}
            />
          )}
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Task suggestions"
              title={current && first ? labels[first] : "Task suggestions"}
              className="bg-amber-400/10 hover:bg-amber-400/20"
            >
              <SuggestionLight active />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="start"
            aria-label="Task suggestions"
            className="z-70 max-h-[var(--radix-popover-content-available-height)] w-[min(400px,calc(100vw-28px))] overflow-y-auto rounded-2xl p-2"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
            }}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onEscapeKeyDown={() => props.refocus?.()}
            onFocusOutside={(event) => {
              // Saving lends focus to the composer before its confirmation dialog opens.
              if (event.target instanceof HTMLTextAreaElement && event.target.id === "generation-input")
                event.preventDefault();
            }}
            onInteractOutside={(event) => {
              if (event.target instanceof Element && event.target.closest("[data-slot=dialog-portal]"))
                event.preventDefault();
            }}
          >
            {content}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => {
                expand(false);
                setOpen({});
              }}
            >
              <Workflow aria-hidden />
              All tasks
            </Button>
          </PopoverContent>
        </Popover>
      ) : (
        (!props.menuAction || (!props.compact && quietTask)) && (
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
        )
      )}
      {host &&
        !bulb &&
        (quick || !props.compact) &&
        (current || inline.data) &&
        createPortal(
          quick
            ? current && (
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
            : content,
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
            source={selected?.text ?? draft}
            submittedAt={selected?.submittedAt}
            onReviewed={() => {
              selection?.handled(
                selected?.messageId ? { messageId: selected.messageId } : { draft: draft.trim() },
              );
            }}
            quick={quick}
            selected={!!selected}
            skill={open?.skill}
            initialSteps={selected?.step ? [selected.step] : open?.steps}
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
