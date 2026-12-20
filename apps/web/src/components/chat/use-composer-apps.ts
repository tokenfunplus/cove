import { useRef, useState, type KeyboardEvent } from "react";
import { useAppWorkspace, useAppDraftScope } from "@/components/browserapps/AppWorkspaceContext";
import { useAppDraftTarget } from "@/components/browserapps/use-app-draft-target";
import { mentionAt } from "@/lib/browser-app-workspace";
import type { MiniAppTurnScope } from "@cove/api-contract";
import { appDiscoveryIntent, type chatApps } from "./AppDiscovery";
import type { ComposerProps } from "./ChatComposer";

type Inputs = Pick<ComposerProps,
  "view" | "quickPanel" | "isSending" | "navigationBusy" | "attachmentDraft" |
  "onDraftChange" | "activeModelSet" | "webSearch" | "profiles" | "onSend"
> & { draft: string };

export function useComposerApps({
  view, quickPanel, draft, isSending, navigationBusy, attachmentDraft, onDraftChange, activeModelSet, webSearch, profiles, onSend,
}: Inputs) {
  const appWorkspace = useAppWorkspace();
  const scope = useAppDraftScope();
  const bindLocalAppDraft = useAppDraftTarget({
    id: view.id,
    draft,
    busy: isSending || !!navigationBusy,
    change: onDraftChange,
    addContext: attachmentDraft?.addAppContext,
  });
  const bindAppDraft=scope??bindLocalAppDraft;
  const [caret, setCaret] = useState(-1);
  const [dismissedMention, setDismissedMention] = useState("");
  const mentionKeyboard = useRef<
    ((event: KeyboardEvent<HTMLTextAreaElement>) => boolean) | null
  >(null);
  const mention =
    !quickPanel && appWorkspace && !isSending && !navigationBusy && caret >= 0
      ? mentionAt(draft, caret)
      : undefined;
  const mentionVisible =
    mention && dismissedMention !== `${mention.start}:${mention.query}`;
  const [appsOpen, setAppsOpen] = useState(false);
  const [discoveryPrompt, setDiscoveryPrompt] = useState(false);
  const [initialApp, setInitialApp] = useState<string>();
  const [availableApps, setAvailableApps] = useState<
    ReturnType<typeof chatApps>
  >([]);
  function openApps(instance?: string) {
    if (!quickPanel && appWorkspace) {
      appWorkspace.open(bindAppDraft(), instance);
      return;
    }
    setInitialApp(instance);
    setAppsOpen(true);
  }
  function closeApps() {
    setAppsOpen(false);
    setInitialApp(undefined);
    setDiscoveryPrompt(false);
  }

  const [appTurn, setAppTurn] = useState<{
    conversation: string;
    name: string;
    scope: MiniAppTurnScope;
  }>();
  const selectedApp = appTurn?.conversation === view.id ? appTurn : undefined;
  const appTargetAllowed =
    activeModelSet.length === 1 &&
    !webSearch?.enabled &&
    profiles.some((profile) => profile.id === activeModelSet[0].providerId);
  function submit() {
    if (selectedApp) {
      onSend(selectedApp.scope, () =>
        setAppTurn((current) =>
          current === selectedApp ? undefined : current,
        ),
      );
    } else {
      const { matches, discover } = appDiscoveryIntent(draft, availableApps);
      if (!quickPanel && discover) {
        setDiscoveryPrompt(true);
        openApps(matches.length === 1 ? matches[0].instance.id : undefined);
        return;
      }
      onSend();
    }
  }
  return {
    appWorkspace, bindAppDraft, mention, mentionVisible, mentionKeyboard, setCaret,
    setDismissedMention, selectedApp, setAppTurn, appTargetAllowed, appsOpen,
    openApps, closeApps, discoveryPrompt, initialApp, availableApps, setAvailableApps, submit,
  };
}
