import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";

export const writingActions = [
  ["Translate", "Translate the following text into English."],
  ["Explain", "Explain the following in plain language."],
  ["Polish", "Polish the following text while keeping my meaning and tone."],
] as const;

export function DraftActions({
  draft,
  attachments,
  change,
  disabled,
}: {
  draft: string;
  attachments?: AttachmentDraft;
  change: (value: string) => void;
  disabled: boolean;
}) {
  const actions = attachments?.attachments.length
    ? attachments.hasImage
      ? [
          ["Describe image", "Describe the attached image."],
          [
            "Extract text",
            "Transcribe the visible text in the attached image.",
          ],
        ]
      : [
          [
            "Summarize",
            "Summarize the attached material and list the next steps.",
          ],
          [
            "Find key facts",
            "List the key facts and cite their original sections.",
          ],
        ]
    : writingActions;
  const [inserted, setInserted] = useState("");
  const prefix = inserted && draft.startsWith(inserted) ? inserted : "";
  if (disabled || (attachments?.attachments.length === 1 && attachments.attachments[0]?.selection) || (!attachments?.attachments.length && !draft.trim()))
    return null;
  return (
    <div
      className="flex flex-wrap gap-1 px-1 pb-1"
      role="group"
      aria-label="Draft shortcuts"
    >
      {actions.map(([label, instruction]) => {
        const next = instruction + "\n\n";
        return (
          <Button
            type="button"
            key={label}
            size="xs"
            variant="ghost"
            aria-pressed={prefix === next}
            className="text-xs text-muted-foreground aria-pressed:bg-accent aria-pressed:text-primary"
            onClick={() => {
              const replacement = prefix === next ? "" : next;
              setInserted(replacement);
              change(replacement + draft.slice(prefix.length));
            }}
          >
            {label}
          </Button>
        );
      })}
    </div>
  );
}
