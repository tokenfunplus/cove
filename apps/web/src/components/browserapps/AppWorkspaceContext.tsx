import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { rememberApp } from "@/lib/browser-app-workspace";

export type AppReferenceTarget = (text: string) => void | Promise<void>;
type Panel = { id?: string; attach: AppReferenceTarget; activation: number };
type Workspace = {
  panel?: Panel;
  expanded: boolean;
  expand: (value: boolean) => void;
  open: (attach: AppReferenceTarget, id?: string) => void;
  select: (id: string) => void;
  close: () => void;
};
const Context = createContext<Workspace | undefined>(undefined);
export const useAppWorkspace = () => useContext(Context);

export function AppWorkspaceProvider({ children }: { children: ReactNode }) {
  const [panel, setPanel] = useState<Panel>();
  const [expanded, expand] = useState(false);
  const open = useCallback((attach: AppReferenceTarget, id?: string) => {
    if (id) rememberApp(id);
    setPanel((current) => ({
      id,
      attach,
      activation: (current?.activation ?? 0) + 1,
    }));
  }, []);
  const select = useCallback((id: string) => {
    rememberApp(id);
    setPanel((current) =>
      current
        ? { ...current, id, activation: current.activation + 1 }
        : undefined,
    );
  }, []);
  const close = useCallback(() => {
    setPanel(undefined);
    expand(false);
  }, []);
  const value = useMemo(
    () => ({ panel, open, select, close, expanded, expand }),
    [panel, open, select, close, expanded],
  );
  return <Context value={value}>{children}</Context>;
}
