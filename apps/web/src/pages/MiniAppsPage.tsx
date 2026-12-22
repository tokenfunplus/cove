import { LoadingStatus } from "@/components/ui/loading-status";
import { TextLink } from "@/components/ui/text-link";
import { BrowserAppsPage } from "@/components/browserapps/BrowserAppsPage";
import { useQuery } from "@tanstack/react-query";
import { browserApps } from "@/api/browser-apps";
import { useSettings } from "@/api/hooks/useSettings";
import { useDocumentTheme } from "@/theme/use-document-theme";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { observeBrowserSessionExpiry } from "@/api/client";
import { useLocalSession } from "@/api/hooks/useSession";
import { AppSidebar } from "@/components/miniapps/AppSidebar";
import { WorkspaceSearch } from "@/components/miniapps/WorkspaceSearch";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Grid2X2 } from "lucide-react";
import {
  AppDirectory,
  type InstallTarget,
  type DirectorySection,
} from "@/components/miniapps/AppDirectory";
import { AppWorkspace } from "@/components/miniapps/AppWorkspace";
import { appBookmark, ErrorMessage } from "@/components/miniapps/presentation";
import { isConversationId } from "@/lib/launcher-intent";
import { navigateWorkspace as navigate } from "@/lib/workspace-navigation";
import "@/components/miniapps/mini-apps.css";
import { useMiniAppScroll } from "@/hooks/use-mini-app-scroll";

const slug = /^[a-z][a-z0-9-]{0,47}$/;
const validView = slug;
function route(path: string): {
  id?: string;
  view?: string;
  target?: InstallTarget;
  invalid?: boolean;
} {
  const segments = path.split("/").slice(2);
  if (!segments.length || (segments.length === 1 && !segments[0])) return {};
  if (
    segments.length === 3 &&
    segments[0] === "install" &&
    slug.test(segments[1]) &&
    slug.test(segments[2])
  )
    return {
      target: {
        publisher: segments[1],
        app: segments[2],
        version:
          new URLSearchParams(window.location.search).get("version") ??
          undefined,
      },
    };
  if (
    segments.length <= 2 &&
    isConversationId(segments[0]) &&
    (!segments[1] || validView.test(segments[1]))
  )
    return { id: segments[0], view: segments[1] };
  return { invalid: true };
}
function subscribe(fn: () => void) {
  window.addEventListener("popstate", fn);
  return () => window.removeEventListener("popstate", fn);
}
function recoveryDestination(address: string) {
  const { id, view, target } = route(address.split("?")[0]!);
  if (id) return appBookmark(id, view ?? "main");
  if (target) return "cove://install/" + target.publisher + "/" + target.app +
    (target.version ? "?version=" + encodeURIComponent(target.version) : "");
  return "cove://apps";
}
function LegacyMiniAppsPage({
  attach,
}: {
  attach: (body: string, reference?: import("@cove/api-contract").AppReference) => Promise<void>;
}) {
  const scroll = useMiniAppScroll();
  const address = useSyncExternalStore(
    subscribe,
    () => window.location.pathname + window.location.search,
  );
  const path = address.split("?")[0]!;
  const { id, view, target, invalid } = route(path);
  const session = useLocalSession();
  const querySection = new URLSearchParams(address.split("?")[1]).get(
    "section",
  );
  const section: DirectorySection = [
    "activity",
    "agent",
    "packages",
    "restore",
    "settings",
  ].includes(querySection ?? "")
    ? (querySection as DirectorySection)
    : "mine";
  const [expired, setExpired] = useState(false);
  useEffect(() => observeBrowserSessionExpiry(() => setExpired(true)), []);
  const open = useCallback(
    (instance: string, nextView?: string, replace?: boolean) => {
      navigate(
        "/apps/" +
          encodeURIComponent(instance) +
          (nextView ? "/" + encodeURIComponent(nextView) : ""),
        replace,
      );
    },
    [],
  );
  const resume = recoveryDestination(address);
  return (
    <main
      ref={scroll.main}
      className={
        "mini-app-shell h-dvh min-h-0 overflow-y-auto overscroll-contain bg-background px-5 pb-12 pt-5 text-foreground sm:px-10 sm:pt-7 " +
        (session.isSuccess && !expired ? "mini-app-with-sidebar" : "")
      }
    >
      {session.isSuccess && !expired && (
        <AppSidebar current={section} instance={id} navigate={navigate} />
      )}
      <div
        ref={scroll.content}
        className="mx-auto max-w-5xl space-y-7 sm:space-y-9"
      >
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Grid2X2 size={17} />
            </span>
            <h1 className="text-base font-semibold tracking-tight">
              Cove{" "}
              <span className="ml-1 font-normal text-muted-foreground">
                / Mini Apps
              </span>
            </h1>
          </div>
          <div className="flex items-center gap-1 sm:gap-3">
            <WorkspaceSearch navigate={(path) => navigate(path)} />
            <Button asChild size="sm" variant="ghost" className="!text-xs">
              <TextLink
                href="/"
                onClick={(e) => {
                  if (
                    e.button ||
                    e.ctrlKey ||
                    e.metaKey ||
                    e.altKey ||
                    e.shiftKey
                  )
                    return;
                  e.preventDefault();
                  navigate("/");
                }}
              >
                <ArrowLeft className="hidden sm:block" />
                Cove Chat
              </TextLink>
            </Button>
          </div>
        </header>
        {invalid ? (
          <p role="alert">Unknown app address.</p>
        ) : expired || !session.isSuccess ? (
          <>
            <ErrorMessage error={session.error} />
            {session.isPending ? (
              <p role="status">Connecting to Cove…</p>
            ) : (
              <p>
                Reopen this page from the Cove Launcher to start a browser
                session.{" "}
                {resume && (
                  <TextLink href={resume} className="underline">
                    Open in Cove
                  </TextLink>
                )}
              </p>
            )}
          </>
        ) : id ? (
          <AppWorkspace
            key={id}
            id={id}
            view={view}
            navigate={open}
            back={() => navigate("/apps")}
            surface="page"
            attach={attach}
          />
        ) : (
          <AppDirectory
            key={target ? JSON.stringify(target) : "directory"}
            open={open}
            target={target}
            section={section}
            navigate={navigate}
          />
        )}
      </div>
    </main>
  );
}

