import { useMemo, type ComponentProps } from "react";
import { cardBlock } from "@cove/api-contract";
import { parseRichReply } from "@/lib/chat/rich-reply";
import { splitReasoning } from "@/lib/chat/reasoning";
import { AnswerActions } from "./AnswerActions";
import { FollowUpChips } from "./FollowUpChips";
import { useHighlights } from "./ChatHighlights";
import { Postmark } from "./Postmark";
import { RichReply } from "./RichReply";
import { isLetterRequest, suggestFollowUps } from "./reply-suggestions";

type Props = ComponentProps<typeof AnswerActions> & {
  prompt?: string;
  visualReplies: boolean;
  onDraft?: (text: string) => void;
};

export function SavedReply({
  prompt,
  visualReplies,
  onDraft,
  children,
  ...actions
}: Props) {
  const highlights = useHighlights();
  const { conversationId, messageId, body } = actions.source;
  const canSuggest = !!onDraft;
  const display = useMemo(() => {
    if (!prompt || (!visualReplies && !canSuggest) || actions.copyMode === "app") return;
    if (actions.copyMode === "interactive" && cardBlock(body)) return;
    const { answer, reasoning } = splitReasoning(body);
    if (!answer.trim()) return;
    const rich = visualReplies && reasoning === undefined
      ? parseRichReply(answer, prompt)
      : undefined;
    return {
      rich,
      letter: visualReplies && !rich && answer.length > 120 && isLetterRequest(prompt)
        && !answer.includes("\x60\x60\x60"),
      chips: !rich && canSuggest ? suggestFollowUps(prompt, answer) : [],
    };
  }, [body, prompt, visualReplies, canSuggest, actions.copyMode]);

  return (
    <>
      <AnswerActions {...actions}>
        {display?.rich ? (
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
            {display?.letter && <Postmark className="pointer-events-none float-right mb-1 ml-4 w-[min(24%,110px)] text-success/85 select-none" />}
            {children}
          </>
        )}
      </AnswerActions>
      {display && <FollowUpChips items={display.chips} onDraft={onDraft} />}
    </>
  );
}
