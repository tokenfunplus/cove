import { MessageCircle, MessagesSquare, SquarePen } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { useWorkspaceViews } from "@/hooks/workspace/use-workspace-views";
import { workspaceStyles } from "@/styles/workspace";

const views = [
  { id: "chat", label: "Chat", icon: MessageCircle },
  { id: "workbench", label: "Workbench", icon: SquarePen },
  { id: "debate", label: "Debate", icon: MessagesSquare },
] as const;

export function WorkspaceViews({ views: state }: { views: ReturnType<typeof useWorkspaceViews> }) {
  return (
    <div role="group" aria-label="Workspace view" className={workspaceStyles.viewSwitcher}>
      {views.map(({ id, label, icon: Icon }) => {
        const current = state.view === id;
        const title = id === "debate" && !current
          ? state.resumeTitle ? `Return to debate: ${state.resumeTitle}` : "New debate"
          : label;
        return (
          <Button
            key={id}
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={current}
            title={title}
            className={workspaceStyles.viewButton}
            disabled={state.disabled || (id === "debate" && state.disableDebate) ||
              (id === "workbench" && state.disableWorkbench)}
            onClick={() => state.select(id)}
          >
            <Icon aria-hidden="true" />
            {label}
          </Button>
        );
      })}
    </div>
  );
}
