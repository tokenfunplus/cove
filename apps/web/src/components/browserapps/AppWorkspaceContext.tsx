import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { AppReference } from "@cove/api-contract";
import { rememberApp } from "@/lib/browser-app-workspace";
import type { MapPanelSource } from "@/lib/chat/mind-map";

export type AppReferenceTarget = (
  text: string,
  reference?: AppReference,
) => void | Promise<void>;
type Panel = {
  mapSource?: MapPanelSource;
  id?: string;
  attach: AppReferenceTarget;
  activation: number;
  review: boolean;
};
type Workspace = {
  panel?: Panel;
  expanded: boolean;
  expand: (value: boolean) => void;
  open: (attach: AppReferenceTarget, id?: string, review?: boolean, mapSource?: MapPanelSource) => void;
  review: (value: boolean) => void;
  select: (id: string) => void;
  close: () => void;
};
const Context = createContext<Workspace | undefined>(undefined);
export const useAppWorkspace = () => useContext(Context);

export function AppWorkspaceProvider({ children }: { children: ReactNode }) {
  const [panel, setPanel] = useState<Panel>();
  const [expanded, expand] = useState(false);
  const open = useCallback(
    (attach: AppReferenceTarget, id?: string, review = false, mapSource?: MapPanelSource) => {
      if (id) rememberApp(id);
      setPanel((current) => ({
        id,
        review,
        mapSource,
        attach,
        activation: (current?.activation ?? 0) + 1,
      }));
    },
    [],
  );
  const select = useCallback((id: string) => {
    rememberApp(id);
    setPanel((current) =>
      current
        ? { ...current, id, review: false, mapSource: undefined, activation: current.activation + 1 }
        : undefined,
    );
  }, []);
  const close = useCallback(() => {
    setPanel(undefined);
    expand(false);
  }, []);
  const review = useCallback(
    (value: boolean) =>
      setPanel((current) =>
        current ? { ...current, review: value } : current,
      ),
    [],
  );
  const value = useMemo(
    () => ({ panel, open, select, close, expanded, expand, review }),
    [panel, open, select, close, expanded, review],
  );
  return <Context value={value}>{children}</Context>;
}

export const AppDraftScope = createContext<
  (() => AppReferenceTarget) | undefined
>(undefined);
export const useAppDraftScope = () => useContext(AppDraftScope);
