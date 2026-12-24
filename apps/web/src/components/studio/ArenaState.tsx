import { Checkbox } from "@/components/ui/checkbox";
import { useState, useContext, createContext, useEffect, useCallback } from "react";
import { Shuffle } from "lucide-react";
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
function votes() {
  const result = new Map<string, string>();
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const value = localStorage.getItem(key);
      if (value) result.set(key.slice(prefix.length), value);
    }
  } catch {
    /* Voting can still work in memory. */
  }
  return result;
}
export function useArenaState() {
  const [blind, setBlind] = useState(false);
  const [revealed, setRevealed] = useState(new Set<string>());
  const [choices, setChoices] = useState(votes);
  const [sessionOnly, limited] = useState(false);
  const [salt] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]);
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (!e.key || e.key.startsWith(prefix)) setChoices(votes());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function reveal(key: string, winner?: string) {
    setRevealed((prev) => new Set(prev).add(key));
    if (!winner) return;
    setChoices((prev) => new Map(prev).set(key, winner));
    try {
      localStorage.setItem(prefix + key, winner);
    } catch {
      limited(true);
    }
  }
  function reset() {
    try {
      for (const key of choices.keys()) localStorage.removeItem(prefix + key);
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
