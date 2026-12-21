import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Bookmark, Check, CircleAlert, Pencil, ReceiptText, X } from "lucide-react";
import { localSuggestions } from "@/api/local-suggestions";
import { InlineSuggestions } from "@/components/chat/InlineSuggestions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import type { BrowserApp } from "@/api/browser-apps";
import { TaskFields } from "./AppTask";
import { copyLabel, useInstalled } from "./task-apps";
import { approveReceipt, ReceiptSave } from "./ReceiptSave";
import { categoryHint, invalidField, receiptFields, reviewNotice, type Values } from "./fields";
import { targets, readyCopies } from "./task-capabilities";
import { taskDate } from "./task-time";
import type { Scope } from "./plan";

// Keep the reviewed fields and result when the user visits the ledger and
// returns to this draft. A new message or a different copy starts fresh.
export type ReceiptDraft = {
  source: string;
  copy: string;
  fields: Values;
  fromMemory: boolean;
  outcome?: { message?: string };
};
type Props = {
  shortViewport?: boolean;
  refocus?: () => void;
  state?: ReceiptDraft;
  update: (value: ReceiptDraft) => void;
  source: string;
  submittedAt?: string;
  scope: Scope;
  suggestions: ComponentProps<typeof InlineSuggestions>;
};

export default function ReceiptSuggestion(props: Props) {
  const { apps } = useInstalled();
  const [fields] = useState(() =>
    receiptFields(props.source, props.submittedAt ? new Date(props.submittedAt) : new Date(), true),
  );
  const copies = readyCopies(apps ?? [], "receipt");
  const [chosen, choose] = useState<string>();
  const identify = (app: BrowserApp) =>
    JSON.stringify([
      props.scope.conversationId,
      props.scope.projectId,
      app.id,
      app.releaseId,
      app.generation,
      app.revision,
    ]);
  const selected = chosen ?? (props.state?.source === props.source ? props.state.copy : undefined);
  const app =
    selected !== undefined
      ? copies.find((item) => identify(item) === selected)
      : copies.length === 1
        ? copies[0]
        : undefined;
  const suggestions = {
    ...props.suggestions,
    data: {
      ...props.suggestions.data,
      matches: props.suggestions.data.matches.filter(
        (m) => m.kind !== "app" || !copies.some((item) => item.id === m.id),
      ),
    },
  };
  if (!copies.length) return <InlineSuggestions {...suggestions} primary={undefined} />;
  if (!fields.amount || +fields.amount <= 0 || reviewNotice("receipt", props.source))
    return <InlineSuggestions {...suggestions} />;
  if (!app)
    return (
      <InlineSuggestions
        {...suggestions}
        primary={
          <div className="w-full space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Choose an app to review this expense</p>
            {copies.map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant="ghost"
                className="w-full justify-start"
                onClick={() => choose(identify(item))}
              >
                <ReceiptText aria-hidden />
                <span className="truncate">{copyLabel(item, copies)}</span>
              </Button>
            ))}
          </div>
        }
      />
    );
  const copy = identify(app);
  const draft =
    props.state?.copy === copy && props.state.source === props.source
      ? props.state
      : { copy, source: props.source, fields, fromMemory: false };
  return (
    <Expense
      key={copy}
      {...props}
      suggestions={suggestions}
      app={app}
      draft={draft}
      appLabel={copyLabel(app, copies)}
      changeApp={copies.length > 1 ? () => choose("") : undefined}
    />
  );
}

