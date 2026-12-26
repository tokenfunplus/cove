import { Checkbox } from "@/components/ui/checkbox";
import { useState, useContext, createContext, useEffect, useCallback } from "react";
import { Shuffle } from "lucide-react";
import { resultKey, type Match } from "./arena-results";
import type { Reply } from "../chat/ModelComparison";

export function arenaName(reply: Reply) {
  return reply.card.modelId + " · " + (reply.card.providerName || reply.providerId);
}

// The same permutation assigns letters while streaming and after revealing the models.
export function shuffleReplies<T>(input: T[], key: string, salt: number) {
  const output = [...input];
  let seed = salt;
  for (let i = 0; i < key.length; i++) seed = Math.imul(seed ^ key.charCodeAt(i), 16777619);
  for (let i = output.length - 1; i > 0; i--) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const j = Math.floor((seed / 4294967296) * (i + 1));
    [output[i], output[j]] = [output[j], output[i]];
  }
  return output;
}

const prefix = "cove.arena.vote.";
// Only the voting window knows the exact attempt. Storage keeps the model label alone.
type PickedModel = { name: string; generationId?: string };
function votes(changedKey?: string | null) {
  const result = new Map<string, PickedModel>();
  try {
    for (const key of changedKey ? [changedKey] : Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const value = localStorage.getItem(key);
      if (value) result.set(key.slice(prefix.length), { name: value });
    }
    return result;
  } catch {
    // A failed read must not erase in-memory votes.
    return undefined;
  }
}
export function useArenaState() {
  const [blind, setBlind] = useState(false);
  const [revealed, setRevealed] = useState(new Set<string>());
  const [choices, setChoices] = useState(() => votes() ?? new Map<string, PickedModel>());
  const [sessionOnly, limited] = useState(false);
  const [salt] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]);
  useEffect(() => {
    function sync({ key }: StorageEvent) {
      if (key !== null && !key.startsWith(prefix)) return;
      // Another window's notification can arrive after a newer vote in this window.
      const stored = votes(key);
      if (!stored) return;
      setChoices(previous => {
        const next = new Map(key === null ? undefined : previous);
        if (key !== null) next.delete(key.slice(prefix.length));
        for (const [request, vote] of stored) {
          const local = previous.get(request);
          next.set(request, local?.name === vote.name ? local : vote);
        }
        return next;
      });
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function reveal(key: string, picked?: Reply, match?: Match) {
    setRevealed((prev) => new Set(prev).add(key));
    if (!picked) return;
    const name = arenaName(picked);
    setChoices((prev) => new Map(prev).set(key, { name, generationId: picked.generationId }));
    try {
      localStorage.removeItem(resultKey(key));
      localStorage.setItem(prefix + key, name);
      if (match) localStorage.setItem(resultKey(key), JSON.stringify(match));
    } catch {
      limited(true);
    }
  }
  function reset() {
    try {
      for (const key of choices.keys()) {
        localStorage.removeItem(resultKey(key));
        localStorage.removeItem(prefix + key);
      }
    } catch {
      limited(true);
    }
    setChoices(new Map());
  }
  return {
    blind,
    setBlind,
    reveal,
    revealed,
    choices,
    reset,
    sessionOnly,
    salt,
    hidden: useCallback(
      (key: string) => blind && !revealed.has(key) && !choices.has(key),
      [blind, revealed, choices],
    ),
  };
}
export const ArenaContext = createContext<ReturnType<typeof useArenaState> | undefined>(undefined);
export function BlindToggle({ compact = false }: { compact?: boolean }) {
  const arena = useContext(ArenaContext);
  return arena ? (
    <label
      data-compact={compact}
      className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-[13px] font-medium transition-colors data-[compact=false]:mb-3 has-[[aria-checked=true]]:border-primary/25 has-[[aria-checked=true]]:bg-accent pointer-coarse:min-h-11"
    >
      <Shuffle size={15} className="shrink-0 text-primary" aria-hidden="true" />
      Blind comparison
      <Checkbox
        className="ml-auto"
        checked={arena.blind}
        onCheckedChange={(value) => arena.setBlind(value === true)}
      />
    </label>
  ) : null;
}
