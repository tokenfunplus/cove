import { useLayoutEffect, useRef, useState } from "react";
import { generateForApp } from "@/components/browserapps/browser-app-model";
import type { MealEditor } from "@/components/browserapps/AppWorkspaceContext";
import { useConfirmation } from "@/components/ui/use-confirmation";
import { Button } from "@/components/ui/button";
import { mealEditPrompt, proposedMealEdit } from "./meal-command";

// Mounted for one draft, destination and selection revision only.
export function MealEditSuggestion({ editor, summary, request, localOnly, onApplied }: {
  editor: MealEditor;
  summary: string;
  request: string;
  localOnly: boolean;
  onApplied: () => void;
}) {
  const { ask, dialog } = useConfirmation();
  const job = useRef<AbortController | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [proposal, setProposal] = useState("");
  const [error, setError] = useState("");
  useLayoutEffect(() => () => job.current?.abort(), []);
  async function interpret() {
    if (job.current || document.hidden) return;
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    setWaiting(true);
    setError("");
    try {
      const raw = await generateForApp({
        app: editor.app, method: localOnly ? "ai.generateLocal" : "ai.generate",
        params: { prompt: mealEditPrompt(summary, request) },
        isCurrent: () => !signal.aborted && !document.hidden,
        ask: options => ask(options, signal),
        reportError: message => { if (!signal.aborted) setError(message); },
        signal,
      });
      if (signal.aborted) return;
      const command = proposedMealEdit(raw, summary, request);
      if (command) setProposal(command);
      else setError("No clear edit found. Try a dish name or serving count.");
    } catch (reason) {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : "No edit available.");
    } finally {
      if (!signal.aborted) {
        job.current = null;
        setWaiting(false);
      }
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {dialog}
      {proposal ? <>
        <span role="status">{proposal}</span>
        <Button type="button" size="xs" onClick={() => {
          if (editor.submit(proposal)) onApplied();
          else setError("Check the active menu before editing.");
        }}>Apply in {editor.name}</Button>
        <Button type="button" size="xs" variant="ghost" onClick={() => setProposal("")}>Dismiss</Button>
      </> : (
        <Button type="button" size="xs" variant="outline" disabled={waiting} onClick={interpret}>
          {waiting ? "Reading request…" : "Draft menu change with AI"}
        </Button>
      )}
      {error && <span role="status">{error}</span>}
    </div>
  );
}
