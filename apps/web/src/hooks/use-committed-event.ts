import { useCallback, useLayoutEffect, useRef } from "react";

// Stable identity for event handlers passed to memoized history rows. Only
// committed renders can change the destination of an action.
export function useCommittedEvent<A extends unknown[], R>(fn: (...args: A) => R) {
  const current = useRef(fn);
  useLayoutEffect(() => {
    current.current = fn;
  });
  return useCallback((...args: A) => current.current(...args), []);
}
