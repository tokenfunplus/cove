import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import { Ellipsis, MessagesSquare, PanelRightOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNarrowLayout } from "@/hooks/use-media-query";
import { answerToolsCopy } from "@/messages/answer-tools";
import { workspaceStyles } from "@/styles/workspace";

export function ChatHeaderActions({
  disableDebate, newDebate, toolsOpen, toolsBusy, toggleTools, showNewDebate,
}: {
  disableDebate: boolean;
  newDebate: () => void;
  toolsOpen: boolean;
  toolsBusy: boolean;
  toggleTools: () => void;
  showNewDebate: boolean;
}) {
  const narrow = useNarrowLayout("(width < 900px)");
  const working = toolsBusy && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-primary" />;
  const actions = [
    { label: "New debate", icon: MessagesSquare, onClick: newDebate, disabled: disableDebate, hidden: !narrow && !showNewDebate },
    { label: answerToolsCopy.title, icon: PanelRightOpen, onClick: toggleTools, expanded: toolsOpen },
  ];
  const buttons = actions.map(({ label, icon: Icon, onClick, disabled, expanded, hidden }) => {
    if (hidden) return null;
    const button = (
      <Button
        key={label}
        type="button"
        variant="ghost"
        size={narrow ? "sm" : "icon-sm"}
        title={label}
        aria-expanded={expanded}
        className={narrow ? workspaceStyles.chatActionItem : "relative aria-expanded:text-primary"}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon aria-hidden="true" />
        <span className={narrow ? undefined : "sr-only"}>{label}{expanded !== undefined && toolsBusy && " · Working…"}</span>
        {!narrow && expanded !== undefined && working}
      </Button>
    );
    return narrow ? <MenuItem key={label}>{button}</MenuItem> : button;
  });
  if (!narrow) return buttons;
  return (
    <Menu>
      <MenuButton as={Button} type="button" size="icon-sm" variant="ghost"
        className="relative" aria-label="More chat actions">
        <Ellipsis aria-hidden="true" />
        {working}
      </MenuButton>
      <MenuItems anchor="bottom end" className={workspaceStyles.chatActionsMenu}>
        {buttons}
      </MenuItems>
    </Menu>
  );
}
