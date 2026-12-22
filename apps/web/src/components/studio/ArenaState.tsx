import { Checkbox } from "@/components/ui/checkbox";
import { useState, useContext, createContext, useEffect, useCallback } from "react";
import { Shuffle } from "lucide-react";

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
export function BlindToggle() {
  const arena = useContext(ArenaContext);
  return arena ? (
    <label className="mb-3 flex cursor-pointer items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
      <Shuffle size={15} className="text-primary" />
      Blind comparison
      <Checkbox
        className="ml-auto"
        checked={arena.blind}
        onCheckedChange={(value) => arena.setBlind(value === true)}
      />
    </label>
  ) : null;
}
