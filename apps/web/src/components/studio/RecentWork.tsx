import { browserApps } from "@/api/browser-apps";
import { copyLabel, useInstalled } from "@/components/tasks/task-apps";
import { appPath } from "@/lib/browser-app-workspace";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { useQueries, useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronRight, LayoutGrid, FilePenLine, MessageCircle, NotebookPen, PanelsTopLeft } from "lucide-react";
import { useConversations } from "@/api/hooks/useConversations";
import { useAppWorkspace } from "@/components/browserapps/AppWorkspaceContext";
import { getLibrary, libraryKey } from "@/api/chat-library";
import { useActiveChat, useStudio } from "./StudioContext";
import { Button } from "@/components/ui/button";
import { highlightPrefix, readHighlights } from "@/lib/chat/answer-highlights";

export function RecentWork({ close }: { close: () => void }) {
  const studio = useStudio()!;
  const w = useActiveChat()!;
  const apps = useAppWorkspace();
  const tools = w.answerTools;
  const project = studio.project;
  const lists = useQueries({queries: (["canvas", "memory"] as const).map(kind => ({
    queryKey: [...libraryKey, project, kind], queryFn: () => getLibrary(project, kind),
    retry: false, gcTime: 0,
  }))});
  const items = lists.flatMap(query => query.data ?? []).filter(item => item.project_id === project).sort((a,b) => b.updated_at - a.updated_at);
  const conversations = useConversations(false, project || undefined);
  const chats = (conversations.data ?? []).filter(c => !c.archived && (c.project_id ?? "") === project)
    .sort((a,b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const pending = chats.filter(c => c.debate_status === "paused" || c.debate_status === "running").slice(0, 3);
  const source = tools.documentSource;
  const sourceChat = source?.conversationId === w.conversationView?.id
    ? w.conversationView : w.conversations.find(c => c.id === source?.conversationId);
  const scope = source?.canvas?.project_id ?? source?.saveProjectId ??
    (source?.conversationId && !sourceChat ? undefined : sourceChat?.project_id ?? "");
  const document = scope === project ? source : undefined;
  const row = "flex w-full min-w-0 items-center justify-start gap-3 rounded-xl px-3 py-3 text-left text-[13px] hover:bg-muted focus-visible:ring-inset [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-primary";
  const heading = "mb-1 flex items-center gap-2 px-3 text-[11px] font-semibold tracking-[.075em] text-muted-foreground uppercase";
  function conversationRow(chat: typeof chats[number]) {
    const saved = readHighlights(highlightPrefix + chat.id)?.[0];
    const Icon = saved ? BookOpen : MessageCircle;
    return <Button key={chat.id} size="none" variant="plain" className={row} disabled={w.isNavigating}
      onClick={() => { close(); void w.handleSelectConversation(chat.id, saved?.id); }}>
      <Icon aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{chat.title}</span>
      <span className="text-xs text-muted-foreground">{chat.debate_status || (saved ? "Highlight" : "Chat")}</span>
      <ChevronRight aria-hidden="true" />
    </Button>;
  }
  return <div className="min-h-0 space-y-5 overflow-y-auto pb-2">
    {(document || pending.length > 0) && <section>
      <h4 className={heading}>Continue</h4>
      {document && <Button size="none" variant="plain" className={row + " bg-accent/50"}
        disabled={tools.busy || tools.externalBusy || !!w.conversationView?.debate_id}
        onClick={() => { apps?.close(); close(); w.setProjectPage(undefined); tools.openEditor(document); }}>
        <FilePenLine aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{document.canvas?.title || "Working draft"}</span>
        <span className="text-xs text-muted-foreground">This window</span>
        <ChevronRight aria-hidden="true" />
      </Button>}
      {pending.map(conversationRow)}
    </section>}
    {!project && <AppActivity close={close} row={row} heading={heading} />}
    <section>
      <h4 className={heading}>{project ? "Project library" : "Personal library"}</h4>
      {lists.map((list,i) => list.isError && <Button key={i} size="sm" variant="outline"
        onClick={() => void list.refetch()}>Retry loading {i ? "memories" : "canvases"}</Button>)}
      {lists.some(q => q.isPending) ? <p className="p-3 text-xs" role="status">Loading saved items…</p> :
        !items.length && lists.every(q => q.isSuccess) && <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          Save a canvas or a memory to return to it here.
        </p>}
      {items.slice(0,8).map(item => {
        const Icon = item.kind === "canvas" ? PanelsTopLeft : NotebookPen;
        return <Button key={item.id} size="none" variant="plain" className={row}
          onClick={() => studio.open(item.kind, { itemId: item.id })}>
          <Icon aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{item.title}
            <span className="block text-xs text-muted-foreground">{item.kind === "canvas" ? "Canvas · v" + item.revision : item.paused ? "Paused memory" : "Memory"}</span>
          </span>
          <time className="text-xs text-muted-foreground">{new Date(item.updated_at).toLocaleDateString("en",{month:"short", day:"numeric"})}</time>
          <ChevronRight aria-hidden="true" />
        </Button>;
      })}
    </section>
    <section>
      <h4 className={heading}>{project ? "Project conversations" : "Recent conversations"}</h4>
      {conversations.isPending && <p className="p-3 text-xs" role="status">Loading conversations…</p>}
      {conversations.isError && <Button size="sm" variant="outline" onClick={() => void conversations.refetch()}>Retry loading conversations</Button>}
      {conversations.isSuccess && !chats.length && <p className="p-3 text-sm text-muted-foreground">No recent conversations.</p>}
      {chats.filter(c => !pending.includes(c)).slice(0,8).map(conversationRow)}
    </section>
  </div>;
}

// Installed copies are personal. A project's Recent work never requests their
// activity. Opening a copy leaves the chat draft and model selection intact.
function AppActivity({ close, row, heading }: { close: () => void; row: string; heading: string }) {
  const { apps } = useInstalled();
  const activity = useQuery({
    queryKey: ["browser-apps", "status"], queryFn: browserApps.status,
    enabled: !!apps?.length, retry: false, gcTime: 0, refetchInterval: 5000,
  });
  if (!apps?.length || activity.isError) return null;
  const active = apps.flatMap(app => {
    const status = activity.data?.[app.id];
    if (!app.enabled || !status || status.generation !== app.generation) return [];
    const label = status.waiting ? "Waiting to save" : status.approval ? "Approval in original window"
      : status.background ? "In progress" : status.note;
    return label ? [{app, label}] : [];
  });
  if (!active.length) return null;
  return <section>
    <h4 className={heading}>Mini App activity</h4>
    {active.map(({app, label}) => <Button key={app.id} size="none" variant="plain" className={row}
      onClick={() => { close(); navigateWorkspace(appPath(app.id)); }}>
      <LayoutGrid aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{copyLabel(app, apps)}
        <span className="block truncate text-xs text-muted-foreground">{label}</span>
      </span>
      <ChevronRight aria-hidden="true" />
    </Button>)}
  </section>;
}