function StandaloneTheme() {
  const settings = useSettings();
  useDocumentTheme(settings.data?.theme ?? "system");
  return null;
}

export default function MiniAppsPage({ standalone, ...props }: {
  standalone: boolean;
  attach: (body: string, reference?: import("@cove/api-contract").AppReference) => Promise<void>;
}) {
  const session = useLocalSession();
  const address = useSyncExternalStore(subscribe, () => window.location.pathname + window.location.search);
  const runtime = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    enabled: session.status === "success",
  });
  if (!session.isSuccess) return <main>
    {session.isPending ? <p role="status">Connecting to Cove…</p> : <>
      <ErrorMessage error={session.error} />
      <p>Reopen this page from the Cove Launcher to start a browser session. <TextLink href={recoveryDestination(address)} className="underline">Open in Cove</TextLink></p>
    </>}
  </main>;
  if (runtime.data?.enabled) return <>
    {standalone && <StandaloneTheme />}
    <BrowserAppsPage {...props} />
  </>;
  if (runtime.isPending) return <LoadingStatus>Opening apps…</LoadingStatus>;
  if (runtime.isError)
    return (
      <main>
        <p>Apps could not load. Your installed apps have not changed.</p>
        <ErrorMessage error={runtime.error} />
        <TextLink href="/" className="underline" onClick={(event) => {
          if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault(); navigate("/");
        }}>Cove Chat</TextLink>
        <Button onClick={() => void runtime.refetch()}>Try again</Button>
      </main>
    );
  return <>
    {standalone && <StandaloneTheme />}
    <LegacyMiniAppsPage {...props} />
  </>;
}
