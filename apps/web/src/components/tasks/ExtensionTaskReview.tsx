import { useEffect, useState } from "react";
import { lazyPanel } from "@/components/ui/lazy-panel";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { useWorkspaceActive } from "@/lib/workspace-active";

const TaskDialog = lazyPanel(
  "Local tasks",
  async () => (await import("./TaskDialog")).default,
  props => props.close(),
);

type Props = {
  workspace: Pick<
    ChatWorkspace,
    | "extensionTask"
    | "setExtensionTask"
    | "selectedId"
    | "conversationView"
    | "isLoadingConversation"
    | "conversationError"
    | "projectPage"
    | "attachmentDraft"
    | "setFeedback"
  >;
  append?: (text: string) => void;
};

// Keep the handoff separate from the composer, which may still be showing
// model setup. Page text starts as editable input, never a skill or action.
export function ExtensionTaskReview({ workspace, append }: Props) {
  const active = useWorkspaceActive();
  const { extensionTask: task, setExtensionTask, conversationView: view, setFeedback } = workspace;
  const [history] = useState(() => new Map<string, number>());
  const unavailable =
    !active ||
    !!workspace.projectPage ||
    task?.conversationId !== workspace.selectedId ||
    !!workspace.conversationError ||
    (!workspace.isLoadingConversation &&
      (!view || view.id !== task?.conversationId || view.archived || view.kind !== "browser"));
  useEffect(() => {
    if (task && unavailable) {
      setExtensionTask(undefined);
      setFeedback("Open the task again from Ask Cove in Chrome.");
    }
  }, [task, unavailable, setExtensionTask, setFeedback]);

  if (!task || unavailable || workspace.isLoadingConversation || !view || !append) return null;
  return (
    <TaskDialog
      scope={{ conversationId: view.id, projectId: view.project_id }}
      source={task.text}
      selected
      initialSteps={["draft"]}
      quick={false}
      attachments={workspace.attachmentDraft}
      append={append}
      close={() => setExtensionTask(undefined)}
      history={history}
    />
  );
}
