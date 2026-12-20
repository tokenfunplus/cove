import { LoadingStatus } from "@/components/ui/loading-status";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Portal } from "@headlessui/react";
import { ChatPage } from "@/pages/ChatPage";
import { lazyPanel } from "@/components/ui/lazy-panel";
import {
  type AppDraftBridge,
  type AppDraftTarget,
} from "@/lib/app-draft-bridge";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { WorkspaceActiveContext } from "@/lib/workspace-active";

const QuickPanelPage = lazyPanel(
  "Quick Panel",
  async () => (await import("@/pages/QuickPanelPage")).QuickPanelPage,
);
const MiniAppsPage = lazy(() => import("@/pages/MiniAppsPage"));
const NativeMiniAppPage = lazy(() => import("@/pages/NativeMiniAppPage"));
const address = () => window.location.pathname + window.location.search;
const isApps = (path: string) => /^\/apps(?:\/|$)/.test(path.split("?")[0]!);
const isQuickPanel = (path: string) =>
  !isApps(path) &&
  new URLSearchParams(path.split("?")[1]).get("surface") === "quick-panel";

export function App() {
  const [location, setLocation] = useState(address);
  const [chatOpened, setChatOpened] = useState(
    () => !isApps(address()) && !isQuickPanel(address()),
  );
  const chatSurface = useRef<HTMLDivElement>(null);
  const attempt = useRef(0);
  const bridge = useRef<AppDraftBridge | undefined>(undefined);
  const appDraftTarget = useRef<AppDraftTarget | undefined>(undefined);
  const previousAddress = useRef(location);
  const waiting = useRef(new Set<(value: AppDraftBridge) => void>());
  const registerAppDraftBridge = useCallback(
    (value: AppDraftBridge | undefined) => {
      bridge.current = value;
      if (value) {
        for (const resolve of waiting.current) resolve(value);
        waiting.current.clear();
      }
    },
    [],
  );
  const apps = isApps(location);

  useEffect(() => {
    const navigate = () => {
      attempt.current++;
      const destination = address();
      if (isApps(destination) && !isApps(previousAddress.current))
        appDraftTarget.current = bridge.current?.bindStandalone();
      previousAddress.current = destination;
      setLocation(destination);
      if (!isApps(destination) && !isQuickPanel(destination))
        setChatOpened(true);
    };
    window.addEventListener("popstate", navigate);
    window.addEventListener("hashchange", navigate);
    return () => {
      attempt.current++;
      window.removeEventListener("popstate", navigate);
      window.removeEventListener("hashchange", navigate);
    };
  }, []);

  if (isQuickPanel(location)) return <QuickPanelPage />;
  if (apps && new URLSearchParams(location.split("?")[1]).get("surface") === "app-window") {
    return <Suspense fallback={<LoadingStatus>Opening Mini App…</LoadingStatus>}><NativeMiniAppPage /></Suspense>;
  }
  return (
    <>
      <WorkspaceActiveContext value={!apps}>
        <div
          ref={chatSurface}
          className={apps ? "invisible fixed inset-0" : "contents"}
          inert={apps}
          aria-hidden={apps || undefined}
        >
          <Portal.Group target={chatSurface}>
            {chatOpened && (
              <ChatPage registerAppDraftBridge={registerAppDraftBridge} />
            )}
          </Portal.Group>
        </div>
      </WorkspaceActiveContext>
      {apps && (
        <Suspense fallback={<LoadingStatus>Opening apps…</LoadingStatus>}>
          <MiniAppsPage
            standalone={!chatOpened}
            attach={async (body, reference) => {
              const token = attempt.current;
              const origin = window.location.href;
              const isCurrent = () =>
                attempt.current === token && window.location.href === origin;
              setChatOpened(true);
              const current =
                bridge.current ??
                (await new Promise<AppDraftBridge>((resolve, reject) => {
                  const ready = (value: AppDraftBridge) => {
                    clearTimeout(timer);
                    waiting.current.delete(ready);
                    resolve(value);
                  };
                  const timer = setTimeout(() => {
                    waiting.current.delete(ready);
                    reject(
                      new Error(
                        "Chat could not open. Your draft was not changed.",
                      ),
                    );
                  }, 10000);
                  waiting.current.add(ready);
                }));
              if (!isCurrent())
                throw new Error(
                  "The destination changed. Reopen the app to add this reference.",
                );
              const append = appDraftTarget.current ?? current.bindStandalone();
              appDraftTarget.current = append;
              await append(body, isCurrent, reference);
              if (!isCurrent())
                throw new Error(
                  "The destination changed. Reopen the app to add this reference.",
                );
              navigateWorkspace("/", true);
              requestAnimationFrame(() =>
                chatSurface.current
                  ?.querySelector<HTMLTextAreaElement>("textarea")
                  ?.focus(),
              );
            }}
          />
        </Suspense>
      )}
    </>
  );
}
