import {
  useConversation,
  useSidebarPages,
} from "@/api/hooks/useConversations";
import { useProviders } from "@/api/hooks/useProviders";
import { useLocalSession } from "@/api/hooks/useSession";
import { useSettings } from "@/api/hooks/useSettings";
import { conversationKeys, settingsKey } from "@/api/queryKeys";
import {
  activeModelSetFromWorkspaceSettings,
  type ActiveModelSet,
} from "@/components/providers/model-selection";
import { defaultWorkspaceSettings } from "@/components/settings/settings-model";
import type { ConnectionState } from "@/lib/workspace-types";
import type { ConversationView, WorkspaceSettings } from "@cove/api-contract";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

export function useWorkspaceState(showingArchived: boolean, quickPanel = false, complete = false) {
  const cache = useQueryClient();
  const [selectedId, setSelectedId] = useState<string>();
  const [activeModelSet, setActiveModelSet] = useState<ActiveModelSet>([]);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const initialized = useRef(false);
  const [initialSelectionReady, setInitialSelectionReady] = useState(false);
  const session = useLocalSession();
  const list = useSidebarPages(showingArchived, !quickPanel, complete);
  const providers = useProviders();
  const preferences = useSettings();
  const conversation = useConversation(selectedId);
  const [recoveredConnection, setConnection] = useState<ConnectionState>();
  const bootQueries = quickPanel ? [session, providers, preferences] : [session, list, providers, preferences];
  const connection: ConnectionState =
    recoveredConnection ??
    (bootQueries.some((query) => query.isPending)
      ? "loading"
      : bootQueries.some((query) => query.isError && query.data === undefined) || !session.data
        ? "unavailable"
        : "ready");

  useEffect(() => {
    if (
      quickPanel || initialized.current ||
      connection !== "ready" ||
      !list.data ||
      !providers.data ||
      !preferences.data
    )
      return;
    initialized.current = true;
    setSelectedId(list.data.find(conversation => !conversation.project_id)?.id);
    setInitialSelectionReady(true);
  }, [connection, list.data, providers.data, preferences.data, quickPanel]);

  useEffect(() => {
    if (connection !== "ready" || !providers.data || !preferences.data) return;
    const saved = activeModelSetFromWorkspaceSettings(preferences.data, providers.data);
    // Preserve an unfinished provider picker while adopting changes from other windows.
    setActiveModelSet(current => current.some(target => !target.modelId) ? current : saved);
  }, [connection, providers.data, preferences.data?.active_model_set]);

  function setConversationView(view: ConversationView | undefined) {
    if (view) cache.setQueryData(conversationKeys.detail(view.id), view);
  }

  return {
    initialSelectionReady: quickPanel || initialSelectionReady,
    connection,
    setConnection,
    conversations: list.data ?? [],
    sidebarPaging: list.paging,
    providerProfiles: providers.data ?? [],
    settings: preferences.data ?? defaultWorkspaceSettings,
    selectedId,
    setSelectedId,
    selectedIdRef,
    activeModelSet,
    setActiveModelSet,
    history: conversation.history,
    conversationView: selectedId ? conversation.data : undefined,
    conversationError: conversation.error,
    isLoadingConversation: Boolean(selectedId && conversation.isPending),
    setConversationView,
    setSettings: (value: WorkspaceSettings) =>
      cache.setQueryData(settingsKey, value),
  };
}

export type WorkspaceState = ReturnType<typeof useWorkspaceState>;
