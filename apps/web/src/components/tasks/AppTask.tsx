import { DateTimeField } from "@/components/ui/date-time-field";
import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState } from "react";
import { copyLabel, useInstalled } from "./task-apps";
import type { LocalMemory } from "@cove/api-contract";
import { type BrowserApp } from "@/api/browser-apps";
import { localSuggestions } from "@/api/local-suggestions";
import { BrowserAppFrame } from "@/components/browserapps/BrowserAppFrame";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { appSteps, targets, fieldLimit, readyCopies, type Destination } from "./task-capabilities";
import { Download, Check, ArrowRight } from "lucide-react";
import { labels, type Scope } from "./plan";
import {
  prepareFields,
  reviewNotice,
  invalidField,
  categoryHint,
  calendarText,
  download,
  type Values,
} from "./fields";

function AppStatus({ step, apps }: { step: Destination; apps: BrowserApp[] }) {
  const ready = readyCopies(apps, step);
  const target = targets[step];
  return (
    <div className="space-y-1 rounded-xl border bg-muted/30 p-3">
      <div className="font-medium">{target.name}</div>
      <p className="break-words text-xs text-muted-foreground">
        {ready.length
          ? ready.map((app) => copyLabel(app, ready)).join(", ")
          : step === "calendar"
            ? "You can download a calendar file without an app."
            : "No enabled app on this Mac supports this action."}
      </p>
    </div>
  );
}

export function AppDirectory({ choose }: { choose: (dest: Destination) => void }) {
  const { apps, problem, reload } = useInstalled();
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">Apps for tasks</h3>
        <Button type="button" size="xs" variant="outline" onClick={reload}>
          Refresh
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Check which apps on this Mac can receive reviewed details. You choose where to send them.
      </p>
      {problem || (!apps && "Checking this Mac…")}
      {apps &&
        appSteps.map((step) => (
          <div key={step} className="space-y-1">
            <AppStatus step={step} apps={apps} />
            <Button type="button" size="xs" variant="ghost" onClick={() => choose(step)}>
              Prepare · {labels[step]}
            </Button>
          </div>
        ))}
    </section>
  );
}

const long = new Set(["description", "notes", "note", "passage", "answer", "question"]);
const titles: Record<string, string> = {
  minutes: "Duration in minutes",
  time: "Local start time",
  date: "Date",
  url: "URL",
  currency: "Currency code",
};

export function TaskFields({
  step,
  fields,
  setFields,
  locked = false,
  showNotes = false,
}: {
  step: Destination;
  fields: Values;
  setFields: (fields: Values) => void;
  locked?: boolean;
  showNotes?: boolean;
}) {
  const prefix = useId();
  return (
    <div className="grid grid-cols-2 gap-2">
      {Object.entries(fields).map(([key, value]) => {
        if ((key === "notes" || key === "note") && !showNotes && !value) return null;
        const limit = fieldLimit(step, key);
        const over = Array.from(value).length > limit;
        const name = titles[key] ?? key[0].toUpperCase() + key.slice(1);
        const id = prefix + key;
        const props = {
          id,
          value,
          disabled: locked,
          "aria-label": name,
          "aria-invalid": over,
          onChange: (e: { target: { value: string } }) =>
            setFields({
              ...fields,
              [key]: key === "currency" ? e.target.value.toUpperCase() : e.target.value,
            }),
        };
        return (
          <div
            key={key}
            className={
              "grid min-w-0 gap-1 text-xs font-medium " +
              (long.has(key) || ["title", "url", "merchant"].includes(key) ? "col-span-2" : "")
            }
          >
            <label htmlFor={id}>
              {name}
              {targets[step].required.includes(key) ? " *" : ""}{" "}
              {over && <span className="text-destructive">Limit {limit}</span>}
            </label>
            {long.has(key) ? (
              <Textarea rows={3} {...props} />
            ) : key === "date" || key === "time" ? (
              <DateTimeField id={id} kind={key} label={name} value={value} disabled={locked}
                onValueChange={next => setFields({ ...fields, [key]: next })} />
            ) : (
              <Input {...props} type="text" />
            )}
          </div>
        );
      })}
    </div>
  );
}

