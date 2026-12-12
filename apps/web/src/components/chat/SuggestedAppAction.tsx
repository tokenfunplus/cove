import { useContext, useMemo } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Lightbulb, Send } from "lucide-react";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useAppDraftScope, useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { useAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import { requestedAppName, suggestedPanels, type AppSuggestionInput } from "@/lib/chat/app-suggestions";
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
  const inventory = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    staleTime: 30_000,
    retry: false,
  });
  const groups = useMemo(() => suggestedPanels(
    inventory.isSuccess && inventory.data.enabled ? inventory.data.apps : [],
  ), [inventory.data, inventory.isSuccess]);
  const name = requestedAppName(input.instruction);
  const panels = groups.map(group => group.examples);
  const result = useQuery({
    queryKey: ["chat-app-suggestions", messageId, panels],
    queryFn: ({ signal }) => browserApps.suggestPanels(input.instruction, panels, signal),
    enabled: !name && panels.length > 0,
    retry: false,
    staleTime: Infinity,
  });
  const apps = name
    ? groups.flatMap(group => group.apps.filter(app => app.name.trim().toLowerCase() === name))
    : result.isSuccess ? result.data.flatMap(index => groups[index]?.apps ?? []) : [];
  if (!apps.length) return null;
  const choices = apps.map(app => {
    const source = !name && app.manifest.views?.accepts?.includes("text/plain") ? input.source : undefined;
    const duplicate = apps.some(other => other.id !== app.id && other.name === app.name);
    const displayName = duplicate ? `${app.name} · ${app.id.slice(-6)}` : app.name;
    return {
      app, source,
      label: source ? `Send to ${displayName}` : `Open ${displayName}`,
      description: source ? `Send this ${source.origin} to ${displayName}.` : `Open ${displayName} beside chat.`,
    };
  });
  const bulb = <Lightbulb aria-hidden="true" strokeWidth={1.5} className="size-3.5 text-amber-800/55 dark:text-amber-300/60" />;
  if (choices.length === 1) {
    const [choice] = choices;
    return (
      <Tooltip content={choice.description}>
        <Button type="button" variant="ghost" size="xs" data-app-suggestion="single"
          className="min-w-0 shrink font-medium text-muted-foreground"
          onClick={() => open(choice.app, choice.source)}>
          {bulb}<span className="truncate">{choice.label}</span>
        </Button>
      </Tooltip>
    );
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon-xs" data-app-suggestion="multiple"
          aria-label="Choose an app" title="Choose an app">
          {bulb}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Choose an app" className="w-56 p-1">
        <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Choose an app</p>
        {choices.map(choice => {
          const Icon = choice.source ? Send : ArrowUpRight;
          return (
            <Button key={choice.app.id} type="button" variant="ghost" size="sm"
              className="h-auto min-h-8 w-full justify-start gap-2 whitespace-normal rounded-lg px-2 py-1.5 text-left font-medium"
              title={choice.description} aria-description={choice.description}
              onClick={() => open(choice.app, choice.source)}>
              <Icon aria-hidden="true" className="text-muted-foreground" />
              <span className="min-w-0 wrap-anywhere">{choice.label}</span>
            </Button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
