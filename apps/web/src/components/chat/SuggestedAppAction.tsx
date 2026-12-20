import { lazy, Suspense, useContext, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { SuggestionLight } from "./SuggestionLight";
import { ArrowUpRight, Send } from "lucide-react";
import type { BrowserApp } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useAppDraftScope, useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { useAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import { useAppSuggestions } from "@/api/hooks/useAppSuggestions";
import { answerToolsCopy as copy } from "@/messages/answer-tools";
import type { AppSuggestionInput } from "@/lib/chat/app-suggestions";
import { useWorkspaceActive } from "@/lib/workspace-active";

import { useSuggestionPreferences } from "@/lib/suggestion-preferences";
import { ExpenseFeedback } from "../tasks/TaskEntry";
import { acceptsReceipt } from "../tasks/task-apps";
import type { ReceiptDraft } from "../tasks/ReceiptSuggestion";
const ReceiptSuggestion = lazy(() => import("../tasks/ReceiptSuggestion"));

interface Props {
  messageId: string;
  input: AppSuggestionInput;
}

export function SuggestedAppAction(props: Props) {
  const enabled = useAppSuggestionsPreference();
  const cache = useContext(QueryClientContext);
  const workspace = useAppWorkspace();
  const bind = useAppDraftScope();
  const active = useWorkspaceActive();
  if (!enabled || !active || !cache || !workspace || workspace.panel || !bind) return null;
  return (
    <MatchingPanels
      key={props.messageId}
      {...props}
      open={(app, source) => {
        workspace.open(
          bind(),
          app.id,
          false,
          source && { instanceId: app.id, releaseId: app.releaseId, source },
        );
      }}
    />
  );
}

function MatchingPanels({
  messageId,
  input,
  open,
}: Props & {
  open: (app: BrowserApp, source?: AppSuggestionInput["source"]) => void;
}) {
  const { choices: candidates, select, notice, installed } = useAppSuggestions(messageId, input, open);
  const { automatic } = useSuggestionPreferences();
  const feedback = useContext(ExpenseFeedback);
  const [review, update] = useState<ReceiptDraft>();
  const [dismissed, dismiss] = useState(false);
  const expense = automatic && input.expense && installed.some(acceptsReceipt) ? input.expense : undefined;
  if (expense && (dismissed || (!review && feedback?.current === input.instruction))) return null;
  const status = notice && (
    <span role="status" className="text-xs text-muted-foreground">
      {notice}
    </span>
  );
  if (!candidates.length && !expense) return status || null;
  const choices = candidates
    .filter(({ app }) => !expense || !acceptsReceipt(app))
    .map(({ app, source }) => {
      const duplicate = candidates.some((other) => other.app.id !== app.id && other.app.name === app.name);
      const displayName = duplicate ? `${app.name} · ${app.id.slice(-6)}` : app.name;
      return {
        app,
        source,
        label: source ? copy.sendToApp(displayName) : copy.openApp(displayName),
        description: source
          ? copy.sendAppDescription(displayName, source.origin)
          : copy.openAppDescription(displayName),
      };
    });
  const bulb = <SuggestionLight />;
  const single = !expense && choices.length === 1 ? choices[0] : undefined;
  const title = expense ? "Review expense" : copy.chooseApp;
  return (
    <>
      {single ? (
        <Tooltip content={single.description}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-app-suggestion="single"
            className="min-w-0 shrink font-medium text-muted-foreground"
            onClick={() => void select(single)}
          >
            {bulb}
            <span className="truncate">{single.label}</span>
          </Button>
        </Tooltip>
      ) : (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              data-app-suggestion="multiple"
              aria-label={title}
              title={title}
            >
              <SuggestionLight active={!!expense} />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align={expense ? "center" : "end"}
            aria-label={title}
            className={expense ? "z-70 w-[min(400px,calc(100vw-28px))] rounded-2xl p-2" : "w-56 p-1"}
            onInteractOutside={(event) => {
              if (event.target instanceof Element && event.target.closest("[data-slot=dialog-portal]"))
                event.preventDefault();
            }}
          >
            {expense ? (
              <Suspense fallback={<span className="text-xs">Checking expense…</span>}>
                <ReceiptSuggestion
                  scope={expense}
                  submittedAt={expense.submittedAt}
                  source={input.instruction}
                  state={review}
                  update={(draft) => {
                    if (feedback && draft.outcome) feedback.current = input.instruction;
                    update(draft);
                  }}
                  suggestions={{
                    data: { matches: [], memory_count: 0, proposals: [] },
                    proposals: [],
                    onDismiss: () => {
                      if (feedback) feedback.current = input.instruction;
                      dismiss(true);
                    },
                    onSkill: () => {},
                    onApp: (id) => {
                      const app = installed.find((a) => a.id === id);
                      if (app) void select({ app, source: undefined });
                    },
                  }}
                />
              </Suspense>
            ) : (
              <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{copy.chooseApp}</p>
            )}
            {choices.map((choice) => {
              const Icon = choice.source ? Send : ArrowUpRight;
              return (
                <Button
                  key={choice.app.id}
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-auto min-h-8 w-full justify-start gap-2 whitespace-normal rounded-lg px-2 py-1.5 text-left font-medium"
                  title={choice.description}
                  aria-description={choice.description}
                  onClick={() => void select(choice)}
                >
                  <Icon aria-hidden="true" className="text-muted-foreground" />
                  <span className="min-w-0 wrap-anywhere">{choice.label}</span>
                </Button>
              );
            })}
          </PopoverContent>
        </Popover>
      )}
      {status}
    </>
  );
}
