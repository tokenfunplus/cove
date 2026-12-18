import { diagramFor, InteractiveDiagram } from "../studio/InteractiveDiagram";
import { visualTable } from "@/lib/chat/visual-table";
import { lazy, Suspense, useMemo, type ComponentProps } from "react";
import { cardBlock } from "@cove/api-contract";
import { parseRichReply } from "@/lib/chat/rich-reply";
import { splitReasoning } from "@/lib/chat/reasoning";
import { AnswerActions } from "./AnswerActions";
import { FollowUpChips } from "./FollowUpChips";
import { useHighlights } from "./ChatHighlights";
import { Postmark } from "./Postmark";
import { RichReply } from "./RichReply";
import { isLetterRequest, suggestFollowUps } from "./reply-suggestions";

const InteractiveTable = lazy(() =>
  import("../studio/InteractiveTable").then((m) => ({ default: m.InteractiveTable })),
);

type Props = ComponentProps<typeof AnswerActions> & {
  prompt?: string;
  visualReplies: boolean;
  onDraft?: (text: string) => void;
};

export function SavedReply({ prompt, visualReplies, onDraft, children, ...actions }: Props) {
  const highlights = useHighlights();
  const { conversationId, messageId, body } = actions.source;
  const canSuggest = !!onDraft;
  const display = useMemo(() => {
    if (!prompt || (!visualReplies && !canSuggest) || actions.copyMode === "app") return;
    if (actions.copyMode === "interactive" && cardBlock(body)) return;
    const { answer, reasoning } = splitReasoning(body);
    if (!answer.trim()) return;
    const rich =
      visualReplies && reasoning === undefined ? parseRichReply(answer, prompt) : undefined;
    return {
      rich,
      diagram:
        visualReplies && !rich && reasoning === undefined ? diagramFor(prompt, answer) : undefined,
      table:
        visualReplies && !rich && reasoning === undefined ? visualTable(answer, prompt) : undefined,
      letter:
        visualReplies &&
        !rich &&
        answer.length > 120 &&
        isLetterRequest(prompt) &&
        !answer.includes("\x60\x60\x60"),
      chips: !rich && canSuggest ? suggestFollowUps(prompt, answer) : [],
    };
  }, [body, prompt, visualReplies, canSuggest, actions.copyMode]);

  return (
    <>
      <AnswerActions {...actions}>
        {display?.table ? (
          <Suspense fallback={children}>
            <InteractiveTable key={messageId} data={display.table} source={actions.source}>
              {children}
            </InteractiveTable>
          </Suspense>
        ) : display?.rich ? (
          <RichReply
            parsed={display.rich}
            prompt={prompt}
            messageId={messageId}
            conversationId={conversationId}
            onDraft={onDraft}
            isSaved={highlights && ((text) => highlights.isSaved(messageId, text))}
            onSave={highlights && ((text) => highlights.toggle(messageId, text))}
          >
            {children}
          </RichReply>
        ) : (
          <>
            {display?.letter && (
              <Postmark className="pointer-events-none float-right mb-1 ml-4 w-[min(24%,110px)] text-success/85 select-none" />
            )}
            {children}
            {display?.diagram && <InteractiveDiagram key={messageId} spec={display.diagram} />}
          </>
        )}
      </AnswerActions>
      {display && !display.table && <FollowUpChips items={display.chips} onDraft={onDraft} />}
    </>
  );
}
