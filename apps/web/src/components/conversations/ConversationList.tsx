import { ConversationWindow } from "./ConversationWindow";
import { TextLink } from "@/components/ui/text-link";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { cn } from "@/lib/utils";
import { workspaceStyles } from "@/styles/workspace";
import { primitivesStyles } from "@/styles/primitives";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { groupConversations } from "@/components/conversations/group-conversations";
import { englishConversationCopy, type ApplicationCopy } from "@/messages";
import { type Conversation, type ConversationSearchFilter, type ConversationSearchResult } from "@cove/api-contract";
import { HistoryToolbar } from "./HistoryToolbar";
import { conversationKind, defaultHistoryFilters, filterHistory, historyCounts, historyQueryFilter, type HistoryFilters } from "./history-filters";
import { historyCopy } from "@/messages/history";
import { historyStyles } from "@/styles/history";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import {
  Archive,
  Globe,
  MessageCircleMore,
  MessageCircle,
  MessagesSquare,
  MoreHorizontal,
  Search,
  Settings2,
  Shield,
  Plus,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

const browserActivity = new Intl.DateTimeFormat("en", {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function ConversationList({
  conversations,
  paging,
  searchQuery,
  onSearchQueryChange,
  searchResults,
  searchPending = false,
  searchFailed = false,
  selectedId,
  showingArchived = false,
  onSelect,
  onCreate,
  onRename,
  onPin,
  onArchive,
  onDownload,
  onMoveToProject,
  onDelete,
  onShowArchived,
  onOpenSettings,
  onOpenPrivacyStatus,
  revealSearch,
  deleteDisabled = false,
  copy = englishConversationCopy,
  navigation,
  themeToggle,
  historyFilters,
  historyQueryFilters,
  onHistoryFiltersChange,
}: {
  navigation?: ReactNode;
  themeToggle?: ReactNode;
  historyFilters?: HistoryFilters;
  historyQueryFilters?: ConversationSearchFilter;
  onHistoryFiltersChange?: (filters: HistoryFilters) => void;
  conversations: Conversation[];
  paging?: { pending: boolean; failed: boolean; load: () => void };
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  searchResults?: ConversationSearchResult[];
  searchPending?: boolean;
  searchFailed?: boolean;
  selectedId: string | undefined;
  showingArchived?: boolean;
  onSelect: (id: string, messageId?: string) => void;
  onCreate?: () => void;
  onRename?: (conversation: Conversation) => void;
  onPin?: (conversation: Conversation) => void;
  onArchive?: (conversation: Conversation) => void;
  onDownload?: (conversation: Conversation) => void;
  onMoveToProject?: (conversation: Conversation) => void;
  onDelete?: (id: string) => void;
  onShowArchived?: (archived: boolean) => void;
  onOpenSettings?: () => void;
  onOpenPrivacyStatus?: () => void;
  revealSearch?: () => void;
  deleteDisabled?: boolean;
  copy?: ApplicationCopy;
}) {
  const active = useWorkspaceActive();
  const [localQuery, setQuery] = useState("");
  const [localFilters, setLocalFilters] = useState(defaultHistoryFilters);
  const filters = historyFilters ?? localFilters;
  const filtering = filters.kind !== "all" || filters.activity !== "all";
  function changeFilters(value: HistoryFilters) {
    setLocalFilters(value);
    onHistoryFiltersChange?.(value);
  }
  const query = searchQuery ?? localQuery;
  function changeQuery(value: string) {
    setQuery(value);
    onSearchQueryChange?.(value);
  }
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearch = useCallback(() => {
    if (revealSearch) {
      revealSearch();
      requestAnimationFrame(() => searchRef.current?.focus());
    } else {
      searchRef.current?.focus();
    }
  }, [revealSearch]);
  useEffect(() => {
    if (!active) return;
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (!event.defaultPrevented && !event.isComposing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        const dialog = document.querySelector(
          '[aria-modal="true"], [role="dialog"]',
        );
        if (dialog && !dialog.contains(searchRef.current)) return;
        event.preventDefault();
        focusSearch();
      }
    }
    if (typeof window !== "undefined")
      window.addEventListener("keydown", handleKeyDown);
    return () => {
      if (typeof window !== "undefined")
        window.removeEventListener("keydown", handleKeyDown);
    };
  }, [active, focusSearch]);
  const normalizedQuery = query.trim().toLowerCase();
  const matchingConversations = normalizedQuery
    ? searchResults ?? conversations.filter((conversation) =>
        conversation.title.toLowerCase().includes(normalizedQuery),
      )
    : conversations;
  const scope = historyQueryFilters ?? historyQueryFilter(filters);
  const dated = filterHistory(matchingConversations, { updatedAfter: scope.updatedAfter });
  const visibleConversations = filterHistory(dated, { kind: scope.kind });
  const groups = groupConversations(visibleConversations, !showingArchived);
  const matches = new Map((normalizedQuery ? searchResults ?? [] : []).map((result) => [result.id, result]));

  return (
    <div
      className={workspaceStyles.conversationListShell}
      data-workspace-region="conversation-list"
    >
      <div className="conversation-list__header">
        <Button
          aria-label={copy.newConversation}
          title={copy.newConversation}
          className={workspaceStyles.conversationList_new}
          disabled={deleteDisabled}
          onClick={onCreate}
          type="button"
        >
          <Plus aria-hidden="true" className="size-[17px] rounded-full bg-primary-foreground p-0.5 text-primary" strokeWidth={2.5} />
          <span>{copy.newChat}</span>
        </Button>
      </div>
      {revealSearch && (
        <Button
          type="button"
          variant="ghost"
          className={workspaceStyles.conversationList_searchToggle}
          aria-label={copy.searchPlaceholder}
          title={copy.searchPlaceholder}
          onClick={focusSearch}
        >
          <Search aria-hidden="true" />
        </Button>
      )}
      <div className={workspaceStyles.conversationList_search}>
        <label className={workspaceStyles.conversationList_searchLabel}>
          <Search aria-hidden="true" className="size-[17px] shrink-0 text-muted-foreground" strokeWidth={1.75} />
          <Input
            aria-label={copy.searchPlaceholder}
            aria-keyshortcuts="Meta+K Control+K"
            className={workspaceStyles.conversationList_searchInput}
            onChange={(event) => changeQuery(event.target.value)}
            placeholder={historyCopy.search}
            ref={searchRef}
            type="text"
            maxLength={256}
            value={query}
          />
          {!query && <kbd aria-hidden="true" className="pointer-coarse:hidden">⌘K</kbd>}
        </label>
        {query && (
          <Button
            type="button" variant="ghost" size="icon-xs" aria-label={historyCopy.clearSearch}
            onClick={() => { changeQuery(""); searchRef.current?.focus(); }}
          >
            <X aria-hidden="true" className="size-3.5" />
          </Button>
        )}
      </div>
      {navigation}
      <HistoryToolbar
        filters={filters}
        onChange={changeFilters}
        count={visibleConversations.length}
        counts={normalizedQuery ? undefined : historyCounts(dated)}
        pending={Boolean(normalizedQuery) && searchPending}
        archived={showingArchived}
      />
      {normalizedQuery && (searchPending || searchFailed) ? (
        <p className={workspaceStyles.conversationList_empty} role="status">
          {searchFailed ? copy.searchFailed : copy.searchingConversations}
        </p>
      ) : filtering && visibleConversations.length === 0 ? (
        <div className={historyStyles.empty} role="status">
          <p>{historyCopy.empty}</p>
          <Button size="xs" type="button" variant="outline" onClick={() => changeFilters(defaultHistoryFilters)}>{historyCopy.reset}</Button>
        </div>
      ) : conversations.length === 0 && !normalizedQuery ? (
        <p className={workspaceStyles.conversationList_empty}>
          {copy.noConversations}
        </p>
      ) : visibleConversations.length === 0 ? (
        <p className={workspaceStyles.conversationList_empty}>
          {copy.searchNoResults}
        </p>
      ) : (
        <nav
          className={workspaceStyles.conversationList}
          aria-label={copy.chats}
        >
          {groups.map((group) => (
            <Disclosure
              defaultOpen
              className={workspaceStyles.conversationList_group}
              key={`${group.id}:${showingArchived}:${filters.kind}:${filters.activity}:${normalizedQuery}`}
            >
              <DisclosureTrigger className={workspaceStyles.conversationList_sectionLabel}>
                {group.label(copy)}
                <span className={historyStyles.groupCount}>{group.conversations.length}</span>
              </DisclosureTrigger>
              <DisclosureContent>
                <ConversationWindow rows={group.conversations} selected={selectedId}>
                {(conversation) => {
                  const kind = conversationKind(conversation);
                  const match = matches.get(conversation.id);
                  const Icon = kind === "browser" ? Globe : kind === "debate" ? MessagesSquare : MessageCircle;
                  return (
                    <div
                      className={workspaceStyles.conversationRow}
                      key={conversation.id}
                      data-kind={kind}
                    >
                      <Button
                        variant="ghost"
                        title={conversation.title}
                        className={cn(
                          workspaceStyles.conversation,
                          conversation.id === selectedId
                            ? "conversation conversation--selected"
                            : "conversation",
                        )}
                        aria-current={
                          conversation.id === selectedId ? "page" : undefined
                        }
                        onClick={() => onSelect(conversation.id, match?.turn_message_id ?? match?.message_id)}
                        type="button"
                      >
                        <span className="flex w-full min-w-0 flex-col items-start gap-0.5">
                          <span className={historyStyles.rowTitle}>
                            <Icon className={historyStyles.rowIcon} aria-hidden="true" />
                            <span className={cn(workspaceStyles.conversation_title, "min-w-0 max-w-full")}>{conversation.title}</span>
                          </span>
                          {kind === "browser" && <span className={historyStyles.status}>
                            {historyCopy.browser}
                            <span aria-hidden="true">·</span>
                            <time dateTime={conversation.updated_at} className="truncate tabular-nums">
                              {browserActivity.format(new Date(conversation.updated_at))}
                            </time>
                          </span>}
                          {kind === "debate" && <span className={historyStyles.status}>
                            <span className={cn(historyStyles.dot, (conversation.debate_status === "running" || conversation.debate_status === "pausing") && historyStyles.activeDot)} aria-hidden="true" />
                            <span>{conversation.debate_status ? historyCopy.status[conversation.debate_status] : historyCopy.debate}{conversation.debate_round ? ` · Round ${conversation.debate_round}` : ""}</span>
                          </span>}
                          {match?.excerpt ? (
                            <span className="line-clamp-2 w-full whitespace-normal pl-[25px] text-left text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">
                              {match.role === "user" ? copy.you : copy.assistant}: {match.excerpt}
                            </span>
                          ) : null}
                        </span>
                      </Button>
                      {onRename || onPin || onArchive || onDownload || onMoveToProject || onDelete ? (
                        <ConversationActions
                          className={historyStyles.rowActions}
                          conversation={conversation}
                          disabled={deleteDisabled}
                          onArchive={onArchive}
                          onDelete={onDelete}
                          onMoveToProject={onMoveToProject}
                          onDownload={onDownload}
                          onPin={onPin}
                          onRename={onRename}
                          copy={copy}
                        />
                      ) : null}
                    </div>
                  );
                }}
                </ConversationWindow>
              </DisclosureContent>
            </Disclosure>
          ))}
          {paging && !normalizedQuery && (
            <Button type="button" variant="ghost" size="sm" className="w-full" disabled={paging.pending} onClick={paging.load}>
              {paging.pending ? "Loading…" : paging.failed ? "Retry loading chats" : "Load more chats"}
            </Button>
          )}
        </nav>
      )}
      {normalizedQuery && visibleConversations.length === 50 ? (
        <p className={workspaceStyles.conversationList_empty}>{copy.searchResultLimit}</p>
      ) : null}
      <div className={workspaceStyles.conversationList_footer}>
        <div className={workspaceStyles.conversationList_footerRow}>
          {onShowArchived && (
            <Button
              variant="ghost"
              aria-label={showingArchived ? copy.allChats : copy.archivedChats}
              title={showingArchived ? copy.allChats : copy.archivedChats}
              aria-pressed={showingArchived}
              className={workspaceStyles.conversationList_archiveToggle}
              onClick={() => onShowArchived(!showingArchived)}
              type="button"
            >
              <Archive aria-hidden="true" />
              <span>{showingArchived ? copy.allChats : copy.archivedChats}</span>
            </Button>
          )}
          {onOpenPrivacyStatus && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.privacyStatus}
              title={copy.privacyStatus}
              className={workspaceStyles.conversationList_privacy}
              onClick={onOpenPrivacyStatus}
              type="button"
            >
              <Shield aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className={workspaceStyles.conversationList_footerRow}>
          <Button
            variant="ghost"
            aria-label={copy.settingsNav}
            title={copy.settingsNav}
            className={workspaceStyles.conversationList_settings}
            onClick={onOpenSettings}
            type="button"
          >
            <Settings2 aria-hidden="true" />
            <span>{copy.settings}</span>
          </Button>
          <TextLink
            className={workspaceStyles.conversationList_feedback}
            title={copy.feedback}
            aria-label={copy.feedback}
            href="https://github.com/tokenfunplus/cove/issues/new/choose"
            rel="noreferrer"
            target="_blank"
          >
            <MessageCircleMore aria-hidden="true" className="size-4" />
          </TextLink>
          {themeToggle}
        </div>
      </div>
    </div>
  );
}

export function ConversationActions({
  className,
  conversation,
  disabled,
  onRename,
  onPin,
  onArchive,
  onDownload,
  onMoveToProject,
  onDelete,
  copy,
}: {
  className?: string;
  conversation: Conversation;
  disabled: boolean;
  onRename?: (conversation: Conversation) => void;
  onPin?: (conversation: Conversation) => void;
  onArchive?: (conversation: Conversation) => void;
  onDownload?: (conversation: Conversation) => void;
  onMoveToProject?: (conversation: Conversation) => void;
  onDelete?: (id: string) => void;
  copy: ApplicationCopy;
}) {
  return (
    <Menu as="div" className={cn(workspaceStyles.conversationActions, className)}>
      <MenuButton
        as={Button}
        variant="ghost"
        aria-label={`${copy.conversationActions}: ${conversation.title}`}
        className={workspaceStyles.conversationActions_trigger}
        disabled={disabled}
        type="button"
      >
        <MoreHorizontal aria-hidden="true" size={17} strokeWidth={2} />
      </MenuButton>
      <MenuItems
        anchor="bottom end"
        portal
        className={primitivesStyles.conversationActions_menu}
        transition
      >
        {onPin ? (
          <MenuItem>
            <Button
              variant="ghost"
              onClick={() => onPin(conversation)}
              type="button"
            >
              {conversation.pinned
                ? copy.unpinConversation
                : copy.pinConversation}
            </Button>
          </MenuItem>
        ) : null}
        {onRename ? (
          <MenuItem>
            <Button
              variant="ghost"
              onClick={() => onRename(conversation)}
              type="button"
            >
              {copy.renameConversation}
            </Button>
          </MenuItem>
        ) : null}
        {onArchive ? (
          <MenuItem>
            <Button
              variant="ghost"
              onClick={() => onArchive(conversation)}
              type="button"
            >
              {conversation.archived
                ? copy.unarchiveConversation
                : copy.archiveConversation}
            </Button>
          </MenuItem>
        ) : null}
        {onMoveToProject ? (
          <MenuItem><Button variant="ghost" type="button" onClick={() => onMoveToProject(conversation)}>Move to project</Button></MenuItem>
        ) : null}
        {onDownload ? (
          <MenuItem>
            <Button
              variant="ghost"
              onClick={() => onDownload(conversation)}
              type="button"
            >
              {copy.downloadConversation}
            </Button>
          </MenuItem>
        ) : null}
        {onDelete ? (
          <MenuItem>
            <Button
              variant="ghost"
              className={primitivesStyles.conversationActions_delete}
              onClick={() => onDelete(conversation.id)}
              type="button"
            >
              {copy.deleteConversation}
            </Button>
          </MenuItem>
        ) : null}
      </MenuItems>
    </Menu>
  );
}
