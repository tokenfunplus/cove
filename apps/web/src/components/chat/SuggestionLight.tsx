import { Lightbulb } from "lucide-react";

export function SuggestionLight({ active = false }: { active?: boolean }) {
  return (
    <Lightbulb
      aria-hidden="true"
      strokeWidth={active ? 1.75 : 1.5}
      className={
        active
          ? "size-4 fill-amber-300/30 text-amber-700 dark:text-amber-300"
          : "size-3.5 text-amber-800/55 dark:text-amber-300/60"
      }
    />
  );
}
