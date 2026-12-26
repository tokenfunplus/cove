import { useEffect, useRef, useState } from "react";
import type { PersonalSkill, TaskStep } from "@cove/api-contract";
import { ArrowLeft, ArrowRight, Check, ChevronRight, ListPlus, Workflow, X } from "lucide-react";
import { localSuggestions } from "@/api/local-suggestions";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FrontSelect } from "@/components/ui/front-select";
import {
  compile,
  proposedRecipe,
  destinations,
  labels,
  matchesTrigger,
  suggestPlan,
  type Scope,
} from "./plan";
import { isDestination, targets } from "./task-capabilities";
import { AppTask, AppDirectory } from "./AppTask";
import { SkillEditor, newSkill } from "./SkillEditor";
import { FileStep, MemoryStep, TextStep } from "./LocalSteps";
import { Recall } from "./Recall";

type Props = {
  scope: Scope;
  source: string;
  initialSteps?: TaskStep[];
  submittedAt?: string;
  onReviewed?: () => void;
  skill?: PersonalSkill;
  quick: boolean;
  suggestions?: () => void;
  selected: boolean;
  append?: (value: string) => void;
  close: () => void;
  refresh?: (skills: PersonalSkill[]) => void;
  attachments: AttachmentDraft;
  history: Map<string, number>;
};
const pages = { task: "Task", skills: "My skills", recall: "Recall", apps: "Apps" };
type Page = keyof typeof pages;

