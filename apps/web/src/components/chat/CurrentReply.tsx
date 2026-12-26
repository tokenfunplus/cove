import { Disclosure, DisclosureTrigger, DisclosureContent } from "@/components/ui/disclosure";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { getAttachmentSnapshot } from "@/api/generations";
import type { AppReference, GenerationBatch } from "@cove/api-contract";
import { replyFilename, replyPurpose, type LiveSelection } from "@/hooks/chat/use-attachment-draft";

// Only direct requests to repeat the selection qualify. Questions about
// substitutions, quantities or instructions still use the ordinary answer.
export function asksForSelection(question: string) {
  const query = question
    .trim()
    .toLowerCase()
    .replace(/[?!.\u3002\uff1f\uff01]+$/u, "");
  if (!query || query.length > 120) return false;
  if (
    /^what did (?:i|we) (?:finally )?(?:choose|pick|select)$/u.test(query) ||
    /^what(?:'s| is| was) (?:on )?(?:my |our |the )?(?:final |current )?(?:choice|selection|menu)$/u.test(
      query,
    ) ||
    /^which (?:items|dishes) did (?:we|i) (?:pick|choose|select)$/u.test(query)
  )
    return true;
  const request = query
    .replace(
      /[\uff1f?\uff0c,\u3002]?(?:\u8bf7)?\u53ea(?:\u56de\u590d|\u5217\u51fa|\u8bf4|\u544a\u8bc9\u6211)(?:[\u4e00\u4e24\u4e8c\u4e09\u56db]\u4e2a)?(?:\u4e2d\u6587)?\u83dc\u540d$/u,
      "",
    )
    .replace(
      /^(?:\u6211|\u6211\u4eec)?(?:\u521a\u624d|\u521a\u521a)?(?:\u6362\u4e86|\u8c03\u4e86|\u8c03\u8fc7|\u6539\u4e86|\u8c03\u6574\u4e86)(?:\u4e00\u684c|\u53e3\u5473)[\uff0c,]/u,
      "",
    )
    .replace(
      /^(?:\u6211\u4eec?)?(?:\u73b0\u5728|\u521a\u624d|\u521a\u521a|\u6700\u540e|\u6700\u7ec8|\u4eca\u665a|\u4eca\u5929|\u8fd9\u6b21|\u8fd9\u987f|\u5df2\u7ecf|\u5230\u5e95|\u786e\u8ba4|\u51b3\u5b9a){0,3}/u,
      "",
    );
  return /^(?:(?:\u9009|\u9009\u5b9a|\u6311|\u8981\u5403|\u5403|\u70b9|\u5b9a)(?:\u4e86|\u7684\u662f|\u7684)?|(?:\u7684)?\u83dc\u5355(?:\u4e0a|\u91cc)?(?:\u6709|\u662f)?)(?:\u4ec0\u4e48\u83dc?|\u54ea\u4e9b\u83dc|\u54ea[\u51e0\u4e00\u4e24\u4e8c\u4e09\u56db]\u9053\u83dc)$/u.test(
    request,
  );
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
