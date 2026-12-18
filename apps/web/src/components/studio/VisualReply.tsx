import "./visual-motion.css";
import {
  useRef,
  memo,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  SavedVisual,
  VisualNode,
  VisualAction,
  VisualResult,
  BudgetNode,
  TableNode,
  VisualLayout,
} from "@cove/api-contract";
import {
  ArrowUpRight,
  Check,
  Maximize2,
  Undo2,
  Redo2,
  Copy,
  Layers3,
  NotebookPen,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { loadVisualReply } from "@/api/interactive";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FrontSelect } from "@/components/ui/front-select";
import { Slider } from "@/components/ui/slider";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { AnswerToolsContext, type AnswerSource } from "../chat/AnswerActions";
import { Postmark } from "../chat/Postmark";
import { useHighlights } from "../chat/ChatHighlights";
import { RichReply } from "../chat/RichReply";
import { InteractiveTable, palette } from "./InteractiveTable";
import { InteractiveDiagram } from "./InteractiveDiagram";
import { VisualChart } from "./VisualChart";
import { VisualScenarios } from "./VisualScenarios";
import { VisualSave } from "./VisualSave";
import { VisualFields, useVisualField } from "./visual-field";
import { VisualFocus } from "./VisualFocus";
import { LivingReply } from "./LivingReply";
import { restoreFrame } from "./visual-restore";
import { emptyFrame, useVisualState, type Frame } from "./use-visual-state";
import { Pages } from "./VisualLayout";
import { useStudio } from "./StudioContext";
import { copyText } from "@/lib/clipboard";
import { evaluator, formulaText } from "@/lib/chat/visual-expressions";
import { fitBudget } from "@/lib/chat/visual-table";
import {
  prepareVisual,
  fieldValue,
  metricText,
  budgetView,
  visualText,
  type Edits,
} from "@/lib/chat/visual-runtime";

type Document = VisualResult["visual"];
type Props = {
  id: string;
  source: AnswerSource;
  raw: string;
  fallback?: string;
  enabled: boolean;
  onDraft?: (text: string) => void;
};

