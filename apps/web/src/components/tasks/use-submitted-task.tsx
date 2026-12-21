import { lazy, Suspense, useContext, useEffect, useMemo, useState } from "react";
import type { BrowserApp } from "@/api/browser-apps";
import { requestedAppName, type AppSuggestionInput } from "@/lib/chat/app-suggestions";
import { Button } from "@/components/ui/button";
import { TaskSourceContext } from "./TaskSelection";
import { inlineIntent, labels, proposedRecipe, suggestPlan } from "./plan";
import { acceptsTask, isDestination } from "./task-capabilities";
import { receiptFields, reviewNotice } from "./fields";
import type { ReceiptDraft } from "./ReceiptSuggestion";

const ReceiptSuggestion = lazy(() => import("./ReceiptSuggestion"));

// Reuse the composer planner on the submitted instruction alone. Never
// derive structured fields from a generated answer or a pasted passage.
function submittedIntent(text: string) {
  if (requestedAppName(text)) return {};
  const steps = suggestPlan(text, false, false);
  const first = steps[0];
  if (inlineIntent(text, false, first) !== "show" || proposedRecipe(text)) return { quiet: true };
  return { step: steps.length === 1 && isDestination(first) ? first : undefined };
}

export function useSubmittedTask(
  messageId: string,
  input: AppSuggestionInput,
  installed: BrowserApp[],
  automatic: boolean,
  open: (app: BrowserApp) => void,
) {
  const selection = useContext(TaskSourceContext);
  const [review, update] = useState<ReceiptDraft>();
  const [dismissed, dismiss] = useState(false);
  const { submitted, instruction: text } = input;
  const { step, quiet } = useMemo(
    () => (submitted && automatic ? submittedIntent(text) : {}),
    [submitted, automatic, text],
  );
  const last = selection?.last;
  const fromDraft = !!step && last && "draft" in last && last.draft === text;
  useEffect(() => {
    if (fromDraft) selection?.handled({ messageId });
  }, [fromDraft, messageId, selection]);
  const handled = fromDraft || (last && "messageId" in last && last.messageId === messageId);
  const hidden = quiet || dismissed || (!review && handled);
  if (!step || !submitted || !installed.some((app) => acceptsTask(app, step))) return { step, hidden };

  // Most actions use the same editable task dialog. An unambiguous expense
  // also has a compact editor, preserving the selected copy across opens.
  const compact = step === "receipt" && !reviewNotice(step, text) && Number(receiptFields(text).amount) > 0;
  if (!compact) {
    if (!selection) return { step, hidden };
    const title = labels[step];
    const start = () => selection.set({ text, step, submittedAt: submitted.submittedAt, messageId });
    return {
      step,
      hidden,
      title,
      start,
      content: (
        <Button type="button" variant="ghost" size="sm" className="w-full justify-start" onClick={start}>
          {title}
        </Button>
      ),
    };
  }
  return {
    step,
    hidden,
    title: "Review expense",
    content: (
      <Suspense fallback={<span className="text-xs">Checking expense…</span>}>
        <ReceiptSuggestion
          scope={submitted}
          submittedAt={submitted.submittedAt}
          source={text}
          state={review}
          update={(draft) => {
            if (draft.outcome) selection?.handled({ messageId });
            update(draft);
          }}
          suggestions={{
            data: { matches: [], memory_count: 0, proposals: [] },
            proposals: [],
            onDismiss: () => {
              selection?.handled({ messageId });
              dismiss(true);
            },
            onSkill: () => {},
            onApp: (id) => {
              const app = installed.find((a) => a.id === id);
              if (app) open(app);
            },
          }}
        />
      </Suspense>
    ),
  };
}
