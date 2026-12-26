import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { localSuggestions } from "@/api/local-suggestions";
import { useSuggestionPreferences } from "@/lib/suggestion-preferences";
import { getAttachmentSnapshot } from "@/api/generations";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { requestedAppName, suggestedPanels, type AppSuggestionInput } from "@/lib/chat/app-suggestions";
import { answerToolsCopy as copy } from "@/messages/answer-tools";

export function useAppSuggestions(
  messageId: string,
  input: AppSuggestionInput,
  open: (app: BrowserApp, source?: AppSuggestionInput["source"]) => void,
) {
  const inventory = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    staleTime: 30_000,
    retry: false,
  });
  const installed = inventory.data?.enabled && !inventory.isError ? inventory.data.apps : [];
  // Keep a failed panel refresh retryable. select() must still verify the
  // exact installed release before opening it or handing off any text.
  const groups = useMemo(() => suggestedPanels(
    inventory.data?.enabled ? inventory.data.apps : [],
  ), [inventory.data]);
  const name = requestedAppName(input.instruction);
  const panels = groups.map(group => group.examples);
  // Respect the same local corrections after Send. A lexical match can
  // still offer a panel on machines without an installed sentence model.
  const { automatic, revision } = useSuggestionPreferences();
  const scope = input.submitted;
  const check = !!scope && automatic && installed.some((app) => app.enabled);
  const local = useQuery({
    queryKey: ["submitted-app-suggestions", messageId, scope?.projectId, revision,
      installed.map((app) => [app.id, app.releaseId, app.revision, app.enabled])],
    queryFn: async ({ signal }) => {
      if (!scope) return null;
      const result = await localSuggestions.inline(
        scope.conversationId, scope.projectId, input.instruction, true, false, signal,
      );
      return {
        suppressed: result.suppressed,
        ids: result.matches.filter((m) => m.kind === "app").map((m) => m.id),
      };
    },
    enabled: check,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const hidden = check && (local.isPending || local.isError || !!local.data?.suppressed);
  const ids = new Set(check ? local.data?.ids : undefined);
  const localGroups = groups.filter(group => group.apps.some(app => ids.has(app.id)));
  const matches = useQuery({
    queryKey: ["chat-app-suggestions", messageId, panels],
    queryFn: ({ signal }) => browserApps.suggestPanels(input.instruction, panels, signal),
    enabled: !hidden && !name && !localGroups.length && panels.length > 0,
    retry: false,
    staleTime: Infinity,
  });
  const matched = new Set(matches.isSuccess ? matches.data : []);
  const apps = groups.flatMap((group, index) => group.apps.filter((app) =>
    name ? app.name.trim().toLowerCase() === name :
      localGroups.length ? localGroups.length <= 2 && ids.has(app.id) : matched.has(index),
  ));
  const choices = apps.map(app => ({
    app,
    source: !name && app.manifest.views?.accepts?.includes("text/plain") ? input.source ?? input.passage : undefined,
  }));
  const [notice, setNotice] = useState("");
  const selection = useRef(0);
  useEffect(() => () => { selection.current++; }, []);

  async function select({ app, source }: typeof choices[number]) {
    const requestId = ++selection.current;
    setNotice("");
    const refreshed = await inventory.refetch();
    if (selection.current !== requestId) return;
    if (!refreshed.isSuccess) {
      setNotice(copy.checkAppFailed);
      return;
    }
    const fresh = refreshed.data.enabled && refreshed.data.apps.find(candidate => candidate.id === app.id);
    if (!fresh || !fresh.enabled || !fresh.manifest.views?.panel || fresh.releaseId !== app.releaseId ||
        (source && !fresh.manifest.views.accepts?.includes("text/plain"))) {
      setNotice(copy.appUnavailable(app.name));
      return;
    }
    if (source && "documentId" in source) {
      try {
        const doc = await getAttachmentSnapshot(source.batchId, source.documentId);
        if (selection.current !== requestId) return;
        const text = doc.sections.map(s => s.text).join("\n");
        if (!text.trim() || Array.from(text).length > 12000 || doc.retrieval || doc.media_type !== "text/plain") {
          setNotice(copy.appUnavailable(app.name));
          return;
        }
        open(fresh, { origin: "passage", text });
      } catch {
        if (selection.current === requestId) setNotice(copy.checkAppFailed);
      }
      return;
    }
    open(fresh, source);
  }

  return { choices, select, notice, installed, hidden, automatic };
}
