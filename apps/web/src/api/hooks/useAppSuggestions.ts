import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
  const groups = useMemo(() => suggestedPanels(
    inventory.data?.enabled ? inventory.data.apps : [],
  ), [inventory.data]);
  const name = requestedAppName(input.instruction);
  const panels = groups.map(group => group.examples);
  const matches = useQuery({
    queryKey: ["chat-app-suggestions", messageId, panels],
    queryFn: ({ signal }) => browserApps.suggestPanels(input.instruction, panels, signal),
    enabled: !name && panels.length > 0,
    retry: false,
    staleTime: Infinity,
  });
  const apps = name
    ? groups.flatMap(group => group.apps.filter(app => app.name.trim().toLowerCase() === name))
    : matches.isSuccess ? matches.data.flatMap(index => groups[index]?.apps ?? []) : [];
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

  return { choices, select, notice, installed: inventory.data?.enabled && !inventory.isError ? inventory.data.apps : [] };
}
