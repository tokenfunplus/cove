import { Disclosure, DisclosureTrigger, DisclosureContent } from "@/components/ui/disclosure";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { getAttachmentSnapshot } from "@/api/generations";
import type { AppReference, GenerationBatch } from "@cove/api-contract";
import { replyFilename, replyPurpose, type LiveSelection } from "@/hooks/chat/use-attachment-draft";

// A direct request to repeat the current selection can quote its exact label.
// Other follow-ups keep the model response in the foreground.
export function asksForSelection(question: string) {
  const query = question.trim().toLowerCase().replace(/[?!.\u3002\uff1f\uff01]+$/u, "");
  if (!query || query.length > 120) return false;
  return /^(?:what did (?:i|we) (?:finally )?(?:choose|pick|select)|what(?:'s| is| was) (?:my |our |the )?(?:final |current )?(?:choice|selection)|which items did (?:we|i) (?:pick|choose|select))$/u.test(query) ||
    /^(?:\u6211\u4eec?)?(?:\u73b0\u5728|\u521a\u624d|\u6700\u540e|\u6700\u7ec8)?(?:\u9009\u62e9?|\u9009\u5b9a|\u6311)(?:\u4e86|\u7684\u662f|\u7684)?(?:\u4ec0\u4e48|\u54ea\u4e9b|\u54ea[\u51e0\u4e00\u4e24\u4e8c\u4e09\u56db][\p{L}]{1,4})$/u.test(query);
}

type Saved = { recall?: boolean; batchId: string; documentId: string; reference: AppReference };

// Associate a frozen follow-up with its immediately preceding single answer.
// Keep this local display separate from the original verified provider output.
export function savedSelections(batches: GenerationBatch[], turnByKey?: ReadonlyMap<string, number>) {
  const result = new Map<string, Saved>();
  let recall: Saved | undefined;
  batches.forEach((batch, index) => {
    const prior = batches[index - 1];
    // Loaded history blocks can have gaps. Never cross one to relabel an answer.
    const position = turnByKey?.get(batch.user_message_id ?? "");
    const previous = !turnByKey || (position !== undefined &&
      turnByKey.get(prior?.user_message_id ?? "") === position - 1) ? prior : undefined;
    const doc = batch.attachments?.find((item) => item.name === replyFilename && item.app_context);
    if (
      !previous ||
      previous.conversation_id !== batch.conversation_id ||
      previous.context_skipped ||
      previous.targets.length !== 1 ||
      batch.attachments?.length
    )
      recall = undefined;
    if (doc?.app_context) {
      const source = { batchId: batch.id, documentId: doc.id, reference: doc.app_context };
      if (
        previous &&
        previous.conversation_id === batch.conversation_id &&
        previous.targets.length === 1 &&
        !previous.context_skipped
      )
        result.set(previous.id, source);
      if (batch.attachments?.length === 1) recall = { ...source, recall: true };
    }
    if (
      recall &&
      batch.targets.length === 1 &&
      !batch.web_search &&
      !batch.context_skipped &&
      asksForSelection(batch.submitted_prompt ?? "")
    )
      result.set(batch.id, recall);
    else recall = undefined;
  });
  return result;
}

function Summary({ name, text, children }: { name: string; text: string; children: ReactNode }) {
  return (
    <>
      <div className="chat-live-summary" aria-live="polite" aria-atomic="true">
        <strong>{name}</strong>
        <p>{text}</p>
      </div>
      <Disclosure className="chat-original">
        <DisclosureTrigger>Original model response</DisclosureTrigger>
        <DisclosureContent>{children}</DisclosureContent>
      </Disclosure>
    </>
  );
}

function SavedSummary({ source, answer, children }: { source: Saved; answer?: string; children: ReactNode }) {
  const { batchId, documentId, reference } = source;
  const query = useQuery({
    queryKey: ["app-reference", batchId, documentId],
    enabled: !reference.result?.text && !reference.result?.items?.length,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const doc = await getAttachmentSnapshot(batchId, documentId, signal);
      const app = doc.app_context;
      if (!app || app.instance !== reference.instance || app.release !== reference.release)
        throw new Error("App reference unavailable");
      return app;
    },
  });
  const record = query.data ?? reference;
  if (record.description !== replyPurpose || record.guide || record.fields?.length) return children;
  const result = record.result;
  const choice = result?.items?.[0];
  const text = result?.text ?? choice?.content;
  // Quote an attributed, local record when a model paraphrases an exact name.
  // Keep the provider's unmodified answer and verification behind the disclosure.
  if (source.recall) {
    if (
      !choice?.label ||
      !text?.includes(choice.label) ||
      text.length > 1024 ||
      answer?.trim() === choice.label
    )
      return children;
    return (
      <Summary name={reference.name + " · Saved selection"} text={choice.label}>
        {children}
      </Summary>
    );
  }
  return text && text.length <= 1024 ? (
    <Summary name={reference.name} text={text}>
      {children}
    </Summary>
  ) : (
    children
  );
}

export function CurrentReply({
  live,
  saved,
  answer,
  children,
}: {
  answer?: string;
  live?: LiveSelection;
  saved?: Saved;
  children: ReactNode;
}) {
  if (live)
    return (
      <Summary name={live.name} text={live.text}>
        {children}
      </Summary>
    );
  if (saved)
    return (
      <SavedSummary source={saved} answer={answer}>
        {children}
      </SavedSummary>
    );
  return children;
}
