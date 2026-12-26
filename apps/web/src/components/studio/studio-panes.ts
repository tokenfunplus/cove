import { History, ChartNoAxesCombined, GitFork, NotebookPen, PanelsTopLeft, Search, Shield, Trophy } from "lucide-react";
import type { StudioPane } from "./StudioContext";

export const panes = [
  ["search", "Search", Search, null],
  ["recent", "Recent work", History, "Library"],
  ["canvas", "Canvas", PanelsTopLeft, null],
  ["memory", "Memory", NotebookPen, null],
  ["arena", "Arena", Trophy, "Explore"],
  ["branches", "Branches", GitFork, null],
  ["insights", "Insights", ChartNoAxesCombined, null],
  ["temporary", "Temporary", Shield, "Private"],
] as const;

export const paneDescriptions: Record<StudioPane, string> = {
  recent: "Pick up a draft, saved item or conversation.",
  search: "Find a chat, project or action.",
  canvas: "Review a draft or reopen one of its last 12 saves.",
  memory: "Choose what goes into your next prompt.",
  arena: "Compare answers before seeing model names.",
  branches: "Revisit a different path through your chat.",
  insights: "Review your activity on this Mac.",
  temporary: "This chat stays out of your history.",
};
