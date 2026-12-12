import { useContext, useId, useMemo, useState } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { Lightbulb } from "lucide-react";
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
    <div role="group" aria-label="App ideas" className="mt-2 flex min-w-0 items-center gap-1.5 text-xs">
      <Lightbulb aria-hidden="true" strokeWidth={1.5}
        className="size-3.5 shrink-0 text-amber-800/50 dark:text-amber-300/55" />
      <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto whitespace-nowrap p-0.5">
        {visible.map((app, index) => {
          const source = app.manifest.views?.accepts?.includes("text/plain") ? input.source : undefined;
          const duplicate = apps.some(other => other.id !== app.id && other.name === app.name);
          const label = duplicate ? `${app.name} · ${app.id.slice(-6)}` : app.name;
          const descriptionId = source ? rowId + "-" + index : undefined;
          return (
            <div key={app.id} className="flex max-w-full shrink-0 items-center gap-1">
              {index > 0 && <span aria-hidden="true" className="mr-0.5 text-muted-foreground/60">·</span>}
              <Button
                type="button"
                variant="link"
                size="none"
                aria-describedby={descriptionId}
                className="min-h-6 min-w-0 shrink rounded-sm px-0.5 text-xs font-medium text-foreground/85 hover:text-foreground focus-visible:ring-2"
                onClick={() => open(app, source)}
              >
                <span className="truncate" title={label}>{label}</span>
              </Button>
              {source && (
                <span id={descriptionId} className="shrink-0 text-muted-foreground">
                  (with this {source.origin})
                </span>
              )}
            </div>
          );
        })}
        {apps.length > 2 && <Button type="button" variant="link" size="none" aria-expanded={expanded}
          className="min-h-6 rounded-sm px-0.5 text-xs font-normal text-muted-foreground focus-visible:ring-2" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer" : `+${apps.length - visible.length} more`}
        </Button>}
      </div>
    </div>
  );
}
