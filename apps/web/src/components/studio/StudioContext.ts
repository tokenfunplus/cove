import { createContext, useContext } from "react";

import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
export const ActiveChat = createContext<ChatWorkspace | undefined>(undefined);
export const useActiveChat = () => useContext(ActiveChat);

export type StudioPane =
  | "recent"
  | "insights"
  | "branches"
  | "search"
  | "canvas"
  | "memory"
  | "arena"
  | "temporary";
export type StudioOptions = {
  selection?: string;
  itemId?: string;
  byTask?: boolean;
  origin?: { conversationId: string; messageId: string };
  canvasProject?: string;
};
export const StudioContext = createContext<
  | {
      branchEditor?: { current: ((conversation: string, batch: string) => void) | undefined };
      open: (pane: StudioPane, options?: StudioOptions) => void;
      project: string;
      appendDraft?: (text: string) => void;
    }
  | undefined
>(undefined);
export const useStudio = () => useContext(StudioContext);
