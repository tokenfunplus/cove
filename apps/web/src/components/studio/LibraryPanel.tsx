import { LoadingStatus } from "@/components/ui/loading-status";
import { useDraftText } from "@/hooks/chat/use-composer-draft";
import {
  MemoryMatch,
  memoryText,
  MemorySource,
  useMemorySources,
  rememberOrigin,
  type Origin,
} from "./MemoryMatch";
import { FrontSelect } from "@/components/ui/front-select";
import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { FilePlus2, History, NotebookPen, Pause, Play, Plus, Trash2 } from "lucide-react";
import {
  getLibrary,
  deleteItem,
  getCanvasVersions,
  saveItem,
  libraryKey,
} from "@/api/chat-library";
import { getProjects, projectKeys } from "@/api/projects";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { LibraryItem } from "@cove/api-contract";
import { useActiveChat, useStudio } from "./StudioContext";
import { CanvasPreview } from "./CanvasPreview";
import { DraftDiff } from "./DraftDiff";

export type EditorState = "pending" | "dirty" | undefined;
export type OpenCanvas = (body: string, item?: LibraryItem) => void;
const hint = "text-xs leading-relaxed text-muted-foreground";
const blankMemory = {
  id: "",
  revision: 0,
  updated_at: 0,
  title: "",
  kind: "memory",
  body: "",
  project_id: "",
  paused: false,
} as const;
export function LibraryPanel({
  kind,
  selection,
  origin,
  onEditorChange,
  onDeleted,
  openCanvas,
  close,
}: {
  kind: "canvas" | "memory";
  selection?: string;
  origin?: Origin;
  onDeleted?: (id: string) => void;
  onEditorChange?: (state: EditorState) => void;
  openCanvas?: OpenCanvas;
  close: () => void;
}) {
  const { project, appendDraft } = useStudio()!;
  const cache = useQueryClient();
  const [filter, search] = useState("");
  const [editing, edit] = useState<LibraryItem | undefined>(
    selection ? { ...blankMemory, body: selection, project_id: project } : undefined,
  );
  const [source, setSource] = useState(origin);
  const [original, setOriginal] = useState(editing);
  const [checking, check] = useState(false);
  const [notice, warn] = useState("");
  const draft = useDraftText(useActiveChat()?.draft ?? "");
  const inserted = (item: LibraryItem) => draft.includes(memoryText(item).trim());
  const latestDraft = useRef(draft);
  useEffect(() => {
    latestDraft.current = draft;
  }, [draft]);
  const destination = useRef(appendDraft);
  useEffect(() => {
    destination.current = appendDraft;
    return () => {
      destination.current = undefined;
    };
  }, [appendDraft]);
  const [versions, showVersions] = useState<LibraryItem>();
  const [confirm, remove] = useState<Pick<LibraryItem, "id" | "revision">>();
  const list = useQuery({
    queryKey: [...libraryKey, project, kind],
    queryFn: () => getLibrary(project, kind),
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (!confirm || !list.data) return;
    const latest = list.data.find((item) => item.id === confirm.id);
    if (latest?.revision !== confirm.revision) {
      remove(undefined);
      warn("The saved item changed. Review the latest version before deleting it.");
    }
  }, [list.data, confirm]);
  const change = useMutation({
    mutationFn: async ({ item, deleting }: { item: LibraryItem; deleting?: boolean }) => {
      if (deleting) await deleteItem(item);
      else return saveItem(item);
    },
    onSuccess: async (saved, { item, deleting }) => {
      if (deleting && item.kind === "memory") rememberOrigin(item.id);
      if (saved && !item.id && source) rememberOrigin(saved.id, source);
      if (deleting) onDeleted?.(item.id);
      if (item.project_id)
        void cache.invalidateQueries({ queryKey: [...projectKeys, item.project_id] });
      remove(undefined);
      edit(undefined);
      await cache.invalidateQueries({ queryKey: libraryKey });
    },
  });
  const busy = change.isPending || checking;
  const dirty =
    !!editing &&
    (editing.title !== original?.title ||
      editing.body !== original?.body ||
      editing.project_id !== original?.project_id);
  useEffect(() => {
    onEditorChange?.(change.isPending ? "pending" : dirty ? "dirty" : undefined);
    return () => onEditorChange?.(undefined);
  }, [onEditorChange, change.isPending, dirty]);
  useEffect(() => {
    if (!dirty && !change.isPending) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty, change.isPending]);
  function startEditing(item: LibraryItem) {
    setSource(undefined);
    change.reset();
    warn("");
    setOriginal(item);
    edit(item);
  }
  async function insert(item: LibraryItem) {
    if (busy || item.paused || !appendDraft) return;
    check(true);
    warn("");
    try {
      const latest = await list.refetch({ throwOnError: true });
      const current = latest.data?.find((i) => i.id === item.id);
      if (
        !current ||
        current.revision !== item.revision ||
        current.paused ||
        current.project_id !== item.project_id ||
        current.kind !== "memory"
      ) {
        warn("This memory changed. Review the updated list before adding it.");
        return;
      }
      if (!destination.current) return;
      if (latestDraft.current.includes(memoryText(current).trim())) {
        warn("This memory is already in the draft.");
        return;
      }
      destination.current(memoryText(current));
      close();
    } catch {
      warn("Could not check this memory. Try again.");
    } finally {
      check(false);
    }
  }
  const items = (list.data ?? []).filter(
    (i) =>
      i.kind === kind &&
      (i.title + " " + i.body).toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const memory = kind === "memory";
  const sources = useMemorySources(memory, list.data);
  if (versions)
    return (
      <VersionList item={versions} openCanvas={openCanvas} back={() => showVersions(undefined)} />
    );
  return (
    <div className="space-y-4 overflow-y-auto">
      <p className={hint}>
        {memory
          ? "Save preferences on this Mac. Choose Add to draft to include the visible text in a message. Sent copies remain in chat history."
          : "Save independent drafts on this Mac. Open a version to review it before editing. The last 12 saves are kept."}
      </p>
      {project && <LibraryLocation project={project} />}
      {memory && !appendDraft && (
        <p className={hint}>Open an editable chat to add a memory to its draft.</p>
      )}
      {!memory && !openCanvas && (
        <p className={hint}>Finish active work and open a regular chat to edit canvases.</p>
      )}
      {notice && (
        <p role="alert" className="text-sm text-destructive">
          {notice}
        </p>
      )}
      {change.error && (
        <p role="alert" className="text-sm text-destructive">
          {change.error.message}
        </p>
      )}
      {editing ? (
        <form
          className="space-y-3 rounded-2xl border border-border bg-muted/40 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) change.mutate({ item: editing });
          }}
        >
          {(list.data ?? []).some(
            (i) =>
              i.id !== editing.id &&
              !i.paused &&
              (i.body.trim().toLowerCase() === editing.body.trim().toLowerCase() ||
                i.title.trim().toLowerCase() === editing.title.trim().toLowerCase()),
          ) && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              A memory has the same name or text. Check for conflicting preferences before saving.
            </p>
          )}
          <Input
            disabled={busy}
            aria-label="Memory name"
            placeholder="Name this memory"
            required
            value={editing.title}
            maxLength={100}
            onChange={(e) => edit({ ...editing, title: e.target.value })}
          />
          <Textarea
            disabled={busy}
            aria-label="Memory text"
            className="min-h-28 bg-background"
            placeholder="For example, I prefer concise replies with a working example."
            value={editing.body}
            maxLength={2000}
            onChange={(e) => edit({ ...editing, body: e.target.value })}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Scope
              project={project}
              locked={!!editing.id || busy}
              value={editing.project_id}
              choose={(project_id) => edit({ ...editing, project_id })}
            />
            <span className={hint}>{editing.body.length} / 2,000</span>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                edit(undefined);
                change.reset();
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={
                change.isPending ||
                !editing.title.trim() ||
                !editing.body.trim() ||
                editing.body.length > 2000
              }
            >
              {change.isPending ? "Saving…" : "Save memory"}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <Input
              value={filter}
              placeholder={memory ? "Find a memory…" : "Find a canvas…"}
              aria-label="Filter library"
              onChange={(e) => search(e.target.value)}
            />
            {memory ? (
              <Button
                disabled={busy}
                onClick={() => startEditing({ ...blankMemory, project_id: project })}
              >
                <Plus />
                New memory
              </Button>
            ) : (
              <Button disabled={!openCanvas || busy} onClick={() => openCanvas?.("")}>
                <FilePlus2 />
                New canvas
              </Button>
            )}
          </div>
          {memory && (
            <MemoryMatch
              items={list.data ?? []}
              busy={busy}
              save={(body) =>
                startEditing({ ...blankMemory, body, title: "Preference", project_id: project })
              }
              insert={(item) => void insert(item)}
            />
          )}
          {list.isError ? (
            <p role="alert">
              Could not load the library.{" "}
              <Button variant="ghost" onClick={() => void list.refetch()}>
                Retry
              </Button>
            </p>
          ) : list.isPending ? (
            <LoadingStatus>Opening library…</LoadingStatus>
          ) : !items.length ? (
            <div className="rounded-2xl border border-dashed p-7 text-center text-sm text-muted-foreground">
              {filter
                ? "No matches"
                : memory
                  ? "Add a preference or select a passage in chat to remember it."
                  : "Start a canvas here or save a draft from the workbench."}
            </div>
          ) : null}
          {items.map((item) => (
            <section key={item.id} className="space-y-2 rounded-2xl border bg-background/50 p-3">
              <div className="flex items-center gap-2">
                <NotebookPen size={15} className="shrink-0 text-primary" />
                <strong className="min-w-0 flex-1 break-words text-sm">{item.title}</strong>
                <span className={hint}>
                  {item.project_id ? "Project" : "Personal"}
                  {item.paused ? " · Paused" : ""}
                </span>
              </div>
              {memory ? (
                <>
                  <p className="whitespace-pre-wrap break-words text-sm">{item.body}</p>
                  <MemorySource origin={sources.get(item.id)} close={close} />
                  {Date.now() - item.updated_at > 180 * 86400000 && (
                    <p className={hint}>Over six months old · Review before use</p>
                  )}
                </>
              ) : (
                <p className={hint}>
                  Version {item.revision} · {new Date(item.updated_at).toLocaleString()}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1">
                {confirm?.id === item.id && confirm.revision === item.revision ? (
                  <>
                    <span className={hint}>
                      Delete this {kind}
                      {memory ? "" : " and all versions"}?
                    </span>
                    <Button variant="ghost" size="xs" onClick={() => remove(undefined)}>
                      Cancel
                    </Button>
                    <Button
                      variant="destructive"
                      size="xs"
                      disabled={busy || list.isFetching}
                      onClick={() => change.mutate({ item, deleting: true })}
                    >
                      Delete
                    </Button>
                  </>
                ) : (
                  <>
                    {memory ? (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={
                            !appendDraft || item.paused || busy || list.isFetching || inserted(item)
                          }
                          onClick={() => void insert(item)}
                        >
                          {inserted(item) ? "In draft" : "Add to draft"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => startEditing(item)}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => change.mutate({ item: { ...item, paused: !item.paused } })}
                        >
                          {item.paused ? (
                            <>
                              <Play />
                              Resume
                            </>
                          ) : (
                            <>
                              <Pause />
                              Pause
                            </>
                          )}
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => showVersions(item)}
                      >
                        <History />
                        Open &amp; versions
                      </Button>
                    )}
                    <Button
                      className="ml-auto"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={"Delete " + item.title}
                      disabled={busy}
                      onClick={() => remove({ id: item.id, revision: item.revision })}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function useProjectName(project: string) {
  const projects = useQuery({
    queryKey: projectKeys,
    queryFn: getProjects,
    enabled: !!project,
    retry: false,
  });
  return projects.data?.find((p) => p.id === project)?.name;
}

function LibraryLocation({ project }: { project: string }) {
  const name = useProjectName(project);
  return (
    <p className="truncate text-xs font-medium text-primary">
      Personal and project · {name ?? "Project"}
    </p>
  );
}

export function Scope({
  project,
  locked,
  value,
  choose,
}: {
  project: string;
  locked: boolean;
  value: string;
  choose: (id: string) => void;
}) {
  const name = useProjectName(value || project);
  const label = name ? "Project · " + name : "Project";
  return !project || locked ? (
    <span className={hint + " break-all"}>{value ? label : "Personal"} · On this Mac</span>
  ) : (
    <FrontSelect
      ariaLabel="Save location"
      value={value || "personal"}
      onValueChange={(v) => choose(v === "personal" ? "" : v)}
      options={[
        { value: "personal", label: "Personal" },
        { value: project, label },
      ]}
    />
  );
}
function VersionList({
  item,
  openCanvas,
  back,
}: {
  item: LibraryItem;
  openCanvas?: OpenCanvas;
  back: () => void;
}) {
  const versions = useQuery({
    queryKey: [...libraryKey, "versions", item.id],
    queryFn: () => getCanvasVersions(item.id),
    retry: false,
    gcTime: 0,
  });
  const [index, setIndex] = useState(0);
  const [compare, setCompare] = useState(false);
  const selected = versions.data?.[index],
    latest = versions.data?.[0];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={back}>
          Back
        </Button>
        <strong className="truncate">{item.title}</strong>
      </div>
      {versions.isError || (latest && latest.revision !== item.revision) ? (
        <p role="alert">This version is unavailable. Reopen the library.</p>
      ) : selected && latest ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <FrontSelect
              ariaLabel="Canvas version"
              value={String(index)}
              onValueChange={(v) => setIndex(Number(v))}
              options={versions.data!.map((v, i) => ({
                value: String(i),
                label: "v" + v.revision + " · " + new Date(v.updated_at).toLocaleString(),
              }))}
            />
            {index > 0 && (
              <Button variant="ghost" size="xs" onClick={() => setCompare(!compare)}>
                {compare ? "Show preview" : "Compare with latest"}
              </Button>
            )}
          </div>
          <div className="min-h-28 flex-1 overflow-auto rounded-xl border bg-background p-4">
            {compare && index > 0 ? (
              <DraftDiff before={latest.body} after={selected.body} />
            ) : (
              <CanvasPreview body={selected.body} />
            )}
          </div>
          <Button
            disabled={!openCanvas}
            onClick={() => openCanvas?.(selected.body, { ...item, body: latest.body })}
          >
            {index ? "Restore to draft" : "Edit canvas"}
          </Button>
        </>
      ) : (
        <LoadingStatus>Loading versions…</LoadingStatus>
      )}
    </div>
  );
}
