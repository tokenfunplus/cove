import { chatStyles } from "@/styles/chat";
import { Button } from "@/components/ui/button";
import { type ApplicationCopy } from "@/messages";
import { Square } from "lucide-react";

export function StopGenerationButton({
  onClick,
  copy,
}: {
  onClick: () => void;
  copy: ApplicationCopy;
}) {
  return (
    <Button
      variant="ghost"
      aria-label={copy.stopGeneration}
      className={chatStyles.generationStop}
      onClick={onClick}
      title={copy.stopGeneration}
      type="button"
    >
      <Square
        aria-hidden="true"
        fill="currentColor"
        size={12}
        strokeWidth={0}
      />
      <span className={chatStyles.generationStop_label}>
        {copy.stopGeneration}
      </span>
    </Button>
  );
}
