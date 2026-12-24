import { lazyPanel } from "@/components/ui/lazy-panel";
import { diagramFor } from "@/lib/chat/diagram";
import { visualTable } from "@/lib/chat/visual-table";
import { lazy, Suspense, useMemo, type ComponentProps } from "react";
import { cardBlock } from "@cove/api-contract";
import { richCandidate } from "@/lib/chat/rich-candidate";
import { useOptionalRenderer } from "@/hooks/chat/use-optional-renderer";
import { splitReasoning } from "@/lib/chat/reasoning";
import { AnswerActions } from "./AnswerActions";
import { FollowUpChips } from "./FollowUpChips";
import { useHighlights } from "./ChatHighlights";
import { Postmark } from "./Postmark";
import { messagesStyles } from "@/styles/messages";
import day from "@/assets/lighthouse-day.webp";
import night from "@/assets/lighthouse-night.webp";
import { isLetterRequest, suggestFollowUps } from "./reply-suggestions";

const InteractiveDiagram = lazyPanel(
  "interactive diagram",
  async () => (await import("../studio/InteractiveDiagram")).InteractiveDiagram,
);
const loadRichReply = () => import("./RichReply");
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
  const reply = useMemo(() => {
    if (!prompt || (!visualReplies && !canSuggest) || actions.copyMode === "app") return;
    if (actions.copyMode === "interactive" && cardBlock(body)) return;
    const { answer, reasoning } = splitReasoning(body);
    if (!answer.trim()) return;
    return { answer, reasoning };
  }, [body, prompt, visualReplies, canSuggest, actions.copyMode]);
  const renderer = useOptionalRenderer(
    !!(reply && visualReplies && reply.reasoning === undefined && richCandidate(reply.answer, prompt)),
    loadRichReply,
  );
  const RichReply = renderer?.RichReply;
  const display = useMemo(() => {
    if (!reply || !prompt) return;
    const { answer, reasoning } = reply;
    const rich = renderer?.parseRichReply(answer, prompt);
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
  }, [reply, prompt, visualReplies, canSuggest, renderer]);

  return (
    <>
      <AnswerActions {...actions}>
        {display?.table ? (
          <Suspense fallback={children}>
            <InteractiveTable key={messageId} data={display.table} source={actions.source}>
              {children}
            </InteractiveTable>
          </Suspense>
        ) : display?.rich && RichReply ? (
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
            {display?.letter && /^\s*#{1,2}\s/.test(reply?.answer ?? "") ? (
              <div data-letter-art aria-hidden="true" className={messagesStyles.letterArt}>
                <img className="w-full dark:hidden" src={day} alt="" width={1460} height={400} loading="lazy" />
                <img className="hidden w-full dark:block" src={night} alt="" width={1460} height={400} loading="lazy" />
              </div>
            ) : display?.letter && (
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
