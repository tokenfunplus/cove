import { useContext } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { ArrowUpRight, Lightbulb, Send } from "lucide-react";
import type { BrowserApp } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useAppDraftScope, useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { useAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import { useAppSuggestions } from "@/api/hooks/useAppSuggestions";
import { answerToolsCopy as copy } from "@/messages/answer-tools";
import type { AppSuggestionInput } from "@/lib/chat/app-suggestions";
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
  const { choices: candidates, select, notice } = useAppSuggestions(messageId, input, open);
  const status = notice && <span role="status" className="text-xs text-muted-foreground">{notice}</span>;
  if (!candidates.length) return status || null;
  const choices = candidates.map(({ app, source }) => {
    const duplicate = candidates.some(other => other.app.id !== app.id && other.app.name === app.name);
    const displayName = duplicate ? `${app.name} · ${app.id.slice(-6)}` : app.name;
    return {
      app, source,
      label: source ? copy.sendToApp(displayName) : copy.openApp(displayName),
      description: source ? copy.sendAppDescription(displayName, source.origin) : copy.openAppDescription(displayName),
    };
  });
  const bulb = <Lightbulb aria-hidden="true" strokeWidth={1.5} className="size-3.5 text-amber-800/55 dark:text-amber-300/60" />;
  const single = choices.length === 1 ? choices[0] : undefined;
  return (
    <>
      {single ? (
        <Tooltip content={single.description}>
          <Button type="button" variant="ghost" size="xs" data-app-suggestion="single"
            className="min-w-0 shrink font-medium text-muted-foreground"
            onClick={() => void select(single)}>
            {bulb}<span className="truncate">{single.label}</span>
          </Button>
        </Tooltip>
      ) : (
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon-xs" data-app-suggestion="multiple"
              aria-label={copy.chooseApp} title={copy.chooseApp}>
              {bulb}
            </Button>
          </PopoverTrigger>
          <PopoverContent aria-label={copy.chooseApp} className="w-56 p-1">
            <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{copy.chooseApp}</p>
            {choices.map(choice => {
              const Icon = choice.source ? Send : ArrowUpRight;
              return (
                <Button key={choice.app.id} type="button" variant="ghost" size="sm"
                  className="h-auto min-h-8 w-full justify-start gap-2 whitespace-normal rounded-lg px-2 py-1.5 text-left font-medium"
                  title={choice.description} aria-description={choice.description}
                  onClick={() => void select(choice)}>
                  <Icon aria-hidden="true" className="text-muted-foreground" />
                  <span className="min-w-0 wrap-anywhere">{choice.label}</span>
                </Button>
              );
            })}
          </PopoverContent>
        </Popover>
      )}
      {status}
    </>
  );
}
