import { answerToolsCopy as toolCopy } from "@/messages/answer-tools";
import { answerToolsStyles as styles } from "@/styles/answer-tools";
import { workbenchDiff } from "@/lib/chat/workbench";

export function DraftDiff({ before, after }: { before: string; after: string }) {
  if (before === after) return <p className={styles.hint}>{toolCopy.noChanges}</p>;
  return (
    <div
      aria-label={toolCopy.draftDifferences}
      className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed"
    >
      {workbenchDiff(before, after).map((line, index) => (
        <div
          key={index}
          className={
            line.kind === "added"
              ? "bg-primary/10 text-primary"
              : line.kind === "removed"
                ? "bg-destructive/10 text-destructive line-through"
                : "text-muted-foreground"
          }
        >
          <span className="select-none" aria-hidden="true">
            {line.kind === "added" ? "+ " : line.kind === "removed" ? "− " : "  "}
          </span>
          {line.text || " "}
        </div>
      ))}
    </div>
  );
}