export default function VisualReply({ id, source, raw, fallback, enabled, onDraft }: Props) {
  const result = useQuery({
    queryKey: ["visual-reply", id],
    queryFn: ({ signal }) => loadVisualReply(id, signal),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const doc = result.data;
  const prepared = useMemo(() => doc && prepareVisual(doc), [doc]);
  if (result.isPending)
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Preparing visual reply…
      </p>
    );
  return (
    <div data-visual-content className="my-3 min-w-0 space-y-2">
      {doc && prepared && enabled ? (
        <LivingReply key={id} id={id} doc={doc} source={source} onDraft={onDraft} />
      ) : (
        <div className="space-y-2 rounded-xl border bg-muted/30 p-4 text-sm">
          <p className="whitespace-pre-wrap break-words">
            {doc?.fallback ?? (doc && visualText(doc)) ?? fallback}
          </p>
          {(!doc || !prepared) && (
            <p role="status" className="text-xs text-muted-foreground">
              This visual reply is unavailable. You can continue in chat.
            </p>
          )}
          {result.isError && (
            <Button variant="outline" size="xs" onClick={() => void result.refetch()}>
              Try loading again
            </Button>
          )}
        </div>
      )}
      <Disclosure>
        <DisclosureTrigger className="text-xs text-muted-foreground">
          View original JSON
        </DisclosureTrigger>
        <DisclosureContent>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">
            {raw}
          </pre>
        </DisclosureContent>
      </Disclosure>
    </div>
  );
}

// Publish only a committed snapshot. An incomplete table unmounts its report
// and immediately withdraws the corresponding export actions.
type Publish = (id: string, text?: string) => void;
function Report({ id, text, publish }: { id: string; text: string; publish: Publish }) {
  useLayoutEffect(() => {
    publish(id, text);
    return () => publish(id);
  }, [id, text, publish]);
  return null;
}

// A leaf reads only its compiled input set. Layouts stay mounted so hidden
// children retain focus-independent local data during navigation.
const Leaf = memo(
  function Leaf({ paint }: { paint: () => ReactNode; inputs: unknown[] }) {
    return <>{paint()}</>;
  },
  (a, b) =>
    a.inputs.length === b.inputs.length &&
    a.inputs.every((value, i) => Object.is(value, b.inputs[i])),
);
type Kind = VisualNode["type"];
type Registry = { [K in Kind]: (node: VisualNode & { type: K }) => ReactNode };
type Prepared = NonNullable<ReturnType<typeof prepareVisual>>;

// A suspended editor retains the revision it actually read. A fresh query
// after a version switch cannot grant an older draft permission to overwrite it.
export type VisualDraft = {
  frame: Frame;
  base?: SavedVisual;
  saved?: Frame;
  note: string;
};

export function VisualBoard({
  root,
  prepared,
  source,
  onDraft,
  initial,
  generationId,
  stored,
  app = false,
  onDirty,
  onFrame,
  draft,
}: {
  stored?: SavedVisual;
  app?: boolean;
  onDirty?: (dirty: boolean) => void;
  generationId?: string;
  initial?: Frame;
  draft?: VisualDraft;
  onFrame?: (draft?: VisualDraft) => void;
  onDraft?: (text: string) => void;
  root: Document;
  prepared: Prepared;
  source: AnswerSource;
}) {
  const start = draft?.frame ?? initial ?? emptyFrame;
  const { history, setState, send } = useVisualState(start);
  const [record, saveRecord] = useState(draft ? draft.base : stored);
  const [savedFrame, remember] = useState(
    draft ? draft.saved : stored?.revision ? initial : emptyFrame,
  );
  const dirty = savedFrame !== history.now;
  const conflict = !!stored && !!record && stored.revision !== record.revision;
  useLayoutEffect(() => onDirty?.(dirty), [dirty, onDirty]);
  const state = history.now.fields;
  const [compare, showCompare] = useState(!!start.scenarios.length);
  const [snapshots, setSnapshots] = useState(new Map<string, string>());
  const [version, restart] = useState(0);
  const [expanded, expand] = useState(false);
  const [sideDraft, writeDraft] = useState(draft?.note ?? "");
  const previous = useRef({ frame: history.now, base: record, note: sideDraft });
  useLayoutEffect(() => {
    const before = previous.current;
    if (before.frame === history.now && before.base === record && before.note === sideDraft) return;
    previous.current = { frame: history.now, base: record, note: sideDraft };
    onFrame?.(dirty || sideDraft ? { ...previous.current, saved: savedFrame } : undefined);
  }, [history.now, record, sideDraft, dirty, savedFrame, onFrame]);
  const [original, toggle] = useState(false);
  const [notice, notify] = useState("");
  const studio = useStudio();
  const highlights = useHighlights();
  const tools = useContext(AnswerToolsContext);
  const { nodes, tables } = prepared;
  const compute = useMemo(() => evaluator(nodes, state), [nodes, state]);
  const publish = useCallback<Publish>((id, text) => {
    setSnapshots((current) => {
      if (current.get(id) === text) return current;
      const next = new Map(current);
      if (text === undefined) next.delete(id);
      else next.set(id, text);
      return next;
    });
  }, []);
  const update = (id: string, patch: Edits) =>
    setState((s) => ({ ...s, [id]: { ...s[id], ...patch } }), id);
  function reset(id: string) {
    const target = nodes.get(id);
    setState((s) => {
      const next = { ...s, [id]: { revision: (s[id]?.revision ?? 0) + 1 } };
      if (target?.type === "Form") for (const field of target.children) delete next[field.id];
      return next;
    });
    notify("");
  }
  function report(id: string) {
    return (text: string) => <Report id={id} text={text} publish={publish} />;
  }
  function layout(n: VisualLayout) {
    if (n.type === "Grid")
      return (
        <div
          className="grid items-start gap-3"
          style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,14rem),1fr))" }}
        >
          {n.children.map(render)}
        </div>
      );
    if (["Tabs", "Accordion", "Carousel", "Stepper"].includes(n.type))
      return (
        <Pages node={n} edit={state[n.id]} change={(edits) => update(n.id, edits)}>
          {n.children.map((child) => render(child, true))}
        </Pages>
      );
    if (n.type === "Columns")
      return (
        <div
          className="grid items-start gap-3"
          style={{
            gridTemplateColumns: n.children.every(
              (c) => c.type === "Metric" || c.type === "Formula",
            )
              ? "repeat(auto-fit,minmax(min(100%,8rem),1fr))"
              : "repeat(auto-fit,minmax(min(100%,17rem),1fr))",
          }}
        >
          {n.children.map(render)}
        </div>
      );
    return (
      <div
        className={
          n.type === "Card"
            ? "min-w-0 space-y-3 rounded-2xl border bg-card p-4 shadow-xs"
            : "space-y-3"
        }
      >
        {n.children.map(render)}
      </div>
    );
  }
  function table(n: TableNode) {
    return (
      <InteractiveTable
        data={tables.get(n.id)!}
        source={source}
        report={report(n.id)}
        custom={prepared.actions.get(n.id)}
      >
        {null}
      </InteractiveTable>
    );
  }
  function budget(n: BudgetNode) {
    const b = budgetView(n, state, nodes);
    return (
      <InteractiveTable
        data={b.table()}
        source={source}
        report={report(n.id)}
        custom={prepared.actions.get(n.id)}
        budget={{
          edits: state[n.id]?.amounts ?? {},
          limit: b.limit,
          linked: !!n.limitFrom,
          change: (amounts) => update(n.id, { amounts }),
          setLimit: (limit) => update(n.id, { limit }),
        }}
      >
        {null}
      </InteractiveTable>
    );
  }
  function action(n: VisualAction) {
    const target = nodes.get(n.target)!;
    const text =
      target.type === "Form"
        ? target.children
            .map((field) => {
              const value = fieldValue(field, state).trim();
              return value ? field.label + " · " + value : "";
            })
            .filter(Boolean)
            .join("\n")
        : snapshots.get(target.id);
    switch (n.action) {
      case "reset":
        return (
          <Button size="sm" variant="outline" onClick={() => reset(target.id)}>
            <RotateCcw />
            Reset {target.title ?? "view"}
          </Button>
        );
      case "set":
        return (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => update(target.id, { value: n.value })}
          >
            Set {target.type === "Slider" ? target.label : "value"} to {n.value}
          </Button>
        );
      case "fit": {
        if (target.type !== "BudgetPlanner") return null;
        const b = budgetView(target, state, nodes);
        return (
          <Button
            size="sm"
            disabled={b.cap === undefined || b.total <= b.cap}
            onClick={() => {
              if (b.cap !== undefined)
                update(target.id, {
                  amounts: Object.fromEntries(fitBudget(b.values, b.cap).entries()),
                });
            }}
          >
            <SlidersHorizontal />
            Fit to limit
          </Button>
        );
      }
      case "canvas":
        return (
          <Button
            variant="outline"
            size="sm"
            disabled={!text || tools?.busy || !tools?.append}
            onClick={() => {
              if (text && tools?.append?.(source, text)) {
                expand(false);
                notify("Added to the working draft. Save in Canvas to keep a copy.");
              }
            }}
          >
            <NotebookPen />
            Add to canvas
          </Button>
        );
      case "followUp":
        return (
          <Button
            size="sm"
            disabled={!text || !studio?.appendDraft}
            onClick={() => {
              if (text) {
                studio?.appendDraft?.(
                  "Review this selection and suggest the next step.\n\n" + text,
                );
                expand(false);
                notify("Added to your draft. Review before sending.");
              }
            }}
          >
            Draft follow-up
            <ArrowUpRight />
          </Button>
        );
    }
  }
  const registry: Registry = {
    Stack: layout,
    Grid: layout,
    Tabs: layout,
    Accordion: layout,
    Carousel: layout,
    Stepper: layout,
    Card: layout,
    Columns: layout,
    Text: (n) => (
      <>
        {report(n.id)(n.content)}
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{n.content}</p>
      </>
    ),
    Letter: (n) => (
      <div className="rounded-2xl border bg-card p-5 font-serif text-base leading-relaxed">
        {report(n.id)(n.content)}
        <Postmark className="float-right mb-1 ml-4 w-24 text-success/80" />
        <p className="whitespace-pre-wrap">{n.content}</p>
      </div>
    ),
    Formula: (n) => {
      const value = compute(n);
      const text = formulaText(n, value);
      return (
        <div className="rounded-xl border border-primary/15 bg-gradient-to-br from-primary/[.08] to-card p-4">
          {Number.isFinite(value) && report(n.id)(n.label + " · " + text)}
          <p className="text-xs font-medium text-muted-foreground">{n.label}</p>
          <output
            key={text}
            aria-label={n.label}
            className="mt-1 block text-2xl font-semibold tracking-tight tabular-nums"
          >
            {text}
          </output>
          {!Number.isFinite(value) && (
            <span className="text-xs text-muted-foreground">Adjust inputs to calculate.</span>
          )}
        </div>
      );
    },
    Metric: (n) => {
      const value = metricText(n, state, nodes);
      return (
        <div className="rounded-xl border bg-primary/[.04] px-4 py-3">
          {value !== "—" && report(n.id)(n.label + " · " + value)}
          <p className="text-xs text-muted-foreground">{n.label}</p>
          <output
            key={value}
            aria-label={n.label}
            className="mt-1 block text-xl font-semibold tracking-tight tabular-nums"
          >
            {value}
          </output>
        </div>
      );
    },
    Form: (n) => (
      <div
        role="group"
        aria-label={n.title ?? "Local form"}
        className="space-y-3 rounded-2xl border bg-card p-4"
      >
        {n.children.map(render)}
        <p className="text-xs text-muted-foreground">
          Local fields. Avoid passwords and private information.
        </p>
      </div>
    ),
    TextInput: (n) => {
      const value = fieldValue(n, state);
      return (
        <label className="grid gap-1.5 text-sm font-medium">
          {value.trim() && report(n.id)(n.label + " · " + value)}
          {n.label}
          <Input
            type="text"
            autoComplete="off"
            aria-label={n.label}
            maxLength={480}
            value={value}
            onChange={(e) => update(n.id, { text: e.target.value })}
          />
        </label>
      );
    },
    Select: (n) => {
      const value = fieldValue(n, state);
      return (
        <div className="grid gap-1.5 text-sm font-medium">
          {report(n.id)(n.label + " · " + value)}
          {n.label}
          <FrontSelect
            ariaLabel={n.label}
            value={value}
            className="w-full min-w-0"
            options={n.options.map((label) => ({ label, value: label }))}
            onValueChange={(text) => update(n.id, { text })}
          />
        </div>
      );
    },
    Slider: (n) => {
      const value = state[n.id]?.value ?? n.value;
      return (
        <label className="block space-y-3 rounded-xl border bg-card px-4 py-3 text-sm">
          {report(n.id)(n.label + " · " + value)}
          <span className="flex justify-between gap-2">
            {n.label}
            <strong className="tabular-nums">{value}</strong>
          </span>
          <Slider
            aria-label={n.label}
            min={n.min}
            max={n.max}
            step={1}
            value={value}
            onValueChange={(value) => update(n.id, { value })}
          />
        </label>
      );
    },
    BudgetPlanner: budget,
    Chart: (n) => {
      if (!("source" in n)) {
        if (!n.kind) return table(n);
        const driver = n.minFrom ? nodes.get(n.minFrom) : undefined;
        return (
          <VisualChart
            node={n}
            data={tables.get(n.id)!}
            min={driver?.type === "Slider" ? (state[driver.id]?.value ?? driver.value) : undefined}
            report={report(n.id)}
            edit={state[n.id]}
            change={(patch) => update(n.id, patch)}
          />
        );
      }
      const parent = nodes.get(n.source);
      if (parent?.type !== "BudgetPlanner") return null;
      return (
        <AllocationChart
          node={parent}
          view={budgetView(parent, state, nodes)}
          report={report(n.id)}
        />
      );
    },
    Itinerary: table,
    Timeline: table,
    RecipeScaler: table,
    DecisionMatrix: table,
    StudyDeck: table,
    Flow: (n) => <InteractiveDiagram spec={n.paths} report={report(n.id)} />,
    Projectile: (n) => (
      <InteractiveDiagram
        spec="trajectory"
        report={report(n.id)}
        flight={{
          speed: state[n.id]?.speed ?? n.speed ?? 22,
          angle: state[n.id]?.angle ?? n.angle ?? 40,
          setSpeed: (speed) => update(n.id, { speed }),
          setAngle: (angle) => update(n.id, { angle }),
        }}
      />
    ),
    Ideas: (n) => (
      <RichReply
        parsed={{
          kind: "ideas",
          intro: "",
          outro: "",
          ideas: n.rows.map(([title, description]) => ({ title, description })),
        }}
        conversationId={source.conversationId}
        messageId={source.messageId}
        report={report(n.id)}
        onDraft={onDraft}
        isSaved={highlights && ((text) => highlights.isSaved(source.messageId, text))}
        onSave={
          highlights && n.rows.every(([name]) => source.body.includes(name))
            ? (text) => highlights.toggle(source.messageId, text)
            : undefined
        }
      >
        <p className="whitespace-pre-wrap">{visualText(n)}</p>
      </RichReply>
    ),
    Agenda: (n) => (
      <RichReply
        parsed={{
          kind: "agenda",
          intro: "",
          outro: "",
          meridiem: false,
          activities: n.rows.map(([start, end, label]) => ({ start: +start, end: +end, label })),
        }}
        conversationId={source.conversationId}
        messageId={source.messageId}
        report={report(n.id)}
        onDraft={onDraft}
      >
        <p className="whitespace-pre-wrap">{visualText(n)}</p>
      </RichReply>
    ),
    Action: action,
  };
  function render<K extends Kind>(
    node: VisualNode & { type: K },
    hideTitle: boolean | number = false,
  ): ReactNode {
    const component = registry[node.type as K];
    if (app && "action" in node && (node.action === "canvas" || node.action === "followUp"))
      return null;
    const button = node.type === "Action";
    return (
      <div
        data-ui-component={node.type}
        key={node.id + ":" + (state[node.id]?.revision ?? 0)}
        className={
          button
            ? "mr-2 inline-flex max-w-full align-middle [&_button]:whitespace-normal [&_button]:h-auto [&_button]:min-h-8"
            : "min-w-0 space-y-2"
        }
      >
        {hideTitle !== true && node.id !== root.id && node.title && !button && (
          <h4 className="text-sm font-semibold">{node.title}</h4>
        )}
        {"children" in node ? (
          component(node)
        ) : (
          <Leaf
            paint={() => (
              <VisualFields.Provider
                value={{
                  values: state[node.id]?.slots,
                  clear: () => reset(node.id),
                  set: (key, value) =>
                    setState(
                      (s) => ({
                        ...s,
                        [node.id]: { ...s[node.id], slots: { ...s[node.id]?.slots, [key]: value } },
                      }),
                      node.id,
                    ),
                }}
              >
                {component(node)}
              </VisualFields.Provider>
            )}
            inputs={[
              node,
              studio,
              tools,
              highlights,
              source,
              onDraft,
              prepared,
              ...(prepared.graph.get(node.id) ?? []).map((id) => state[id]),
              "target" in node ? snapshots.get(node.target) : null,
            ]}
          />
        )}
      </div>
    );
  }
  const board = (
    <section
      data-visual-reply="2"
      className="min-w-0 space-y-3 break-words [overflow-wrap:anywhere]"
    >
      <header className="flex flex-wrap items-center gap-2">
        {!expanded && (
          <>
            <span className="rounded-lg bg-primary/10 p-1.5 text-primary">
              <Layers3 className="size-4" />
            </span>
            <h3 className="min-w-36 flex-1 text-base font-semibold tracking-tight">
              {root.title ?? "Interactive reply"}
            </h3>
          </>
        )}
        {[...nodes.values()].some((n) =>
          ["Slider", "BudgetPlanner", "Projectile", "Formula"].includes(n.type),
        ) && (
          <Button
            size="xs"
            variant="outline"
            aria-pressed={compare}
            onClick={() => showCompare(!compare)}
          >
            Compare scenarios
          </Button>
        )}
        {!expanded && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Immersive view"
            title="Immersive view"
            onClick={() => expand(true)}
          >
            <Maximize2 />
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={() => toggle((v) => !v)}>
          {original ? "Show interactive view" : "Text view"}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            setState({});
            restart((v) => v + 1);
            notify("");
          }}
        >
          <RotateCcw />
          Reset all
        </Button>
      </header>
      {compare && !original && (
        <VisualScenarios
          nodes={nodes}
          fields={state}
          saved={history.now.scenarios}
          save={(value) => send({ kind: "scenarios", value })}
          apply={(fields) => {
            setState(fields);
            restart((v) => v + 1);
          }}
        />
      )}
      <div key={version} hidden={original}>
        {render(root)}
      </div>
      {original && (
        <p className="whitespace-pre-wrap rounded-xl bg-muted/60 p-4 text-sm">{visualText(root)}</p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="mr-auto" role="status">
          {record?.revision
            ? dirty
              ? "Unsaved changes"
              : "Saved on this Mac"
            : "Changes stay in this view"}
        </span>
        <div className="flex items-center">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Undo changes"
            title="Undo changes"
            disabled={!history.past.length}
            onClick={() => {
              send({ kind: "undo" });
              notify("");
            }}
          >
            <Undo2 />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Redo changes"
            title="Redo changes"
            disabled={!history.future.length}
            onClick={() => {
              send({ kind: "redo" });
              notify("");
            }}
          >
            <Redo2 />
          </Button>
        </div>
        {record && (
          <VisualSave
            record={record}
            dirty={dirty}
            frame={history.now}
            prepared={prepared}
            app={app}
            title={root.title ?? "Interactive reply"}
            conflict={conflict}
            reload={() => {
              if (!stored) return;
              const current = stored.revision ? restoreFrame(stored.state, prepared) : emptyFrame;
              if (!current) return;
              saveRecord(stored);
              remember(current);
              send({ kind: "load", value: current });
              restart((v) => v + 1);
              showCompare(!!current.scenarios.length);
              notify("");
            }}
            clean={(next) => {
              saveRecord(next);
              remember(next.revision ? (next.state as Frame) : emptyFrame);
            }}
          />
        )}
        {notice && <span role="status">{notice}</span>}
        <Button
          variant="ghost"
          size="xs"
          onClick={async () => {
            const current = original
              ? visualText(root)
              : [...nodes.keys()]
                  .map((id) => snapshots.get(id))
                  .filter(Boolean)
                  .join("\n\n");
            notify(current && (await copyText(current)) ? "Copied." : "Nothing to copy.");
          }}
        >
          {notice === "Copied." ? <Check /> : <Copy />}Copy {original ? "original" : "view"}
        </Button>
      </div>
    </section>
  );
  return expanded ? (
    <VisualFocus
      title={root.title ?? "Interactive reply"}
      close={() => expand(false)}
      chat={!!generationId}
      conversationId={source.conversationId}
      draft={sideDraft}
      write={writeDraft}
    >
      {board}
    </VisualFocus>
  ) : (
    board
  );
}

