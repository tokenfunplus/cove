import type { ActiveSelection, ModelCatalogs } from "../providers/model-selection";
import type { Reply } from "../chat/ModelComparison";
import { modelRates } from "@/lib/chat/context-budget";

export const tasks = ["General", "Writing", "Code", "Documents", "Research"] as const;
type Entry = ActiveSelection & { label: string; ms?: number; usd?: number };
export type Match = { task: string; winner: number; candidates: Entry[] };
export const resultKey = (id: string) => "cove.arena.match." + id;
const identity = (item: Entry) => JSON.stringify([item.providerId, item.modelId]);

export function recordMatch(winner: Reply, replies: Reply[], task: string, catalogs: ModelCatalogs): Match {
  return {
    task,
    winner: replies.indexOf(winner),
    candidates: replies.map(({providerId, card: {modelId, providerName, metrics}}) => {
      const [input, output] = modelRates(providerId, modelId, catalogs[providerId]?.metadata?.[modelId]);
      const usd = input != null && output != null && metrics?.input_tokens != null && metrics.output_tokens != null
        ? (metrics.input_tokens * input + metrics.output_tokens * output) / 1e6 : undefined;
      return { providerId, modelId, label: modelId + " · " + (providerName || providerId), ms: metrics?.duration_ms, usd };
    }),
  };
}

// Legacy picks have no denominator. Never infer opponents from the current model list.
export function readMatch(id: string, name: string): Match | undefined {
  try {
    const raw = localStorage.getItem(resultKey(id));
    if (!raw || raw.length > 24000) return;
    const x: Match = JSON.parse(raw);
    if (!Array.isArray(x.candidates) || x.candidates.length < 2 || x.candidates.length > 4 ||
        !Number.isInteger(x.winner) || x.candidates[x.winner]?.label !== name ||
        !tasks.some(t => t === x.task)) return;
    if (!x.candidates.every(item => [item.label,item.modelId,item.providerId].every(s => typeof s === "string" && s.length > 0 && s.length <= 1024)
      && [item.ms,item.usd].every(n => n === undefined || (Number.isFinite(n) && n >= 0)))) return;
    if (new Set(x.candidates.map(identity)).size !== x.candidates.length) return;
    return x;
  } catch { return; }
}

export function matchGroups(matches: Match[]) {
  const groups = new Map<string, Match[]>();
  for (const match of matches) {
    const key = JSON.stringify([match.task, ...match.candidates.map(identity).sort()]);
    const group = groups.get(key) ?? [];
    group.push(match);
    groups.set(key, group);
  }
  return Array.from(groups, ([key, group]) => {
    const rows = group[0].candidates.map(item => {
      const entries = group.map(m => m.candidates.find(c => identity(c) === identity(item))!);
      const count = group.filter(m => identity(m.candidates[m.winner]) === identity(item)).length;
      const mean = (metric: "ms" | "usd") => {
        const values = entries.flatMap(e => e[metric] == null ? [] : [e[metric]]);
        return values.length ? { value: values.reduce((a,b) => a+b,0) / values.length, n: values.length } : undefined;
      };
      return { item, count, time: mean("ms"), cost: mean("usd") };
    }).sort((a,b) => b.count - a.count);
    return { key, task: group[0].task, rows, n: group.length };
  }).sort((a,b) => b.n - a.n);
}
