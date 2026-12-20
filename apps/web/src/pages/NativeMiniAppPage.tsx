import { LoadingStatus } from "@/components/ui/loading-status";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { browserApps } from "@/api/browser-apps";
import { observeBrowserSessionExpiry } from "@/api/client";
import { useLocalSession } from "@/api/hooks/useSession";
import { useSettings } from "@/api/hooks/useSettings";
import { BrowserAppFrame } from "@/components/browserapps/BrowserAppFrame";
import { Button } from "@/components/ui/button";
import { TextLink } from "@/components/ui/text-link";
import { readAppRoute } from "@/lib/browser-app-workspace";
import { useDocumentTheme } from "@/theme/use-document-theme";
import "@/components/browserapps/browser-apps.css";

type WindowMessage =
  | { action: "title"; title: string }
  | { action: "stage-reference"; text: string }
  | { action: "reconnect" };

async function sendNativeAppMessage(message: WindowMessage) {
  const nativeWindow = window as Window & {
    webkit?: { messageHandlers?: { coveMiniAppWindow?: { postMessage: (message: WindowMessage) => Promise<unknown> } } };
  };
  const bridge = nativeWindow.webkit?.messageHandlers?.coveMiniAppWindow;
  if (!bridge) throw new Error("Open this Mini App window from the Cove Launcher.");
  await bridge.postMessage(message);
}

export default function NativeMiniAppPage() {
  const { id } = readAppRoute(window.location.pathname);
  const session = useLocalSession();
  const settings = useSettings();
  const apps = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    enabled: session.isSuccess && !!id,
    refetchOnWindowFocus: "always",
  });
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const app = apps.data?.apps.find(item => item.id === id);
  useDocumentTheme(settings.data?.theme ?? "system");
  useEffect(() => observeBrowserSessionExpiry(() => setExpired(true)), []);
  useEffect(() => {
    if (app) void sendNativeAppMessage({ action: "title", title: app.name }).catch(() => undefined);
  }, [app?.name]);

  function reconnect() {
    setError("");
    void sendNativeAppMessage({ action: "reconnect" })
      .catch(reason => setError(typeof reason === "string" ? reason : reason instanceof Error ? reason.message : "Cove could not reconnect."));
  }

  if (expired || session.isError || (apps.isError && !app)) {
    return <main className="space-y-3 p-4">
      <p role="status">The Mini App could not connect to Cove.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="button" size="sm" onClick={reconnect}>Reconnect</Button>
    </main>;
  }
  if (session.isPending || (id && apps.isPending)) return <LoadingStatus className="p-4">Opening Mini App…</LoadingStatus>;
  if (!app?.enabled) return <p role="status" className="p-4">This Mini App is disabled or has been removed.</p>;
  return (
    <main className="browser-apps-page browser-apps-detail !h-dvh" aria-label={app.name}>
      <header className="flex shrink-0 items-center justify-between gap-2 py-1.5">
        <h1 className="min-w-0 truncate text-sm font-semibold">{app.name}</h1>
        <TextLink href={`cove://open/${app.id}/main`} className="shrink-0 text-xs">Open in browser</TextLink>
      </header>
      <BrowserAppFrame
        key={app.id + ":" + app.generation}
        app={app}
        surface="page"
        attach={text => sendNativeAppMessage({ action: "stage-reference", text })}
        actions
      />
    </main>
  );
}
