import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Destination } from "./task-capabilities";

type TaskSource = { text: string; step?: Destination; submittedAt?: string; messageId?: string };
type Handled = { draft: string } | { messageId: string };

// A composer review belongs to the next matching answer only. Once the
// answer arrives, keep its ID instead of retaining the text of the draft.
export const TaskSourceContext = createContext<
  | {
      source?: TaskSource;
      set: (source?: TaskSource) => void;
      last?: Handled;
      handled: (value: Handled) => void;
    }
  | undefined
>(undefined);

export function TaskSelection({ children, scope }: { children: ReactNode; scope: string }) {
  const [choice, select] = useState<{ scope: string; source: TaskSource }>();
  const [feedback, mark] = useState<{ scope: string; value: Handled }>();
  useEffect(() => {
    select(undefined);
    mark(undefined);
  }, [scope]);
  const context = useMemo(
    () => ({
      source: choice?.scope === scope ? choice.source : undefined,
      set: (source?: TaskSource) => select(source ? { scope, source } : undefined),
      last: feedback?.scope === scope ? feedback.value : undefined,
      handled: (value: Handled) => mark({ scope, value }),
    }),
    [choice, feedback, scope],
  );
  return <TaskSourceContext value={context}>{children}</TaskSourceContext>;
}

export function SelectionTaskButton({ text, disabled }: { text: string; disabled: boolean }) {
  const selection = useContext(TaskSourceContext);
  return (
    selection && (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => selection.set({ text })}
      >
        <Workflow aria-hidden="true" />
        Tasks
      </Button>
    )
  );
}
