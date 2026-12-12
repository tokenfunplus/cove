import { useContext, useId, useMemo, useState } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { Lightbulb, PanelRightOpen } from "lucide-react";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { useAppDraftScope, useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { useAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import { suggestedPanels, type AppSuggestionInput } from "@/lib/chat/app-suggestions";
import { useWorkspaceActive } from "@/lib/workspace-active";

interface Props {
  messageId: string;
  input: AppSuggestionInput;
}

export function SuggestedAppAction(props: Props) {
  const enabled = useAppSuggestionsPreference();
  const cache = useContext(QueryClientContext);
  const workspace = useAppWorkspace();
  const bind = useAppDraftScope();
  const active = useWorkspaceActive();
  if (!enabled || !active || !cache || !workspace || workspace.panel || !bind) return null;
  return <MatchingPanels key={props.messageId} {...props} open={(app, source) => {
    workspace.open(bind(), app.id, false, source && { instanceId: app.id, releaseId: app.releaseId, source });
  }} />;
}

function MatchingPanels({ messageId, input, open }: Props & {
  open: (app: BrowserApp, source?: AppSuggestionInput["source"]) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const rowId = useId();
  const inventory = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    staleTime: 30_000,
    retry: false,
  });
  const groups = useMemo(() => suggestedPanels(
    inventory.isSuccess && inventory.data.enabled ? inventory.data.apps : [],
  ), [inventory.data, inventory.isSuccess]);
  const panels = groups.map(group => group.examples);
  const result = useQuery({
    queryKey: ["chat-app-suggestions", messageId, panels],
    queryFn: ({ signal }) => browserApps.suggestPanels(input.instruction, panels, signal),
    enabled: panels.length > 0,
    retry: false,
    staleTime: Infinity,
  });
  const apps = result.isSuccess ? result.data.flatMap(index => groups[index]?.apps ?? []) : [];
  if (!apps.length) return null;
  const visible = expanded ? apps : apps.slice(0, 2);
  return (
    <div role="group" aria-label="App ideas" className="mt-3 flex min-w-0 items-start gap-2">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-amber-100/70 text-amber-800 dark:bg-amber-400/10 dark:text-amber-300">
        <Lightbulb aria-hidden="true" className="size-3.5" />
      </span>
      <div className="min-w-0">
        {visible.map((app, index) => {
          const source = app.manifest.views?.accepts?.includes("text/plain") ? input.source : undefined;
          const duplicate = apps.some(other => other.id !== app.id && other.name === app.name);
          const descriptionId = rowId + "-" + index;
          return (
            <div key={app.id} className="flex flex-wrap items-baseline gap-x-2 text-xs leading-5">
              <Button type="button" variant="link" size="none" aria-describedby={descriptionId}
                className="min-h-6 max-w-full gap-1 rounded-sm text-left text-xs font-semibold whitespace-normal text-foreground"
                onClick={() => open(app, source)}>
                <span className="[overflow-wrap:anywhere]">{app.name}{duplicate && " · " + app.id.slice(-6)}</span>
                <PanelRightOpen aria-hidden="true" className="size-3 text-muted-foreground" />
              </Button>
              <span id={descriptionId} className="text-muted-foreground">
                {source ? `Open with this ${source.origin}` : "Open beside chat"}
              </span>
            </div>
          );
        })}
        {apps.length > 2 && <Button type="button" variant="link" size="none" aria-expanded={expanded}
          className="min-h-6 rounded-sm text-xs text-muted-foreground" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer" : `+${apps.length - visible.length} more`}
        </Button>}
      </div>
    </div>
  );
}
