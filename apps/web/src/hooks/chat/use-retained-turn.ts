import { createContext, useContext, useLayoutEffect } from "react";

// A virtual row with an unsaved interaction must stay mounted even if its
// controls lose focus. The owner returns a release function for this editor.
export const RetainTurn = createContext<(() => () => void) | undefined>(undefined);

export function useRetainedTurn(active: boolean) {
  const retain = useContext(RetainTurn);
  useLayoutEffect(() => {
    if (active) return retain?.();
  }, [active, retain]);
}
