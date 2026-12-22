import { ArrowUpRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { chatStyles } from "@/styles/chat";

export type FollowUp = {
  label: string;
  prompt: string;
  draft?: { en: string; zh: string };
  icon: LucideIcon;
};

export function FollowUpChips({
  items,
  onDraft,
}: {
  items: readonly FollowUp[];
  onDraft?: (prompt: string) => void;
}) {
  if (!onDraft || !items.length) return null;
  return (
    <div role="group" aria-label="Suggested follow-ups" className={chatStyles.followUps}>
      {items.map(({ icon: Icon, label, prompt }) => (
        <Tooltip key={label} content={prompt} suppressRestoredFocus>
          <Button
            variant="outline"
            size="sm"
            type="button"
            className={chatStyles.followUp}
            onClick={() => onDraft(prompt)}
          >
            <Icon aria-hidden="true" className="size-3.5" />
            {label}
            <ArrowUpRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </Button>
        </Tooltip>
      ))}
    </div>
  );
}
