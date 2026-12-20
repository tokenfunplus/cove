import { Search, NotebookPen, Shield, SquarePen, Trophy } from "lucide-react";

export const panes = [
  ["search", "Search", Search],
  ["canvas", "Canvas", SquarePen],
  ["memory", "Memory", NotebookPen],
  ["arena", "Arena", Trophy],
  ["temporary", "Temporary", Shield],
] as const;
