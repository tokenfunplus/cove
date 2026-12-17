import { createContext, useContext } from "react";

export type StudioPane = "search" | "canvas" | "memory" | "arena" | "temporary";
export type StudioOptions = { selection?: string; canvasProject?: string };
export const StudioContext = createContext<
  | {
      open: (pane: StudioPane, options?: StudioOptions) => void;
      project: string;
      appendDraft?: (text: string) => void;
    }
  | undefined
>(undefined);
export const useStudio = () => useContext(StudioContext);