function AllocationChart({
  node,
  view,
  report,
}: {
  node: BudgetNode;
  view: ReturnType<typeof budgetView>;
  report: (text: string) => ReactNode;
}) {
  const [focus, select] = useVisualField("focus", 0);
  const portions = view.values.map((n) => (view.total > 0 ? n / view.total : 0));
  const percent = (i: number) => (portions[i] * 100).toFixed(1) + "%";
  let offset = 0;
  return (
    <section
      aria-label="Spending breakdown"
      className="flex flex-wrap items-center gap-4 rounded-2xl border bg-card px-4 py-3"
    >
      {report(node.items.map(({ label }, i) => label + " · " + percent(i)).join("\n"))}
      <div className="relative mx-auto size-28 shrink-0">
        <svg viewBox="0 0 100 100" aria-hidden="true" className="size-full -rotate-90 fill-none">
          <circle cx="50" cy="50" r="41" strokeWidth="9" className="stroke-muted" />
          {portions.map((ratio, i) => {
            const start = offset;
            offset += ratio * 100;
            return (
              <circle
                key={i}
                cx="50"
                cy="50"
                r="41"
                pathLength="100"
                stroke={palette[i % palette.length]}
                strokeWidth={focus === i ? 13 : 9}
                strokeDasharray={ratio * 100 + " 100"}
                strokeDashoffset={-start}
              />
            );
          })}
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <strong className="text-base tabular-nums">{percent(focus)}</strong>
          <span className="max-w-16 truncate text-xs text-muted-foreground">
            {node.items[focus].label}
          </span>
        </span>
      </div>
      <div className="grid min-w-0 flex-[1_1_13rem] gap-0.5">
        {node.items.map(({ label }, i) => (
          <Button
            key={i}
            size="none"
            variant="plain"
            aria-pressed={focus === i}
            onClick={() => select(i)}
            className="flex min-h-8 min-w-0 gap-2 rounded-lg px-2 text-xs hover:bg-muted aria-pressed:bg-muted"
          >
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: palette[i % palette.length] }}
            />
            <span className="flex-1 truncate text-left">{label}</span>
            <span className="tabular-nums">
              {view.unit}
              {view.values[i].toLocaleString("en-US", { maximumFractionDigits: 2 })}
            </span>
            <span className="min-w-12 text-right tabular-nums text-muted-foreground">
              {percent(i)}
            </span>
          </Button>
        ))}
      </div>
    </section>
  );
}