function CategoryPicker({
  scope,
  source,
  choose,
}: {
  scope: Scope;
  source: string;
  choose: (category: string) => void;
}) {
  const [matches, setMatches] = useState<LocalMemory[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    setError("");
    try {
      const data = await localSuggestions.inspect(
        scope.conversationId,
        source,
        false,
        undefined,
        scope.projectId,
      );
      const ranked = data.matches.filter((m) => m.kind === "memory").map((m) => m.id);
      setMatches(
        data.memories
          .filter((m) => categoryHint(m.text, ranked.includes(m.id) ? undefined : source))
          .sort((a, b) => Number(ranked.includes(b.id)) - Number(ranked.includes(a.id)))
          .slice(0, 5),
      );
    } catch {
      setError("Could not check memories.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1">
      <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => void check()}>
        Review saved categories
      </Button>
      {error || (matches?.length === 0 && <p>No matching categories found.</p>)}
      {matches?.map((m) => (
        <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
          <p className="break-words">{m.text}</p>
          <Button type="button" size="xs" variant="secondary" onClick={() => choose(categoryHint(m.text)!)}>
            Use category
          </Button>
        </div>
      ))}
    </div>
  );
}

export function AppTask({
  actions,
  submittedAt,
  step,
  source,
  scope,
  onDone,
  onBusy,
}: {
  actions: HTMLDivElement | null;
  submittedAt?: string;
  step: Destination;
  source: string;
  scope: Scope;
  onDone: () => void;
  onBusy: (value: boolean) => void;
}) {
  const { apps, problem, reload } = useInstalled();
  const [fields, setFields] = useState(() =>
    prepareFields(step, source, submittedAt ? new Date(submittedAt) : undefined),
  );
  const [choice, select] = useState<BrowserApp>();
  const [result, setResult] = useState("");
  const [showNotes, expand] = useState(false);
  const [busy, setBusy] = useState(false);
  const target = targets[step];
  const issue = invalidField(step, fields);
  const notice = reviewNotice(step, source);
  const [reviewed, setReviewed] = useState<typeof fields>();
  const pendingReview = !!notice && reviewed !== fields;
  const blocked = !!issue || pendingReview || busy;
  const ready = readyCopies(apps ?? [], step);
  const locked = busy || !!result;
  // A changed installation needs fresh review. Keep the current frame alive
  // while an approved request finishes, without switching copies underneath it.
  const selected = locked
    ? choice
    : ready.find(
        (app) =>
          app.id === choice?.id &&
          app.releaseId === choice.releaseId &&
          app.generation === choice.generation &&
          app.revision === choice.revision,
      );
  const continueInApp = !!result && !!selected && !!target.opensEditor;
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (continueInApp) status.current?.scrollIntoView({ block: "start" });
  }, [continueInApp]);
  return (
    <div className="space-y-3">
      {!continueInApp && (
        <>
          <p className="text-xs text-muted-foreground">
            {target.hint} Check the fields below. Only these values are shared when you confirm.
          </p>
          <TaskFields
            step={step}
            fields={fields}
            setFields={setFields}
            locked={locked}
            showNotes={showNotes}
          />
        </>
      )}
      {step === "receipt" && !locked && (
        <CategoryPicker
          scope={scope}
          source={source}
          choose={(category) => setFields({ ...fields, category })}
        />
      )}
      {!locked && !showNotes && (step === "reading" || step === "receipt") && (
        <Button type="button" size="xs" variant="ghost" onClick={() => expand(true)}>
          Add notes
        </Button>
      )}
      {actions &&
        createPortal(
          <>
            {notice && !result && (
              <label className="flex w-full items-start gap-2 text-xs leading-5">
                <Checkbox
                  aria-label="Confirm reviewed details"
                  className="mt-1 shrink-0"
                  disabled={busy || !!issue}
                  checked={!pendingReview}
                  onCheckedChange={(checked) => setReviewed(checked === true ? fields : undefined)}
                />
                <span>
                  {notice} <strong>I checked the details.</strong>
                </span>
              </label>
            )}
            {selected && !result && (
              <p className="mr-auto text-xs font-medium">
                {step === "receipt" && !issue
                  ? `Confirm ${fields.currency} ${fields.amount} for ${fields.merchant} on ${fields.date}.`
                  : step === "calendar" && !issue
                    ? `Confirm ${fields.date} at ${fields.time} for ${fields.minutes} minutes.`
                    : `Check the fields before confirming with ${selected.name}.`}
              </p>
            )}
            {issue && (
              <p role="status" className="mr-auto text-xs text-muted-foreground">
                {issue}
              </p>
            )}
            {step === "calendar" && !locked && !selected && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={blocked}
                onClick={() => {
                  download("event.ics", calendarText(fields, source), "text/calendar");
                  setResult("Calendar file prepared.");
                  onDone();
                }}
              >
                <Download /> Download calendar file
              </Button>
            )}

            {!locked && !selected && ready.length === 1 && (
              <Button type="button" size="sm" onClick={() => select(ready[0])}>
                Open {ready[0].name} to review
              </Button>
            )}
          </>,
          actions,
        )}
      {result && (
        <p
          ref={status}
          role="status"
          className="flex items-start gap-2 whitespace-pre-wrap rounded-xl bg-muted p-3"
        >
          {continueInApp ? <ArrowRight className="size-4 shrink-0" /> : <Check className="size-4 shrink-0" />}
          {result}
        </p>
      )}
      {!selected && !locked && (
        <>
          {problem || (!apps && "Checking installed copies…")}
          {apps && !ready.length && <AppStatus step={step} apps={apps} />}
          {ready.length > 1 &&
            ready.map((app) => (
              <Button type="button" key={app.id} size="sm" onClick={() => select(app)}>
                Open {copyLabel(app, ready)} to review
              </Button>
            ))}
          {!ready.length && (
            <Button type="button" size="xs" variant="ghost" onClick={reload}>
              Check again
            </Button>
          )}
        </>
      )}
      {selected && (
        <>
          {!continueInApp && (
            <div className="flex items-center gap-2 text-xs">
              <strong>{selected.name}</strong> {selected.manifest.publisher} · v{selected.manifest.version} ·{" "}
              {target.action}
              {!locked && (
                <Button type="button" size="xs" variant="ghost" onClick={() => select(undefined)}>
                  Change copy
                </Button>
              )}
            </div>
          )}
          <div
            className={
              "[&_.browser-app-frame]:!flex-col [&_.browser-app-frame]:!min-h-0 [&_.browser-app-frame]:!h-auto [&_iframe]:!w-full " +
              (continueInApp
                ? "[&_iframe]:!min-h-[clamp(18rem,calc(100dvh-206px),44rem)]"
                : "[&_iframe]:!min-h-72")
            }
          >
            <BrowserAppFrame
              key={selected.id}
              app={selected}
              surface="panel"
              attach={() => {
                throw Error("Use the chat panel to add app context.");
              }}
              taskAction={{
                actions: result ? null : actions,
                name: target.action,
                values: fields,
                disabled: blocked || locked,
                onBusy: (value) => {
                  setBusy(value);
                  onBusy(value);
                },
                confirmed: (response) => {
                  setResult(response.text || "Action completed.");
                  onDone();
                },
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}
