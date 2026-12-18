import { useCallback, useReducer, type SetStateAction } from "react";
import type { VisualState } from "@/lib/chat/visual-runtime";
import type { Scenario } from "./VisualScenarios";

export type Frame = { version: 1; fields: VisualState; scenarios: Scenario[] };
export const emptyFrame: Frame = { version: 1, fields: {}, scenarios: [] };
type History = { past: Frame[]; now: Frame; future: Frame[]; group?: string; at?: number };
type Change =
  | { kind: "fields"; value: SetStateAction<VisualState>; group?: string; at: number }
  | { kind: "scenarios"; value: Scenario[] }
  | { kind: "load"; value: Frame }
  | { kind: "undo" | "redo" };
export function transition(h: History, c: Change): History {
  const { now, past, future } = h;
  if (c.kind === "load") return { past: [], now: c.value, future: [] };
  if (c.kind === "undo")
    return past.length
      ? { now: past[past.length - 1], past: past.slice(0, -1), future: [now, ...future] }
      : h;
  if (c.kind === "redo")
    return future.length ? { now: future[0], past: [...past, now], future: future.slice(1) } : h;
  if (c.kind === "scenarios")
    return { now: { ...now, scenarios: c.value }, past: [...past.slice(-29), now], future: [] };
  if (c.kind !== "fields") return h;
  const fields = typeof c.value === "function" ? c.value(now.fields) : c.value;
  const merge = c.group && c.group === h.group && c.at - (h.at ?? 0) < 450;
  return {
    past: merge ? past : [...past.slice(-29), now],
    now: { ...now, fields },
    future: [],
    group: c.group,
    at: c.at,
  };
}
export function useVisualState(initial = emptyFrame) {
  const [history, send] = useReducer(transition, { past: [], now: initial, future: [] });
  const setState = useCallback(
    (value: SetStateAction<VisualState>, group?: string) =>
      send({ kind: "fields", value, group, at: Date.now() }),
    [],
  );
  return { history, setState, send };
}
