import { useStudio } from "../studio/StudioContext";
import { TextLink } from "@/components/ui/text-link";
import { Button } from "@/components/ui/button";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { FolderClosed, LayoutGrid, GalleryVerticalEnd } from "lucide-react";
import { workspaceStyles } from "@/styles/workspace";
import { cn } from "@/lib/utils";
import { CoveMark } from "@/components/ui/CoveMark";
import { ConversationList } from "@/components/conversations/ConversationList";
import { SidebarToggle } from "@/components/layout/SidebarToggle";
import { WorkspaceThemeToggle } from "@/components/layout/WorkspaceThemeToggle";
import { Dialog, DialogOverlay, DialogContent } from "@/components/ui/dialog";

import { type ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";

type Props = { workspace: ChatWorkspace; revealHidden?: () => void };

export function WorkspaceSidebar({ workspace, revealHidden }: Props) {
  const {
    copy,
    focusMode,
    exitFocusMode,
    narrowLayout,
    mobileSidebarOpen,
    sidebarCollapsed,
    setMobileSidebarOpen,
    setSidebarCollapsed,
    conversations,
    conversationSearch,
    conversationSearchQuery,
    setConversationSearchQuery,
    selectedId,
    showingArchived,
    handleSelectConversation,
    handleCreateConversation,
    setRenameTarget,
    handleUpdateConversation,
    handleRequestDownload,
    handleDeleteConversation,
    handleConversationListMode,
    setSettingsEntry,
    setPrivacyStatusOpen,
    isSending,
  } = workspace;
  const studio = useStudio();
  const hidden = focusMode || Boolean(revealHidden);
  const projectsActive = Boolean(workspace.projectPage || workspace.conversationView?.project_id);
  const sidebarContents = (
    <>
      <div className={workspaceStyles.workspaceSidebar_brand}>
        <div className={workspaceStyles.workspaceSidebar_identity}>
          <div className={workspaceStyles.brandMark} aria-hidden="true">
            <CoveMark />
          </div>
          <div>
            <strong>Cove</strong>
            <p className="sr-only">{copy.privateLocalFirst}</p>
          </div>
        </div>
        <SidebarToggle
          collapsed={narrowLayout ? !mobileSidebarOpen : sidebarCollapsed}
          onToggle={() =>
            narrowLayout
              ? setMobileSidebarOpen(false)
              : setSidebarCollapsed((current) => !current)
          }
          copy={copy}
        />
      </div>
      <ConversationList
        paging={workspace.sidebarPaging}
        navigation={
          <nav aria-label="Workspace" className={workspaceStyles.workspaceNavigation}>
            <Button
              variant="ghost"
              type="button"
              aria-label="Projects"
              title="Projects"
              aria-current={projectsActive ? "page" : undefined}
              className={workspaceStyles.projectNavigation}
              onClick={() => {
                exitFocusMode();
                workspace.handleOpenProject();
                setMobileSidebarOpen(false);
              }}
            >
              <FolderClosed aria-hidden="true" />
              <span>Projects</span>
            </Button>
            {studio && (
              <Button
                type="button"
                variant="ghost"
                title="Cove Studio"
                aria-label="Cove Studio"
                className={workspaceStyles.projectNavigation}
                onClick={() => {
                  setMobileSidebarOpen(false);
                  studio.open("recent");
                }}
              >
                <GalleryVerticalEnd aria-hidden="true" />
                <span>Studio</span>
              </Button>
            )}
            <Button asChild variant="ghost" className={workspaceStyles.projectNavigation}>
              <TextLink
                href="/apps"
                aria-label="Mini Apps"
                title="Mini Apps"
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  navigateWorkspace("/apps");
                }}
              >
                <LayoutGrid aria-hidden="true" />
                <span>Mini Apps</span>
              </TextLink>
            </Button>
          </nav>
        }
        themeToggle={
          !narrowLayout && !sidebarCollapsed && !focusMode && (
            <WorkspaceThemeToggle
              className={workspaceStyles.conversationList_theme}
              theme={workspace.settings.theme}
              appearance={workspace.appearance}
              onToggleTheme={() => void workspace.handleToggleTheme()}
              copy={copy}
            />
          )
        }
        onMoveToProject={conversation => {workspace.setProjectMoveTarget(conversation);setMobileSidebarOpen(false);}}
        revealSearch={
          hidden || (!narrowLayout && sidebarCollapsed)
            ? () => {
                if (focusMode) exitFocusMode();
                if (revealHidden) revealHidden();
                else setSidebarCollapsed(false);
              }
            : undefined
        }
        conversations={conversations.filter(conversation => !conversation.project_id)}
        historyFilters={workspace.historyFilters}
        historyQueryFilters={workspace.historyQueryFilters}
        onHistoryFiltersChange={workspace.setHistoryFilters}
        searchQuery={conversationSearchQuery}
        onSearchQueryChange={setConversationSearchQuery}
        searchResults={conversationSearch.results.filter(conversation => !conversation.project_id)}
        searchPending={conversationSearch.pending}
        searchFailed={conversationSearch.failed}
        selectedId={workspace.projectPage ? undefined : selectedId}
        showingArchived={showingArchived}
        onSelect={(id, messageId) => {void handleSelectConversation(id, messageId);}}
        onCreate={() => void handleCreateConversation()}
        onRename={(conversation) => {
          setRenameTarget(conversation);
          setMobileSidebarOpen(false);
        }}
        onPin={(conversation) =>
          void handleUpdateConversation(conversation.id, {
            pinned: !conversation.pinned,
          })
        }
        onArchive={(conversation) =>
          void handleUpdateConversation(conversation.id, {
            archived: !conversation.archived,
          })
        }
        onDownload={(conversation) => {
          void handleRequestDownload(conversation.id);
          setMobileSidebarOpen(false);
        }}
        onDelete={handleDeleteConversation}
        onShowArchived={(archived) => void handleConversationListMode(archived)}
        onOpenSettings={() => {
          setSettingsEntry("general");
          setMobileSidebarOpen(false);
        }}
        onOpenPrivacyStatus={() => {
          setPrivacyStatusOpen(true);
          setMobileSidebarOpen(false);
        }}
        deleteDisabled={isSending}
        copy={{ ...copy, noConversations: conversations.some(conversation => conversation.project_id) ? "Project chats are in Projects" : copy.noConversations }}
      />
    </>
  );
  return narrowLayout ? (
    <Dialog
      label={copy.chats}
      className={workspaceStyles.mobileSidebarDialog}
      open={mobileSidebarOpen && !focusMode}
      onClose={() => setMobileSidebarOpen(false)}
    >
      <DialogOverlay className={workspaceStyles.mobileSidebarDialog_backdrop} />
      <DialogContent
        className={cn(
          workspaceStyles.conversationSidebar,
          workspaceStyles.mobileSidebarDialog_panel,
          "conversation-sidebar--nearai",
        )}
        id="conversation-sidebar"
      >
        {sidebarContents}
      </DialogContent>
    </Dialog>
  ) : (
    <aside
      className={cn(
        workspaceStyles.conversationSidebar,
        `conversation-sidebar conversation-sidebar--nearai${sidebarCollapsed ? " conversation-sidebar--collapsed" : ""}`,
        hidden && "hidden",
      )}
      hidden={hidden}
      id="conversation-sidebar"
    >
      {sidebarContents}
    </aside>
  );
}
