import type { LiveSelection } from "@/hooks/chat/use-attachment-draft";
import type { BrowserApp } from "@/api/browser-apps";
import type { SuggestedText } from "@/lib/chat/app-suggestions";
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

export type AppReferenceTarget = (
  text: string,
  reference?: AppReference,
) => void | Promise<void>;
export type AppTextHandoff = { instanceId: string; releaseId: string; generation?: number; revision?: number; localOnly?: boolean; source: SuggestedText };
export type AppHandoff = {
  snapshot: AppReference["result"];
  text?: string;
};
type SavedView = AppHandoff & {
  instance: string;
  release: string;
  generation: number;
};

// The workspace can outlive its panel frame. Only the first receiving document
// may take a selection, even if Chat hides and remounts the panel later.
function pendingSelection({ instance, release, generation, ...selection }: SavedView) {
  let pending: AppHandoff | undefined = selection;
  return {
    instance, release, generation,
    get delivered() {
      return pending === undefined;
    },
    take() {
      const value = pending;
      pending = undefined;
      return value;
    },
  };
}

type Panel = {
  saved?: ReturnType<typeof pendingSelection>;
  handoff?: AppTextHandoff;
  id?: string;
  attach: AppReferenceTarget;
  activation: number;
  review: boolean;
};
export type LiveAppEditor = {
  app: BrowserApp;
  busy: boolean;
  messageId: string;
  name: string;
  selection?: LiveSelection;
  submit: (text: string) => boolean;
};
type Workspace = {
  liveAppEditor?: LiveAppEditor;
  setLiveAppEditor?: React.Dispatch<React.SetStateAction<LiveAppEditor | undefined>>;
  panel?: Panel;
  expanded: boolean;
  expand: (value: boolean) => void;
  open: (
    attach: AppReferenceTarget,
    id?: string,
    review?: boolean,
    input?: AppTextHandoff | SavedView,
  ) => void;
  review: (value: boolean) => void;
  select: (id: string) => void;
  close: () => void;
};
const Context = createContext<Workspace | undefined>(undefined);
export const useAppWorkspace = () => useContext(Context);

export function AppWorkspaceProvider({ children }: { children: ReactNode }) {
  const [liveAppEditor, setLiveAppEditor] = useState<LiveAppEditor>();
  const [panel, setPanel] = useState<Panel>();
  const [expanded, expand] = useState(false);
  const open = useCallback(
    (
      attach: AppReferenceTarget,
      id?: string,
      review = false,
      input?: AppTextHandoff | SavedView,
    ) => {
      if (id) rememberApp(id);
      setPanel((current) => ({
        id,
        handoff: input && "source" in input ? input : undefined,
        review,
        saved: input && "snapshot" in input ? pendingSelection(input) : undefined,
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
        ? {
            ...current,
            id,
            saved: undefined,
            handoff: undefined,
            review: false,
            activation: current.activation + 1,
          }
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
    () => ({ panel, open, select, close, expanded, expand, review, liveAppEditor, setLiveAppEditor }),
    [panel, open, select, close, expanded, review, liveAppEditor],
  );
  return <Context value={value}>{children}</Context>;
}

export const AppDraftScope = createContext<
  (() => AppReferenceTarget) | undefined
>(undefined);
export const useAppDraftScope = () => useContext(AppDraftScope);
