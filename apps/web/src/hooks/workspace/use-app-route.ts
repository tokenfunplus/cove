import { useEffect, useRef } from "react";
import { useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import type { useAppDraftTarget } from "@/components/browserapps/use-app-draft-target";
import { isConversationId } from "@/lib/launcher-intent";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import type { ChatWorkspace } from "./use-chat-workspace";

export function useAppRoute(
  workspace: Pick<ChatWorkspace, "connection" | "isNavigating" | "conversationView" |
    "handleCreateConversation" | "appDraftReady" | "setProjectPage">,
  firstSetup: boolean,
  bindMainAppDraft: ReturnType<typeof useAppDraftTarget>,
) {
  const appWorkspace = useAppWorkspace()!;
  const { connection, isNavigating, conversationView, handleCreateConversation } = workspace;
  const routedNewChat = useRef("");
  useEffect(() => {
    if (connection !== "ready" || isNavigating || !workspace.appDraftReady) return;
    function openFromAddress() {
      const address = new URL(window.location.href);
      const id = address.searchParams.get("app");
      if (!isConversationId(id)) return;
      // Bind explicit Use in Chat requests to a real destination before model
      // setup. Never retarget a pending attachment when the user navigates.
      if (conversationView?.debate_id || (!conversationView && firstSetup)) {
        if (routedNewChat.current !== id) {
          routedNewChat.current = id;
          void handleCreateConversation().then(created => {
            if (created !== false || routedNewChat.current !== id) return;
            // Consume this failed intent before allowing another explicit
            // request. Rerenders must not retry it or replace a newer route.
            const current = new URL(window.location.href);
            if (current.href === address.href) {
              current.searchParams.delete("app");
              navigateWorkspace(current.pathname + current.search + current.hash, true);
            }
            routedNewChat.current = "";
          });
        }
        return;
      }
      routedNewChat.current = "";
      workspace.setProjectPage(undefined);
      appWorkspace.open(bindMainAppDraft(), id);
      address.searchParams.delete("app");
      navigateWorkspace(address.pathname + address.search + address.hash, true);
    }
    openFromAddress();
    window.addEventListener("popstate", openFromAddress);
    return () => window.removeEventListener("popstate", openFromAddress);
  }, [
    connection,
    workspace.appDraftReady,
    firstSetup,
    isNavigating,
    conversationView?.id,
    conversationView?.debate_id,
    appWorkspace.open,
    bindMainAppDraft,
  ]);
}
