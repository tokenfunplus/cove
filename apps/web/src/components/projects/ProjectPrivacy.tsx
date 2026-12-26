import type { Project } from "@cove/api-contract";
import { useUpdateProjectPolicy } from "@/api/hooks/useProjectPolicy";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirmation } from "@/components/ui/use-confirmation";

export function ProjectPrivacy({ project, busy, compact }: {
  project: Project;
  busy?: boolean;
  compact?: boolean;
}) {
  const { ask, dialog } = useConfirmation();
  const update = useUpdateProjectPolicy(project.id);
  async function change(local: boolean) {
    if (!local && !(await ask({
      title: "Allow remote chat models for this project?",
      description: "Future chats can send history and shared project context to approved providers. Remote destinations require review. Web search can be enabled again.",
      confirmLabel: "Allow remote models",
      focusCancel: true,
    }))) return;
    update.mutate(local);
  }
  return (
    <>
      {dialog}
      <label className="inline-flex items-center gap-2 text-xs font-medium">
        <Checkbox
          checked={!!project.local_only}
          disabled={busy || update.isPending}
          aria-label="Only on this Mac for this project"
          onCheckedChange={checked => void change(checked === true)}
        />
        {compact ? "Local chat only" : "Only on this Mac"}
      </label>
      {update.isError && <span role="alert" className="text-xs text-destructive">Could not confirm the project policy. Check the current setting.</span>}
    </>
  );
}