export default function TaskDialog(props: Props) {
  const { scope, quick, attachments, selected, history } = props;
  const [source] = useState(props.source);
  const [teaching] = useState(() =>
    props.skill || props.initialSteps?.[0] === "draft" ? undefined : proposedRecipe(source),
  );
  const capture = selected
    ? undefined
    : attachments.attachments.find((a) => a.input && a.snapshot?.media_type === "image/png")?.input;
  const [page, setPage] = useState<Page>(teaching ? "skills" : "task");
  const [plan, setPlan] = useState<PersonalSkill>(() => {
    const suggested = props.initialSteps ?? suggestPlan(source, !!capture, selected || quick);
    const steps = suggested.length ? suggested : compile(source, !!capture);
    return props.skill ?? newSkill({ name: "", trigger: "", instruction: "", steps });
  });
  const [skills, setSkills] = useState<PersonalSkill[]>([]);
  const [text, setText] = useState(source);
  const [revision, revise] = useState(0);
  const [before, setBefore] = useState<string[]>([]);
  const [editor, edit] = useState(() => newSkill(teaching));
  const [message, notify] = useState("");
  const [locked, lock] = useState(false);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const [done, finish] = useState(false);
  const [loadError, showError] = useState(false);
  const request = useRef<AbortController | null>(null);
  async function refresh() {
    request.current?.abort();
    const op = new AbortController();
    request.current = op;
    try {
      const rows = await localSuggestions.skills(scope.conversationId, scope.projectId, op.signal);
      if (!op.signal.aborted) {
        setSkills(rows);
        props.refresh?.(rows);
        showError(false);
      }
    } catch {
      if (!op.signal.aborted) showError(true);
    }
  }
  const { steps } = plan;
  const index = before.length;
  const step = steps[index] ?? "draft";
  // The lightbulb already identifies a single action. Show the editable
  // details immediately and leave the full planner in All tasks.
  const direct =
    props.initialSteps?.length === 1 &&
    props.initialSteps[0] === step &&
    isDestination(step) &&
    !quick &&
    !teaching &&
    !props.skill;
  useEffect(() => {
    if (!direct) void refresh();
    return () => request.current?.abort();
  }, [direct]);
  const visibleSteps: TaskStep[] = destinations.includes(steps[steps.length - 1])
    ? steps
    : [...steps, "draft"];
  const followUp =
    step === "draft" &&
    index > 0 &&
    index < 8 &&
    (steps[index - 1] === "ocr" || steps[index - 1] === "transcribe")
      ? suggestPlan(text, steps[index - 1] === "ocr", true).find(isDestination)
      : undefined;
  const repeated = (history.get(steps.join("/")) ?? 0) >= 2;
  const matched = skills.filter((s) => matchesTrigger(source, s));
  function reset(next: PersonalSkill, value = text) {
    setPlan(next);
    setBefore([]);
    setText(value);
    revise((n) => n + 1);
    notify("");
    finish(false);
    setPage("task");
  }
  function complete() {
    if (!done) {
      const key = steps.join("/");
      history.set(key, (history.get(key) ?? 0) + 1);
      finish(true);
    }
  }
  function advance(value: string) {
    setBefore((current) => [...current, text]);
    setText(value);
    revise((n) => n + 1);
    notify(index + 1 < steps.length ? "Review the next step." : "Ready to add to your draft.");
  }
  function back() {
    if (index === 0 || done) return;
    setText(before[index - 1]);
    setBefore(before.slice(0, -1));
    revise((n) => n + 1);
    notify("");
  }
  function customize() {
    edit({ ...plan, name: plan.name || labels[steps[steps.length - 1]] });
    setPage("skills");
  }
  function go(next: Page) {
    if (next === "skills" && page !== "skills") edit(newSkill(teaching));
    setPage(next);
  }
  const output =
    !selected &&
    (text === source || text.startsWith(source + "\n\nReference excerpts (review before sharing):"))
      ? text.slice(source.length).trim()
      : text.trim();
  function append() {
    if (output && props.append) {
      props.append(output);
      complete();
      props.close();
    }
  }
  function addExcerpt(value: string) {
    setPage("task");
    const combined = [text, "Reference excerpts (review before sharing):", value]
      .filter(Boolean)
      .join("\n\n");
    if (step === "recall") advance(combined);
    else {
      setText(combined);
      revise((n) => n + 1);
    }
  }
  const recall = (
    <Recall
      scope={scope}
      quick={quick}
      initial={text}
      close={props.close}
      attachments={attachments}
      use={addExcerpt}
    />
  );
  const title = direct ? labels[step] : "Local tasks";
  const appReview = isDestination(step) && (
    <AppTask
      actions={actions}
      submittedAt={text === source ? props.submittedAt : undefined}
      step={step}
      source={text}
      scope={scope}
      onBusy={lock}
      onDone={() => {
        complete();
        if (direct) props.onReviewed?.();
      }}
    />
  );
  return (
    <Dialog
      open
      label={title}
      onClose={() => {
        if (!locked) props.close();
      }}
      className="fixed inset-0 z-80 flex items-center justify-center p-2 sm:p-4"
    >
      <DialogOverlay />
      <DialogContent className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl text-sm [@media(max-height:300px)]:overflow-y-auto">
        <header className="shrink-0 space-y-2 border-b px-3 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <Workflow className="size-4 text-primary" />
            <h2 className="mr-auto text-base font-semibold">{title}</h2>
            <span className="text-xs text-muted-foreground">
              {scope.projectId ? "This project" : "Outside projects"}
            </span>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Close tasks"
              disabled={locked}
              onClick={props.close}
            >
              <X />
            </Button>
          </div>
          {!direct && (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Task views">
              {props.suggestions && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={locked || done}
                  onClick={props.suggestions}
                >
                  Local suggestions
                </Button>
              )}
              {(Object.keys(pages) as Page[]).map((p) => (
                <Button
                  key={p}
                  type="button"
                  size="sm"
                  disabled={locked || done}
                  variant={page === p ? "secondary" : "ghost"}
                  aria-pressed={page === p}
                  onClick={() => go(p)}
                >
                  {pages[p]}
                </Button>
              ))}
            </div>
          )}
        </header>
        <div
          key={page + index}
          className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-3 py-4 [overflow-wrap:anywhere] sm:px-5"
        >
          {loadError && (
            <p role="alert">
              Could not load skills.{" "}
              <Button type="button" variant="link" size="xs" onClick={() => void refresh()}>
                Retry
              </Button>
            </p>
          )}
          {page === "skills" && (
            <SkillEditor
              scope={scope}
              skills={skills}
              initial={editor}
              changed={refresh}
              run={(item) => reset(item, index ? source : text)}
              cancel={() => (done ? props.close() : setPage("task"))}
            />
          )}
          {page === "apps" && (
            <AppDirectory
              choose={(dest) => reset(newSkill({ name: "", trigger: "", instruction: "", steps: [dest] }))}
            />
          )}
          {page === "recall" && recall}
          {direct && appReview}
          {!direct && page === "task" && (
            <>
              <div className="flex flex-wrap items-center gap-1 text-xs">
                <span className="mr-auto font-semibold">{plan.name || "Review your plan"}</span>
                <Button type="button" size="xs" variant="outline" disabled={locked} onClick={customize}>
                  <ListPlus />
                  {plan.id ? "Edit skill" : repeated ? "Save this routine" : "Save as skill"}
                </Button>
              </div>
              {repeated && !plan.id && (
                <p className="text-xs text-primary">
                  You repeated these steps in this chat. Save a skill to reuse them.
                </p>
              )}
              {visibleSteps.length > 1 && (
                <ol className="flex flex-wrap items-center gap-1 rounded-xl bg-muted/70 p-2 text-xs">
                  {visibleSteps.map((s, i) => (
                    <li
                      key={i}
                      aria-current={i === index ? "step" : undefined}
                      className={
                        "flex items-center gap-1 rounded-lg px-1.5 py-1 " +
                        (i === index ? "bg-background font-medium text-primary" : "text-muted-foreground")
                      }
                    >
                      {i > 0 && <ChevronRight className="size-3" />}
                      {i < index || done ? <Check className="size-3" /> : i + 1 + "."} {labels[s]}
                    </li>
                  ))}
                </ol>
              )}
              {index > 0 && before[0] && (
                <Disclosure>
                  <DisclosureTrigger className="text-xs">View original input</DisclosureTrigger>
                  <DisclosureContent className="whitespace-pre-wrap text-xs">{before[0]}</DisclosureContent>
                </Disclosure>
              )}
              {capture && index === 0 && (
                <img
                  alt="Selected screen capture"
                  src={"data:image/png;base64," + capture.data}
                  className="max-h-32 w-full rounded-lg border object-contain"
                />
              )}
              <label className="grid gap-1 text-xs font-medium">
                {index ? "Working text" : selected ? "Selected text" : "Task input"}
                <Textarea
                  rows={3}
                  disabled={locked || done}
                  value={text}
                  placeholder="Paste text or describe a task…"
                  onChange={(e) => {
                    setText(e.target.value);
                    revise((n) => n + 1);
                    notify("");
                  }}
                />
              </label>
              {!index && !done && (
                <>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-36 flex-1">
                      <FrontSelect
                        label="Choose a task"
                        value={steps.length === 1 && steps[0] !== "custom" ? steps[0] : "plan"}
                        disabled={locked}
                        onValueChange={(id) => {
                          if (id !== "plan")
                            reset(
                              newSkill({
                                name: "",
                                trigger: "",
                                instruction: "",
                                steps: [id as TaskStep],
                              }),
                            );
                        }}
                        options={[
                          ...(steps.length > 1 || steps[0] === "custom"
                            ? [{ value: "plan", label: "Current plan" }]
                            : []),
                          ...(
                            [
                              ...destinations,
                              "ocr",
                              "transcribe",
                              "summarize",
                              "translate",
                              "todos",
                              "flashcard",
                              "recall",
                            ] as TaskStep[]
                          ).map((id) => ({ value: id, label: labels[id] })),
                        ]}
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!text.trim() || locked}
                      onClick={() =>
                        reset(
                          newSkill({
                            name: "",
                            trigger: "",
                            instruction: "",
                            steps: compile(text, !!capture),
                          }),
                        )
                      }
                    >
                      Plan from text
                    </Button>
                  </div>
                  {matched.map(
                    (item) =>
                      item.id !== plan.id && (
                        <Button
                          type="button"
                          size="xs"
                          key={item.id}
                          variant="secondary"
                          disabled={locked}
                          onClick={() => reset(item)}
                        >
                          Use {item.name}
                        </Button>
                      ),
                  )}
                </>
              )}
              {message && (
                <p role="status" className="text-xs text-muted-foreground">
                  {message}
                </p>
              )}
              <div key={revision} className="space-y-3 border-t pt-3">
                <h3 className="font-semibold">{labels[step]}</h3>
                {isDestination(step) ? (
                  appReview
                ) : step === "memory" ? (
                  <MemoryStep scope={scope} source={text} close={props.close} done={complete} />
                ) : step === "recall" ? (
                  recall
                ) : step === "draft" ? (
                  <div className="space-y-3">
                    <p className="text-xs text-muted-foreground">
                      Only editable text will be added. Review the draft before sending it to any model.
                    </p>
                    {followUp && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setPlan(
                            newSkill({
                              name: "",
                              trigger: "",
                              instruction: "",
                              steps: [...steps.slice(0, index), followUp],
                            }),
                          );
                          revise((n) => n + 1);
                          notify("Review the next step.");
                        }}
                      >
                        Continue · {labels[followUp]}
                      </Button>
                    )}
                    {!props.append && (
                      <p role="status" className="text-xs text-muted-foreground">
                        Chat is busy. You can edit the text now and add it when Chat is ready.
                      </p>
                    )}
                    <Button type="button" size="sm" disabled={!output || !props.append} onClick={append}>
                      Add result to draft <ArrowRight />
                    </Button>
                  </div>
                ) : ["ocr", "transcribe", "cutout", "illustrate"].includes(step) ? (
                  <FileStep step={step} input={capture} text={text} next={advance} />
                ) : (
                  <TextStep source={text} step={step} custom={plan.instruction} next={advance} />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {index > 0 && !done && (
                  <Button type="button" size="sm" variant="ghost" disabled={locked} onClick={back}>
                    <ArrowLeft />
                    Back
                  </Button>
                )}
                {index + 1 < steps.length && !done && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={locked}
                    onClick={() => advance(text)}
                  >
                    Skip step
                  </Button>
                )}
                {step === "draft" && !output && source.trim() && (
                  <p className="text-xs text-muted-foreground">This text is already in your draft.</p>
                )}
                {done && (
                  <Button type="button" size="sm" onClick={props.close}>
                    {isDestination(step) && targets[step].opensEditor ? "Close" : "Done"}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
        <div
          ref={setActions}
          className="flex max-h-[36vh] shrink-0 flex-wrap items-center justify-end gap-2 overflow-y-auto border-t bg-background px-3 py-3 empty:hidden sm:px-5 [&>button]:max-w-full [&>button]:truncate max-sm:[&>button]:w-full"
        />
      </DialogContent>
    </Dialog>
  );
}
