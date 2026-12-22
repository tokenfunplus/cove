import { type ComposerDraft, readDraft } from "@/hooks/chat/use-composer-draft";
import type { AppReference } from "@cove/api-contract";
import { useCallback, useLayoutEffect, useRef } from "react";

export function useAppDraftTarget(input: {
  id: string;
  draft: string | ComposerDraft;
  busy: boolean;
  change: (value: string) => void;
  addContext?: (reference: AppReference) => Promise<void>;
}) {
  const live = useRef<typeof input | null>(null);
  useLayoutEffect(() => {
    live.current = { ...input };
    return () => {
      live.current = null;
    };
  });
  return useCallback(() => {
    const target = live.current?.id;
    return (text: string, reference?: AppReference) => {
      const current = live.current;
      if (!current || current.id !== target)
        throw new Error(
          "The destination changed. Reopen the app from this chat to add a reference.",
        );
      if (current.busy)
        throw new Error("This chat is busy. Wait before adding App context.");
      if (reference) {
        if (!current.addContext)
          throw new Error("This chat cannot attach App context.");
        return current.addContext(reference);
      }
      const body = readDraft(current.draft);
      const next = body ? body + "\n\n" + text : text;
      if (typeof current.draft === "string") current.draft = next;
      current.change(next);
    };
  }, []);
}