function Expense({
  source,
  scope,
  app,
  appLabel,
  changeApp,
  suggestions,
  shortViewport,
  refocus,
  state,
  draft,
  update,
}: Props & { app: BrowserApp; draft: ReceiptDraft; appLabel: string; changeApp?: () => void }) {
  const { fields, fromMemory, outcome } = draft;
  const [editing, edit] = useState<Values>();
  const [checking, check] = useState(false);
  const [categories, showCategories] = useState<string[]>();
  const [warning, warn] = useState("");
  const lookup = useRef<AbortController | null>(null);
  const [approval, submit] = useState<ReturnType<typeof approveReceipt>>();
  const submitted = useRef(false);
  useEffect(() => () => lookup.current?.abort(), []);

  function category(value: string) {
    update({ ...draft, fields: { ...fields, category: value }, fromMemory: !!value });
    showCategories(undefined);
  }
  async function checkCategory() {
    const request = new AbortController();
    lookup.current?.abort();
    lookup.current = request;
    check(true);
    warn("");
    try {
      const data = await localSuggestions.inspect(
        scope.conversationId,
        source,
        false,
        request.signal,
        scope.projectId,
      );
      if (request.signal.aborted) return;
      // Never infer a preference from rank alone. Show only categories
      // whose subject appears in this draft, never the full memory.
      const subject = source.replace(/\u6253\u8f66(?!\u8d39)/g, "\u6253\u8f66\u8d39");
      const choices = [
        ...new Set(
          data.memories.flatMap((m) => {
            const hint = categoryHint(m.text, subject);
            return hint ? [hint] : [];
          }),
        ),
      ];
      if (choices.length === 1) category(choices[0]);
      else if (choices.length) showCategories(choices.slice(0, 5));
      else warn("No saved category matches this expense.");
    } catch {
      if (!request.signal.aborted) warn("Could not check saved categories.");
    } finally {
      if (!request.signal.aborted) check(false);
    }
  }
  const missing = targets.receipt.required.filter((key) => !fields[key]?.trim());
  const issue = invalidField("receipt", fields);
  const blocked = !!approval || checking;
  function save() {
    if (issue || blocked || submitted.current || document.hidden) return;
    submitted.current = true;
    // The Save button disappears on completion. Give the dialog a stable
    // return target so typing can resume when it closes.
    refocus?.();
    // A lost response is uncertain. Do not offer another save on return.
    update({ ...draft, outcome: {} });
    submit(
      approveReceipt(fields, (message) => {
        update({ ...draft, outcome: { message } });
        submit(undefined);
      }),
    );
  }
  const now = new Date();
  const relative =
    fields.date === taskDate("yesterday", now)
      ? "Yesterday"
      : fields.date === taskDate("today", now)
        ? "Today"
        : "";
  const taxi = /\u6253\u8f66|\u51fa\u79df\u8f66|\b(?:taxi|cab)\b/i.test(source);
  const primary = (
    <section aria-label="Expense" className="w-full min-w-0 space-y-2 text-sm">
      <div className="flex min-w-0 items-center gap-1.5 pr-12 text-xs text-muted-foreground">
        <ReceiptText aria-hidden className="size-3.5 shrink-0 text-primary" />
        <span className="shrink-0 font-medium text-foreground">{taxi ? "Taxi expense" : "Expense"}</span>
        <span aria-hidden>·</span>
        {changeApp && !outcome ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-auto min-w-0 shrink truncate p-0 underline underline-offset-2"
            title="Change app"
            aria-label={"Change app: " + appLabel}
            onClick={changeApp}
          >
            {appLabel}
          </Button>
        ) : (
          <span className="min-w-0 break-all">{appLabel}</span>
        )}
      </div>
      {outcome && !approval ? (
        <div className="flex flex-wrap items-center gap-2">
          <div role="status" className="flex min-w-0 flex-1 items-start gap-1.5 [overflow-wrap:anywhere]">
            {outcome.message ? (
              <Check className="mt-0.5 size-4 shrink-0 text-primary" />
            ) : (
              <CircleAlert className="size-4 shrink-0" />
            )}
            <span>
              {outcome.message ?? "Could not verify the save. Check the ledger before trying again."}
            </span>
          </div>
          {suggestions.onApp && (
            <Button type="button" size="xs" variant="outline" onClick={() => suggestions.onApp?.(app.id)}>
              View ledger
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
            <strong className="text-base font-semibold tabular-nums">
              {[fields.currency, fields.amount].filter(Boolean).join(" ")}
            </strong>
            {fields.merchant && <span className="min-w-0 font-medium">{fields.merchant}</span>}
            {fields.date && (
              <time dateTime={fields.date} className="text-xs text-muted-foreground">
                {relative && relative + " · "}
                {fields.date}
              </time>
            )}
          </div>
          {issue && (
            <p className="text-xs" role="status">
              {missing.length ? "Still needed · " + missing.join(", ") : issue}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {fields.category ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-auto min-h-7 max-w-full whitespace-normal [overflow-wrap:anywhere]"
                disabled={blocked}
                aria-label="Remove category"
                onClick={() => category("")}
              >
                {fromMemory && <Bookmark aria-hidden />} {fields.category}
                {fromMemory && <span className="text-muted-foreground">· From memory</span>} <X aria-hidden />
              </Button>
            ) : categories ? (
              <>
                <span className="text-xs">Choose a category</span>
                {categories.map((value) => (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    key={value}
                    onClick={() => category(value)}
                    className="h-auto min-h-7 max-w-full whitespace-normal [overflow-wrap:anywhere]"
                  >
                    {value}
                  </Button>
                ))}
              </>
            ) : (
              <Button
                type="button"
                size="xs"
                className="h-7 font-medium"
                variant="ghost"
                disabled={blocked}
                onClick={() => void checkCategory()}
              >
                <Bookmark aria-hidden />
                {checking ? "Checking…" : "Find saved category"}
              </Button>
            )}
            <div className="ml-auto flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant={issue ? "default" : "ghost"}
                disabled={blocked}
                onClick={() => edit(fields)}
              >
                <Pencil aria-hidden />
                {issue ? "Add details" : "Edit"}
              </Button>
              {!issue && (
                <Button
                  type="button"
                  size="sm"
                  disabled={blocked}
                  onClick={(event) => {
                    if (event.detail <= 1) save();
                  }}
                >
                  Save expense
                </Button>
              )}
            </div>
          </div>
          {warning && (
            <p role="status" className="text-xs text-muted-foreground">
              {warning}
            </p>
          )}
        </>
      )}
      {editing && (
        <Dialog
          open
          label="Edit expense"
          onClose={() => edit(undefined)}
          className="fixed inset-0 z-80 flex items-center justify-center p-3"
        >
          <DialogOverlay />
          <DialogContent className="max-h-full w-full max-w-sm space-y-4 overflow-y-auto rounded-2xl p-4 text-sm">
            <h2 className="text-base font-semibold">Edit expense</h2>
            <TaskFields step="receipt" fields={editing} setFields={edit} />
            <p className="text-xs text-muted-foreground">
              {invalidField("receipt", editing) ||
                "Changes apply to this expense only. Your message stays the same."}
            </p>
            <div className="flex justify-end gap-1">
              <Button type="button" size="sm" variant="ghost" onClick={() => edit(undefined)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!!invalidField("receipt", editing)}
                onClick={() => {
                  update({
                    ...draft,
                    fields: editing,
                    fromMemory: fromMemory && fields.category === editing.category,
                  });
                  showCategories(undefined);
                  warn("");
                  edit(undefined);
                }}
              >
                Apply changes
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {approval && <ReceiptSave app={app} approval={approval} />}
    </section>
  );
  // A small window can still open Tasks. Never interrupt an edit or a
  // pending handoff when the keyboard changes the available height.
  const compact = shortViewport && state !== draft && !editing && !checking && !categories && !warning;
  return (
    <InlineSuggestions
      {...suggestions}
      featured={!compact}
      primary={compact ? suggestions.primary : primary}
    />
  );
}
