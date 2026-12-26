import { LoadingStatus } from "@/components/ui/loading-status";
import { ProjectPrivacy } from "./ProjectPrivacy";
import { useStudio } from "../studio/StudioContext";
import { Textarea } from "@/components/ui/textarea";
import {
  Disclosure,
  DisclosureTrigger,
  DisclosureContent,
} from "@/components/ui/disclosure";
import { useEffect, useState, type ReactNode } from "react";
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
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  CircleCheck,
  StickyNote,
  Files,
  FileText,
  FolderClosed,
  Globe,
  Layers,
  LockKeyhole,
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
import { CoastalIllustration } from "@/components/layout/CoastalIllustration";
import { WorkspaceToast } from "@/components/layout/WorkspaceToast";
import { cn } from "@/lib/utils";
import { projectStyles as styles } from "@/styles/projects";
import { workspaceStyles } from "@/styles/workspace";
import { primitivesStyles } from "@/styles/primitives";

export function ProjectsPage({ workspace: w }: { workspace: ChatWorkspace }) {
  return (
    <section
      className="flex min-h-0 flex-1 flex-col"
      aria-label="Project workspace"
    >
      {w.projectPage?.projectId ? (
        <ProjectHome
          key={w.projectPage.projectId}
          id={w.projectPage.projectId}
          workspace={w}
        />
      ) : (
        <ProjectDirectory workspace={w} />
      )}
    </section>
  );
}

function ProjectFrame({
  workspace: w,
  project,
  children,
}: {
  workspace: ChatWorkspace;
  project?: Project;
  children: ReactNode;
}) {
  return (
    <>
      <div className={styles.toolbar}>
        {w.narrowLayout && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Menu"
            onClick={() => w.setMobileSidebarOpen(true)}
          >
            <PanelLeft aria-hidden="true" />
          </Button>
        )}
        {w.projectPage?.projectId ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => w.setProjectPage({})}
          >
            <ArrowLeft aria-hidden="true" /> Projects
          </Button>
        ) : (
          <span className="flex items-center gap-2 text-muted-foreground">
            <FolderClosed className="size-4" aria-hidden="true" /> Projects
          </span>
        )}
        {project && (
          <>
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground max-sm:hidden" aria-hidden="true" />
            <span className="truncate max-sm:hidden" aria-current="page">{project.name}</span>
          </>
        )}
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={() => w.setProjectPage(undefined)}
        >
          <MessageCircle className="max-[400px]:hidden" aria-hidden="true" /> Back to chat
        </Button>
        {project && <ProjectActions project={project} workspace={w} />}
      </div>
      {w.feedback && (
        <div className="mt-3 flex justify-end px-3 [&>div]:static">
          <WorkspaceToast feedback={w.feedback} onDismiss={w.setFeedback} />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={styles.body}>{children}</div>
      </div>
    </>
  );
}

function projectBadge(project: Project) {
  if (project.sources.some((source) => source.snapshot.web))
    return { Icon: Globe, tone: "bg-success/10 text-success" };
  if (project.sources.length)
    return { Icon: Files, tone: "bg-peach text-peach-foreground" };
  if (project.background)
    return { Icon: BookOpen, tone: "bg-rose text-rose-foreground" };
  return { Icon: FolderClosed, tone: "bg-accent text-primary" };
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
    <ProjectFrame workspace={w}>
      <header className={styles.banner}>
        <CoastalIllustration className={styles.art} />
        <h1 className={styles.title}>Projects</h1>
        <p className="text-[13px] leading-relaxed text-muted-foreground min-[400px]:max-w-[64%] sm:max-w-[54%]">
          A place for related chats, shared background and reference materials.
        </p>
      </header>
      <div className="mb-5 flex items-center gap-2 sm:gap-3">
        <div className="relative min-w-0 flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="Search projects"
            placeholder="Find a project"
            className="h-10 border-border bg-popover pl-9 text-[13px] pointer-coarse:h-11 pointer-coarse:text-base"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Button
          className="h-10 gap-2 text-[13px] max-sm:px-2.5 pointer-coarse:h-11"
          onClick={() => w.setProjectEditor(null)}
        >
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
        <div className="grid gap-3.5 sm:grid-cols-2" aria-label="Your projects">
          {visible.map((p) => {
            const { Icon, tone } = projectBadge(p);
            return (
              <div key={p.id} className="relative">
                <Button
                  variant="plain"
                  size="none"
                  className={styles.projectCard}
                  onClick={() => w.setProjectPage({ projectId: p.id })}
                  aria-label={`Open project ${p.name}`}
                >
                  <span className={cn("grid size-9 place-items-center rounded-lg", tone)}>
                    <Icon className="size-[18px] stroke-[1.7]" aria-hidden="true" />
                  </span>
                  <span className="text-[15px] font-semibold tracking-[-0.02em] wrap-anywhere">
                    {p.name}
                    {p.local_only && <LockKeyhole className="ml-1 inline size-3.5" aria-label="Only on this Mac" />}
                  </span>
                  {p.description && (
                    <span className="line-clamp-2 text-[13px] leading-relaxed wrap-anywhere text-muted-foreground">
                      {p.description}
                    </span>
                  )}
                  <span className="mt-auto text-xs text-muted-foreground">
                    {p.conversation_count}{" "}
                    {p.conversation_count === 1 ? "chat" : "chats"} · Updated{" "}
                    {new Date(p.updated_at).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                </Button>
                <div className="absolute right-2 top-3 sm:right-3 sm:top-4">
                  <ProjectActions project={p} workspace={w} />
                </div>
              </div>
            );
          })}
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
    </ProjectFrame>
  );
}

