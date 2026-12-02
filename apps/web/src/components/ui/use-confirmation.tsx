import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { ConfirmationDialog } from "./ConfirmationDialog";

type Prompt = Pick<ComponentProps<typeof ConfirmationDialog>, "title" | "description" | "confirmLabel" | "destructive">;

export function useConfirmation() {
  const [prompt, setPrompt] = useState<Prompt>();
  const pending = useRef<((approved: boolean) => void) | undefined>(undefined);
  const settle = useCallback((approved: boolean) => {
    pending.current?.(approved);
    pending.current = undefined;
    setPrompt(undefined);
  }, []);
  const cancel = useCallback(() => settle(false), [settle]);
  useEffect(() => () => {
    pending.current?.(false);
    pending.current = undefined;
  }, []);
  const ask = useCallback((options: Prompt) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      pending.current = resolve;
      setPrompt(options);
    });
  }, []);
  const dialog = prompt && <ConfirmationDialog open {...prompt} onCancel={cancel} onConfirm={() => settle(true)} />;
  return { ask, cancel, dialog };
}
