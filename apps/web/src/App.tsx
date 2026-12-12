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
import { QuickPanelPage } from "@/pages/QuickPanelPage";
import {
  type AppDraftBridge,
  type AppDraftTarget,
} from "@/lib/app-draft-bridge";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { WorkspaceActiveContext } from "@/lib/workspace-active";

import { isConversationId } from "@/lib/launcher-intent";
import type { BrowserCaptureDraft } from "@/api/browser-captures";

const BrowserCapturePage = lazy(() => import("@/pages/BrowserCapturePage").then(module => ({ default: module.BrowserCapturePage })));
const MiniAppsPage = lazy(() => import("@/pages/MiniAppsPage"));
const address = () => window.location.pathname + window.location.search;
const isApps = (path: string) => /^\/apps(?:\/|$)/.test(path.split("?")[0]!);
const isQuickPanel = (path: string) =>
  !isApps(path) &&
  new URLSearchParams(path.split("?")[1]).get("surface") === "quick-panel";

export function App() {
  const [location, setLocation] = useState(address);
  const [capture, setCapture] = useState<BrowserCaptureDraft>();
  const captureId = new URL(location, window.location.origin).searchParams.get("capture");
  const finishCapture = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete("capture");
    navigateWorkspace(url.pathname + url.search, true);
    setCapture(undefined);
  }, []);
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

  if (!apps && isConversationId(captureId) && capture?.id !== captureId) {
    return (
      <Suspense fallback={<p role="status">Opening your selection…</p>}>
        <BrowserCapturePage key={captureId} id={captureId} onOpen={setCapture} onClose={finishCapture} />
      </Suspense>
    );
  }
  if (isQuickPanel(location)) return <QuickPanelPage />;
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
              <ChatPage registerAppDraftBridge={registerAppDraftBridge} capture={capture} onCaptureReady={finishCapture} />
            )}
          </Portal.Group>
        </div>
      </WorkspaceActiveContext>
      {apps && (
        <Suspense fallback={<p role="status">Opening apps…</p>}>
          <MiniAppsPage
            standalone={!chatOpened}
            attach={async (body) => {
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
              await append(body, isCurrent);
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