function ProjectBanner({ project }: { project: Project }) {
  const { Icon } = projectBadge(project);
  const { name, description } = project;
  return (
    <header className={styles.banner}>
      <CoastalIllustration className={styles.art} />
      <div className="w-full space-y-2 min-[400px]:max-w-[64%] sm:max-w-[54%]">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.075em] text-muted-foreground uppercase">
          <Icon className="size-3.5" aria-hidden="true" /> Project
        </p>
        <h1 className={styles.title}>{name}</h1>
        {description &&
          (description.length <= 180 && description.split("\n").length <= 3 ? (
            <p className={styles.description}>{description}</p>
          ) : (
            <Disclosure className="group text-[13px]">
              <DisclosureTrigger showChevron={false} className="block">
                <span className={cn(styles.description, "line-clamp-3 group-data-[state=open]:hidden")}>
                  {description}
                </span>
                <span className="mt-1 inline-block text-primary group-data-[state=open]:hidden">Show more</span>
                <span className="hidden text-primary group-data-[state=open]:inline">Show less</span>
              </DisclosureTrigger>
              <DisclosureContent className={styles.description}>{description}</DisclosureContent>
            </Disclosure>
          ))}
      </div>
    </header>
  );
}

function ProjectHome({
  id,
  workspace: w,
}: {
  id: string;
  workspace: ChatWorkspace;
}) {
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
    <ProjectFrame workspace={w} project={p}>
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
          <ProjectBanner project={p} />
          <div className={styles.columns}>
            <section className="min-w-0" aria-label="Project chats">
              <form
                className={styles.composer}
                onSubmit={(event) => {
                  event.preventDefault();
                  void w.handleCreateConversation(p.id, w.projectDrafts[p.id]);
                }}
              >
                <Textarea
                  aria-label="New project chat draft"
                  placeholder={`New chat in ${p.name}`}
                  rows={3}
                  className="min-h-[72px] resize-none rounded-none border-0 bg-transparent p-0 text-sm focus-visible:bg-transparent focus-visible:ring-0 pointer-coarse:text-base"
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
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Layers className="size-3.5" aria-hidden="true" />
                    Project context<span className="sr-only"> is included in new chats.</span>
                  </p>
                  <Button
                    type="submit"
                    size="sm"
                    className="pointer-coarse:h-11"
                    aria-label="New chat in project"
                    disabled={
                      w.isSending || w.isNavigating || w.connection !== "ready"
                    }
                  >
                    Start chat <ArrowRight size={14} aria-hidden="true" />
                  </Button>
                </div>
              </form>
              <div className="mb-1 flex items-center justify-between gap-3">
                <h2 className={cn(workspaceStyles.sectionTitle, "shrink-0")}>Recent chats</h2>
                <div className={cn("relative max-w-52 focus-within:flex-1", query && "flex-1")}>
                  <Search className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground pointer-coarse:left-3.5" aria-hidden="true" />
                  <Input
                    aria-label="Search project chats"
                    title="Search project chats"
                    placeholder="Search chats"
                    value={query}
                    maxLength={256}
                    className={cn(
                      "h-8 border-border bg-popover pl-8 text-[13px] pointer-coarse:h-11 pointer-coarse:pl-10 pointer-coarse:text-base",
                      !query && "not-focus:w-8 not-focus:cursor-pointer not-focus:px-0 not-focus:placeholder:text-transparent pointer-coarse:not-focus:w-11",
                    )}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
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
                      <Button
                        variant="plain"
                        size="none"
                        className={styles.chatRow}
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
                                className="shrink-0 text-primary"
                                aria-label="Pinned conversation"
                              />
                            ) : (
                              <MessageCircle size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                            )}
                            <span className="truncate">{chat.title}</span>
                          </span>
                          {"excerpt" in chat && (
                            <span className="mt-1 line-clamp-2 text-xs wrap-anywhere text-muted-foreground">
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
            <SharedContext project={p} busy={w.isSending} onEdit={() => w.setProjectEditor(p)} />
          </div>
        </>
      )}
    </ProjectFrame>
  );
}

