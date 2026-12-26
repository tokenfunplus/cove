import { useWorkspaceActive } from "@/lib/workspace-active";
import { useEffect } from "react";
import { isConversationId } from "@/lib/launcher-intent";
import type { ConnectionState } from "@/lib/workspace-types";

type Dependencies = {
  connection: ConnectionState;
  isNavigating?: boolean;
  onNewChat: () => Promise<boolean | void>;
  onOpenSettings: (entry: "general" | "provider" | "local-models") => void;
  onDiscoverModels?: (purpose: "vision" | "image_generation") => void;
  onOpenConversation?: (id: string) => Promise<void>;
  onOpenExtensionTask?: (id: string) => void;
};

export function useLauncherNavigation({
  connection,
  isNavigating,
  onNewChat,
  onOpenSettings,
  onOpenConversation,
  onOpenExtensionTask,
  onDiscoverModels,
}: Dependencies) {
  const active = useWorkspaceActive();
  useEffect(() => {
    if (!active || connection !== "ready") return;
    const navigate = () => {
      if (window.location.pathname !== "/") return;
      const destination = window.location.hash;
      const task = destination.startsWith("#extension-task=");
      if (task && isNavigating) return;
      const conversationId = task ? destination.slice("#extension-task=".length)
        : destination.startsWith("#conversation=") ? destination.slice("#conversation=".length) : null;
      const imagePurpose = destination === "#discover-vision" ? "vision" : destination === "#discover-image-generation" ? "image_generation" : undefined;
      if (!imagePurpose && destination !== "#new-chat" && destination !== "#settings" && destination !== "#provider-setup" && destination !== "#local-models" && !isConversationId(conversationId)) return;
      // Consume the presentation intent before dispatch so rerenders cannot repeat it.
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
      if (imagePurpose) onDiscoverModels?.(imagePurpose);
      else if (destination === "#settings") onOpenSettings("general");
      else if (destination === "#provider-setup") onOpenSettings("provider");
      else if (destination === "#local-models") onOpenSettings("local-models");
      else if (destination === "#new-chat") void onNewChat();
      else if (task && conversationId) onOpenExtensionTask?.(conversationId);
      else if (conversationId) void onOpenConversation?.(conversationId);
    };
    navigate();
    window.addEventListener("hashchange", navigate);
    window.addEventListener("popstate", navigate);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("popstate", navigate);
    };
  }, [active, connection, isNavigating, onNewChat, onOpenSettings, onOpenConversation, onOpenExtensionTask, onDiscoverModels]);
}
