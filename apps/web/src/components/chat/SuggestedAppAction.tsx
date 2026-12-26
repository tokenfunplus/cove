import { chatPanelMode } from "@/lib/chat/app-suggestions";
import { useContext, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { SuggestionLight } from "./SuggestionLight";
import { ArrowUpRight, Send } from "lucide-react";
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

import { declaredAction } from "../tasks/task-capabilities";
import { useSubmittedTask } from "../tasks/use-submitted-task";

interface Props {
  onOpenLive?: (app: BrowserApp) => void;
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
  return (
    <MatchingPanels
      key={props.messageId}
      {...props}
      open={(app, source) => {
        workspace.open(
          bind(),
          app.id,
          false,
          source && { instanceId: app.id, releaseId: app.releaseId, source },
        );
      }}
    />
  );
}

function MatchingPanels({
  messageId,
  input,
  onOpenLive,
  open,
}: Props & {
  open: (app: BrowserApp, source?: AppSuggestionInput["source"]) => void;
}) {
  const {
    choices: candidates,
    select,
    notice,
    installed,
    hidden,
    automatic,
  } = useAppSuggestions(messageId, input, open);
  const [menu, setMenu] = useState(false);
  const task = useSubmittedTask(
    messageId,
    input,
    installed,
    automatic,
    (app) => void select({ app, source: undefined }),
  );
  if (hidden || task.hidden) return null;
  const status = notice && (
    <span role="status" className="text-xs text-muted-foreground">
      {notice}
    </span>
  );
  const choices = candidates
    .filter(({ app }) => !task.content && (!task.step || !declaredAction(app, task.step)))
    .map(({ app, source }) => {
      const duplicate = candidates.some((other) => other.app.id !== app.id && other.app.name === app.name);
      const displayName = duplicate ? `${app.name} · ${app.id.slice(-6)}` : app.name;
      return {
        app,
        source,
        displayName,
        label: source ? copy.sendToApp(displayName) : copy.openApp(displayName),
        description: source
          ? copy.sendAppDescription(displayName, source.origin)
          : copy.openAppDescription(displayName),
      };
    });
  if (!choices.length && !task.content) return status || null;
  if (!choices.length && task.start) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        data-app-suggestion="task"
        aria-label={task.title}
        title={task.title}
        onClick={task.start}
      >
        <SuggestionLight active />
      </Button>
    );
  }
  const bulb = <SuggestionLight />;
  const live = onOpenLive ? choices.filter(({ app }) => chatPanelMode(app)) : [];
  const single = !live.length && !task.content && choices.length === 1 ? choices[0] : undefined;
  const title = task.title ?? copy.chooseApp;
  return (
    <>
      {single ? (
        <Tooltip content={single.description}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-app-suggestion="single"
            className="min-w-0 shrink font-medium text-muted-foreground"
            onClick={() => void select(single)}
          >
            {bulb}
            <span className="truncate">{single.label}</span>
          </Button>
        </Tooltip>
      ) : (
        <Popover open={menu} onOpenChange={setMenu}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              data-app-suggestion="multiple"
              aria-label={title}
              title={title}
            >
              <SuggestionLight active={!!task.content} />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align={task.content ? "center" : "end"}
            aria-label={title}
            className={
              task.content
                ? "z-70 max-h-[var(--radix-popover-content-available-height)] w-[min(400px,calc(100vw-28px))] overflow-y-auto rounded-2xl p-2"
                : "w-56 p-1"
            }
            onInteractOutside={(event) => {
              if (event.target instanceof Element && event.target.closest("[data-slot=dialog-portal]"))
                event.preventDefault();
            }}
          >
            {task.content ?? (
              <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{copy.chooseApp}</p>
            )}
            {live.map(({ app, displayName }) => (
              <Button
                key={"live-" + app.id}
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto min-h-8 w-full justify-start whitespace-normal text-left"
                onClick={() => {
                  setMenu(false);
                  onOpenLive?.(app);
                }}
              >
                <span className="wrap-anywhere">
                  Open {displayName} in chat
                </span>
              </Button>
            ))}
            {choices.map((choice) => {
              const Icon = choice.source ? Send : ArrowUpRight;
              return (
                <Button
                  key={choice.app.id}
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-auto min-h-8 w-full justify-start gap-2 whitespace-normal rounded-lg px-2 py-1.5 text-left font-medium"
                  title={choice.description}
                  aria-description={choice.description}
                  onClick={() => void select(choice)}
                >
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