function SharedContext({
  project,
  busy,
  onEdit,
}: {
  project: Project;
  busy: boolean;
  onEdit: () => void;
}) {
  const studio = useStudio();
  const { instructions, background, sources } = project;
  return (
    <aside className="min-w-0 space-y-3" aria-label="Project background and materials">
      <div className="rounded-xl border border-border bg-sidebar p-4">
        <h2 className={cn(workspaceStyles.sectionTitle, "mb-2")}>Shared context</h2>
        <div className="-mx-1 divide-y divide-border">
          {[
            { label: "Instructions", action: "Manage project context", Icon: StickyNote, value: instructions },
            { label: "Background", action: "Manage project background", Icon: BookOpen, value: background },
          ].map(({ label, action, Icon, value }) => (
            <div key={label}>
              <Button
                variant="ghost"
                className={styles.contextRow}
                aria-label={action}
                aria-description={value ? `${label} added` : `Add ${label.toLowerCase()}`}
                onClick={onEdit}
              >
                <Icon className="text-muted-foreground" aria-hidden="true" />
                <span className="flex-1 text-left">{label}</span>
                {value ? (
                  <CircleCheck className="text-success" aria-hidden="true" />
                ) : (
                  <span className="text-xs text-primary">Add</span>
                )}
                <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
              </Button>
            </div>
          ))}
          <div>
            <Button
              variant="ghost"
              className={styles.contextRow}
              aria-label="Manage project files and webpages"
              aria-description={`${sources.length} ${sources.length === 1 ? "source" : "sources"}`}
              onClick={onEdit}
            >
              <Files className="text-muted-foreground" aria-hidden="true" />
              <span className="flex-1 text-left">Files and webpages</span>
              <span className={sources.length ? "text-muted-foreground" : "text-xs text-primary"}>
                {sources.length || "Add"}
              </span>
              <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </Button>
            {sources.length > 0 && (
              <ul className="space-y-2 px-1 text-xs text-muted-foreground">
                {sources.map(({ id, snapshot, usage }) => {
                  const Icon = snapshot.web ? Globe : FileText;
                  return (
                    <li key={id} className="flex items-start gap-2">
                      <Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span className="wrap-anywhere">
                        {snapshot.name}
                        {usage === "search" && (
                          <span className="block text-primary">Search when needed</span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
        <div className="mt-4 space-y-1 border-t border-border pt-3">
          <ProjectPrivacy project={project} busy={busy} />
          <p className="text-xs leading-relaxed text-muted-foreground">
            {project.local_only
              ? "Project chats require an installed Cove model. Web search is off. Separate debates and manual webpage imports are unaffected."
              : "Enable to limit all chats in this project to installed Cove models and block web search."}
          </p>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Stored on this Mac. Shared with selected models when you send a message.
          {sources.some((source) => source.usage === "search") &&
            " Search results are shared only when you select them."}
        </p>
      </div>
      {studio && (
        <Button
          variant="outline"
          className="h-11 w-full gap-2 text-[13px]"
          onClick={() => studio.open("canvas")}
        >
          <PanelsTopLeft className="text-muted-foreground" aria-hidden="true" /> Canvas
          <ArrowUpRight className="ml-auto text-muted-foreground" aria-hidden="true" />
        </Button>
      )}
    </aside>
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
