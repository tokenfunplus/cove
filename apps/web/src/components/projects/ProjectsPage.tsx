import { LoadingStatus } from "@/components/ui/loading-status";
import { useStudio } from "../studio/StudioContext";
import { Textarea } from "@/components/ui/textarea";
import { Disclosure, DisclosureTrigger, DisclosureContent } from "@/components/ui/disclosure";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import type {
  Project,
  Conversation,
  ConversationSearchResult,
} from "@cove/api-contract";
import {
  ArrowLeft,
  Archive,
  ArrowRight,
  BookOpen,
  StickyNote,
  FileText,
  FolderClosed,
  MessageCircle,
  PanelsTopLeft,
  PanelLeft,
  MoreHorizontal,
  Plus,
  Pin,
  Search,
} from "lucide-react";
import { getProject, getProjects, projectKeys } from "@/api/projects";
import { searchConversations } from "@/api/conversations";
import { useConversations } from "@/api/hooks/useConversations";
import { conversationKeys } from "@/api/queryKeys";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import { ConversationActions } from "@/components/conversations/ConversationList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WorkspaceToast } from "@/components/layout/WorkspaceToast";
import { workspaceStyles } from "@/styles/workspace";
import { primitivesStyles } from "@/styles/primitives";

export function ProjectsPage({ workspace: w }: { workspace: ChatWorkspace }) {
  return (
    <section
      className="min-h-0 flex-1 overflow-y-auto"
      aria-label="Project workspace"
    >
      {w.feedback && (
        <WorkspaceToast feedback={w.feedback} onDismiss={w.setFeedback} />
      )}
      <div className="mx-auto w-full max-w-6xl px-5 py-4 sm:px-10 sm:py-6">
        <div className="mb-6 -mx-3 flex flex-wrap items-center text-muted-foreground">
          {w.narrowLayout && (
            <Button variant="ghost" size="sm" onClick={() => w.setMobileSidebarOpen(true)}>
              <PanelLeft aria-hidden="true" /> Menu
            </Button>
          )}
          {w.projectPage?.projectId && (
            <Button variant="ghost" size="sm" onClick={() => w.setProjectPage({})}>
              <ArrowLeft aria-hidden="true" /> Projects
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className={w.projectPage?.projectId || w.narrowLayout ? "ml-auto" : undefined}
            onClick={() => w.setProjectPage(undefined)}
          >
            {!w.projectPage?.projectId && <ArrowLeft aria-hidden="true" />}
            Back to chat
          </Button>
        </div>
        {w.projectPage?.projectId ? (
          <ProjectHome
            key={w.projectPage.projectId}
            id={w.projectPage.projectId}
            workspace={w}
          />
        ) : (
          <ProjectDirectory workspace={w} />
        )}
      </div>
    </section>
  );
}

function ProjectDirectory({ workspace: w }: { workspace: ChatWorkspace }) {
  const projects = useQuery({
    queryKey: projectKeys,
    queryFn: getProjects,
    retry: false,
    enabled: w.connection === "ready",
  });
  const [search, setSearch] = useState("");
  const visible = (projects.data ?? []).filter((p) =>
    `${p.name} ${p.description}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <>
      <header>
        <h1 className={workspaceStyles.pageTitle}>Projects</h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
          A place for related chats, shared background and reference materials.
        </p>
      </header>
      <div className="mb-5 mt-7 flex flex-wrap items-center justify-between gap-3">
        <div className="relative max-w-sm flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="Search projects"
            placeholder="Find a project"
            className="h-10 min-w-36 rounded-xl bg-popover pl-10"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Button className="h-10 gap-2 rounded-xl" onClick={() => w.setProjectEditor(null)}>
          <Plus size={16} aria-hidden="true" />
          New project
        </Button>
      </div>
      {projects.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading projects…
        </p>
      ) : projects.isError ? (
        <div role="alert">
          <p>Projects could not be loaded.</p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => void projects.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : visible.length ? (
        <div className="grid gap-4 md:grid-cols-2" aria-label="Your projects">
          {visible.map((p) => (
            <div key={p.id} className="relative">
              <Button variant="plain" size="none"
                className="group flex h-full min-h-32 w-full items-start gap-3.5 rounded-2xl border border-border bg-muted/30 p-4 pr-12 text-left transition-colors hover:border-primary/30 hover:bg-accent/40 sm:p-5 sm:pr-14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => w.setProjectPage({ projectId: p.id })}
                aria-label={`Open project ${p.name}`}
              >
                <span className="rounded-xl border border-border/70 bg-popover p-2.5 text-primary shadow-xs">
                  <FolderClosed className="size-5 stroke-[1.7]" aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col self-stretch">
                  <span className="block break-words text-base font-semibold tracking-[-0.02em]">{p.name}</span>
                  {p.description && (
                    <span className="mt-1 line-clamp-2 break-words text-[13px] leading-relaxed text-muted-foreground">
                      {p.description}
                    </span>
                  )}
                  <span className="mt-auto block pt-4 text-xs text-muted-foreground">
                    {p.conversation_count}{" "}
                    {p.conversation_count === 1 ? "chat" : "chats"} · Updated{" "}
                    {new Date(p.updated_at).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                </span>
              </Button>
              <div className="absolute right-2 top-3 sm:right-3 sm:top-4">
                <ProjectActions project={p} workspace={w} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-border py-16 text-center">
          <FolderClosed
            size={32}
            className="mx-auto mb-4 text-muted-foreground"
            aria-hidden="true"
          />
          <h2 className="text-lg font-medium">
            {search ? "No matching projects" : "Your first project starts here"}
          </h2>
          <p className="mx-auto mt-2 max-w-md px-4 text-sm leading-relaxed text-muted-foreground">
            {search
              ? "Try another name or description."
              : "Create a project when you want to reuse context across conversations."}
          </p>
        </div>
      )}
    </>
  );
}

function ProjectHome({
  id,
  workspace: w,
}: {
  id: string;
  workspace: ChatWorkspace;
}) {
  const studio = useStudio();
  const project = useQuery({
    queryKey: [...projectKeys, id],
    queryFn: () => getProject(id),
    retry: false,
  });
  const active = useConversations(false, id),
    archived = useConversations(true, id);
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 200);
    return () => clearTimeout(timer);
  }, [query]);
  const results = useQuery({
    queryKey: [...conversationKeys.searches, "project-page", id, search],
    queryFn: async ({ signal }) =>
      (
        await Promise.all(
          [false, true].map((archived) =>
            searchConversations(search, archived, signal, { projectId: id }),
          ),
        )
      ).flat(),
    enabled: !!search,
    retry: false,
  });
  const chats: (Conversation | ConversationSearchResult)[] = search
    ? (results.data ?? [])
    : [...(active.data ?? []), ...(archived.data ?? [])].sort(
        (a, b) =>
          Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
          b.updated_at.localeCompare(a.updated_at),
      );
  const loading = search
    ? results.isPending
    : active.isPending || archived.isPending;
  const failed = search ? results.isError : active.isError || archived.isError;
  const p = project.data;
  function openChat(chatId: string, messageId?: string) {
    void w.handleSelectConversation(chatId, messageId);
  }
  return (
    <>
      {project.isPending ? (
        <LoadingStatus>Loading project…</LoadingStatus>
      ) : !p ? (
        <div role="alert">
          <h1 className="text-xl font-semibold">This project is unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Return to Projects to see the current list.
          </p>
        </div>
      ) : (
        <>
          <header className="mb-7 flex items-start justify-between gap-4 max-sm:flex-col">
            <div className="min-w-0">
              <h1 className={workspaceStyles.pageTitle + " break-words"}>
                {p.name}
              </h1>
              {p.description &&
                (p.description.length <= 180 &&
                p.description.split("\n").length <= 3 ? (
                  <p className="mt-4 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                    {p.description}
                  </p>
                ) : (
                  <Disclosure className="group mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                    <DisclosureTrigger showChevron={false} className="block cursor-pointer text-left">
                      <span className="line-clamp-3 whitespace-pre-wrap group-data-[state=open]:hidden">
                        {p.description}
                      </span>
                      <span className="mt-2 inline-block text-foreground group-data-[state=open]:hidden">
                        Show more
                      </span>
                      <span className="hidden text-foreground group-data-[state=open]:inline">
                        Show less
                      </span>
                    </DisclosureTrigger><DisclosureContent>
                    <p className="mt-2 whitespace-pre-wrap">{p.description}</p>
                  </DisclosureContent></Disclosure>
                ))}
            </div>
            <div className="flex shrink-0 items-center gap-1.5 sm:pt-1">
              {studio && (
                <Button size="sm" variant="outline" onClick={() => studio.open("canvas")}>
                  <PanelsTopLeft aria-hidden="true" /> Canvas
                </Button>
              )}
              <ProjectActions project={p} workspace={w} />
            </div>
          </header>
          <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <section className="min-w-0" aria-label="Project chats">
              <form
                className="mb-8 overflow-hidden rounded-2xl border border-border-strong/70 bg-popover [box-shadow:var(--composer-shadow)] focus-within:border-primary/55 focus-within:ring-3 focus-within:ring-primary/7"
                onSubmit={(event) => {
                  event.preventDefault();
                  void w.handleCreateConversation(p.id, w.projectDrafts[p.id]);
                }}
              >
                <Textarea
                  aria-label="New project chat draft"
                  placeholder={`New chat in ${p.name}`}
                  className="min-h-24 resize-none rounded-none border-0 bg-transparent px-4 py-4 text-[15px] focus-visible:bg-transparent focus-visible:ring-0"
                  value={w.projectDrafts[p.id] ?? ""}
                  disabled={
                    w.isNavigating || w.isSending || w.connection !== "ready"
                  }
                  onChange={(event) =>
                    w.setProjectDrafts((current) => ({
                      ...current,
                      [p.id]: event.target.value,
                    }))
                  }
                />
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 bg-muted/40 px-4 py-2.5">
                  <p className="min-w-32 flex-1 text-xs leading-relaxed text-muted-foreground">
                    Shared project context is included in new chats.
                  </p>
                  <Button
                    type="submit"
                    size="sm"
                    aria-label="New chat in project"
                    disabled={
                      w.isSending || w.isNavigating || w.connection !== "ready"
                    }
                  >
                    Start chat <ArrowRight size={14} aria-hidden="true" />
                  </Button>
                </div>
              </form>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className={workspaceStyles.sectionTitle}>Recents</h2>
                <Input
                  aria-label="Search project chats"
                  placeholder="Search chats"
                  value={query}
                  maxLength={256}
                  className="h-8 min-w-28 max-w-52 flex-1 bg-popover text-xs"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              {loading ? (
                <p role="status" className="py-6 text-sm text-muted-foreground">
                  Loading chats…
                </p>
              ) : failed ? (
                <p role="alert" className="py-6 text-sm text-destructive">
                  Project chats could not be loaded.
                </p>
              ) : !chats.length ? (
                <div className="py-8 text-sm text-muted-foreground">
                  <p>
                    {search
                      ? "No matching chats"
                      : "Your project chats will appear here."}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {chats.map((chat) => (
                    <div key={chat.id} className="relative">
                      <Button variant="plain" size="none"
                        className="flex w-full items-center gap-4 py-5 pl-1 pr-12 text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        onClick={() => openChat(
                          chat.id,
                          "excerpt" in chat
                            ? chat.turn_message_id ?? chat.message_id
                            : undefined,
                        )}
                        title={chat.title}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                            {chat.pinned ? (
                              <Pin
                                size={13}
                                className="shrink-0 text-muted-foreground"
                                aria-label="Pinned conversation"
                              />
                            ) : (
                              <MessageCircle size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                            )}
                            <span className="truncate">{chat.title}</span>
                          </span>
                          {"excerpt" in chat && (
                            <span className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                              {String(chat.excerpt)}
                            </span>
                          )}
                        </span>
                        {chat.archived && (
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Archive size={12} aria-hidden="true" />
                            Archived
                          </span>
                        )}
                        <time
                          className="shrink-0 text-xs text-muted-foreground"
                          dateTime={chat.updated_at}
                        >
                          {new Date(chat.updated_at).toLocaleDateString(
                            undefined,
                            { month: "short", day: "numeric" },
                          )}
                        </time>
                      </Button>
                      <ConversationActions
                        className="top-1/2 -translate-y-1/2"
                        conversation={chat}
                        disabled={w.isSending}
                        copy={w.copy}
                        onRename={w.setRenameTarget}
                        onPin={(conversation) =>
                          void w.handleUpdateConversation(conversation.id, {
                            pinned: !conversation.pinned,
                          })
                        }
                        onArchive={(conversation) =>
                          void w.handleUpdateConversation(conversation.id, {
                            archived: !conversation.archived,
                          })
                        }
                        onDownload={(conversation) =>
                          void w.handleRequestDownload(conversation.id)
                        }
                        onMoveToProject={w.setProjectMoveTarget}
                        onDelete={w.handleDeleteConversation}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
            <aside className="min-w-0 rounded-2xl border border-border bg-muted/35 p-4" aria-label="Project background and materials">
              <h2 className={workspaceStyles.sectionTitle}>Shared context</h2>
              <div className="divide-y divide-border">
                {[
                  {
                    label: "Instructions",
                    icon: StickyNote,
                    filled: !!p.instructions,
                  },
                  {
                    label: "Background",
                    icon: BookOpen,
                    filled: !!p.background,
                  },
                  {
                    label: "Files and webpages",
                    icon: FileText,
                    filled: p.sources.length > 0,
                  },
                ].map(({ label, icon: Icon, filled }) => (
                  <div key={label}>
                    <Button
                      variant="ghost"
                      className="h-auto min-h-12 w-full justify-start gap-2.5 px-1 py-3 text-[13px] font-medium"
                      aria-label={
                        label === "Instructions"
                          ? "Manage project context"
                          : `Manage project ${label.toLowerCase()}`
                      }
                      onClick={() => w.setProjectEditor(p)}
                    >
                      <Icon
                        size={18}
                        className="text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="flex-1 text-left">
                        {label}
                        {label === "Files and webpages" && p.sources.length > 0
                          ? ` · ${p.sources.length}`
                          : ""}
                      </span>
                      <span className="text-xs text-primary">
                        {filled ? "Edit" : "Add"}
                      </span>
                    </Button>
                  </div>
                ))}
              </div>
              {p.sources.length > 0 && (
                <ul className="mt-2 space-y-2 pl-1 text-xs text-muted-foreground">
                  {p.sources.map((source) => (
                    <li key={source.id} className="break-words">
                      {source.snapshot.name}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 border-t border-border px-1 pt-3 text-xs leading-relaxed text-muted-foreground">
                Stored locally. Shared with selected models when you send a
                message.
              </p>
            </aside>
          </div>
        </>
      )}
    </>
  );
}

function ProjectActions({
  project,
  workspace: w,
}: {
  project: Project;
  workspace: ChatWorkspace;
}) {
  return (
    <Menu as="div">
      <MenuButton
        as={Button}
        variant="ghost"
        size="icon"
        aria-label={`Project actions: ${project.name}`}
      >
        <MoreHorizontal size={18} aria-hidden="true" />
      </MenuButton>
      <MenuItems
        anchor="bottom end"
        portal
        transition
        className={primitivesStyles.conversationActions_menu}
      >
        <MenuItem>
          <Button variant="ghost" onClick={() => w.setProjectEditor(project)}>
            Edit project
          </Button>
        </MenuItem>
        <MenuItem>
          <Button
            variant="ghost"
            onClick={() =>
              w.setProjectRemoval({ project, deleteConversations: false })
            }
          >
            Dissolve project
          </Button>
        </MenuItem>
        <MenuItem>
          <Button
            variant="ghost"
            className="text-destructive"
            onClick={() =>
              w.setProjectRemoval({ project, deleteConversations: true })
            }
          >
            Delete project
          </Button>
        </MenuItem>
      </MenuItems>
    </Menu>
  );
}
