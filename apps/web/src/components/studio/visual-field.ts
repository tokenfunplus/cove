import { createContext, useContext, useState, type Dispatch, type SetStateAction } from "react";

// Markdown readers use the local hook. Inside a board, edits participate in
// snapshots, undo, version switches and full-screen navigation.
export const VisualFields = createContext<{
  values?: Record<string, unknown>;
  set: (key: string, value: unknown) => void;
  clear: () => void;
} | null>(null);

export function useVisualField<T>(
  key: string,
  initial: T | (() => T),
): [T, Dispatch<SetStateAction<T>>] {
  const context = useContext(VisualFields);
  const [local, setLocal] = useState(initial);
  if (!context) return [local, setLocal];
  const value = (context.values?.[key] ?? local) as T;
  return [
    value,
    (next) =>
      context.set(key, typeof next === "function" ? (next as (current: T) => T)(value) : next),
  ];
}
