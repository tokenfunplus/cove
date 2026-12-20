import { useHistoryReview } from "@/api/hooks/useHistoryPages";
import { useDraftText } from "@/hooks/chat/use-composer-draft";
import { FrontSelect } from "@/components/ui/front-select";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { GitFork, Star, CornerDownRight, ArrowUpRight } from "lucide-react";
import type { BranchLink, ConversationView, GenerationBatch } from "@cove/api-contract";
import { getBranchLinks } from "@/api/chat-library";
import { conversationKeys } from "@/api/queryKeys";
import { getConversation, getConversations } from "@/api/conversations";
import { answerProse } from "@/lib/chat/reasoning";
import { Button } from "@/components/ui/button";
import { useActiveChat, useStudio } from "./StudioContext";
import { DraftDiff } from "./DraftDiff";

export function treeRows(ids: string[], edges: BranchLink[], current: string) {
  const visible = new Set(ids);
  const parents = new Map<string, string>(),
    children = new Map<string, string[]>();
  for (const { parent, id } of edges) {
    if (!visible.has(id) || !visible.has(parent)) continue;
    parents.set(id, parent);
    const list = children.get(parent) ?? [];
    list.push(id);
    children.set(parent, list);
  }
  const seen = new Set<string>();
  let root = current;
  while (parents.has(root) && !seen.has(root)) {
    seen.add(root);
    root = parents.get(root)!;
  }
  seen.clear();
  const rows: { id: string; depth: number }[] = [];
  const stack = [{ id: root, depth: 0 }];
  while (stack.length) {
    const row = stack.pop()!;
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    rows.push(row);
    for (const child of children.get(row.id) ?? []) stack.push({ id: child, depth: row.depth + 1 });
  }
  return rows;
}
function latest(view?: ConversationView) {
  const batch = view?.generation_batches?.at(-1);
  if (!batch || batch.context_skipped || ["pending", "streaming", "failed"].includes(batch.state))
    return "";
  const target =
    batch.targets.find((t) => t.generation.id === batch.selected_generation_id) ??
    (!batch.selected_generation_id && batch.targets.length === 1 ? batch.targets[0] : undefined);
  if (
    !target ||
    target.generation.configuration_snapshot.mini_app ||
    target.generation.state !== "completed" ||
    ["failed", "pending"].includes(target.generation.verification?.status ?? "") ||
    (batch.selected_answer && target.generation.id !== batch.selected_answer.generation_id)
  )
    return "";
  const id = target.generation.assistant_message_id;
  const body = id && view?.messages.find((m) => m.id === id && m.role === "assistant")?.body;
  return body ? answerProse(body, batch.interactive).trim() : "";
}
function promptText(view: ConversationView, batch?: GenerationBatch) {
  return (
    batch?.submitted_prompt ??
    view.messages.find((m) => m.id === batch?.user_message_id && m.role === "user")?.body ??
    "Saved prompt"
  );
}
function preferred(id: string) {
  try {
    return localStorage.getItem("cove.preferred." + id) === "1";
  } catch {
    return false;
  }
}
export function Branches({ close }: { close: () => void }) {
  const w = useActiveChat()!,
    studio = useStudio()!;
  useHistoryReview(w.history, true);
  const view = w.conversationView;
  const edges = useQuery({
    queryKey: ["studio", "branches"],
    queryFn: getBranchLinks,
    gcTime: 0,
    retry: false,
  });
  const [selected, select] = useState("");
  const [mark, setMark] = useState<string>();
  const [turn, setTurn] = useState("");
  const [diff, showDiff] = useState(false);
  const [error, setError] = useState("");
  const full = useQuery({
    queryKey: [...conversationKeys.lists, "complete", w.showingArchived],
    queryFn: () => getConversations({ archived: w.showingArchived }),
    retry: false,
  });
  const chats = new Map((full.data ?? w.conversations).map((c) => [c.id, c]));
  const rows = view ? treeRows([...chats.keys()], edges.data ?? [], view.id) : [];
  const best = mark ?? rows.find((r) => preferred(r.id))?.id;
  const otherId =
    selected === view?.id
      ? undefined
      : (rows.find((r) => r.id === selected && r.id !== view?.id)?.id ??
        rows.find((r) => r.id !== view?.id)?.id);
  const other = useQuery({
    queryKey: ["studio", "compare", otherId],
    queryFn: () => getConversation(otherId!),
    enabled: !!otherId,
    gcTime: 0,
    retry: false,
  });
  const draft = useDraftText(w.draft);
  if (!view || w.projectPage || view.debate_id)
    return <p className="text-sm">Open a saved chat to explore its branches.</p>;
  if (view.history_index)
    return w.history?.failed
      ? <Button variant="outline" onClick={w.history.retry}>Retry loading saved prompts</Button>
      : <p role="status">Loading saved prompts…</p>;
  const prompts =
    view.generation_batches?.filter(
      (b) => b.user_message_id && b.state !== "pending" && b.state !== "streaming",
    ) ?? [];
  const left = latest(view),
    right = latest(other.data);
  const chosen = prompts.find((b) => b.id === turn)?.id ?? prompts.at(-1)?.id;
  const merged =
    "Combine these approaches into a single plan.\n\nCurrent path\n" +
    left +
    "\n\nAlternative path\n" +
    right;
  const tooLong = Array.from(draft ? draft + "\n\n" + merged : merged).length > 240000;
  const key = "cove.preferred.";
  return (
    <div className="space-y-3 overflow-y-auto text-sm">
      <div className="flex items-center gap-2">
        <GitFork className="text-primary" size={17} />
        <strong>Conversation tree</strong>
        <span className="ml-auto text-xs text-muted-foreground">Active paths in this view</span>
      </div>
      {edges.isError ? (
        <p role="alert">Could not load branches.</p>
      ) : edges.isPending ? (
        <p>Loading branches…</p>
      ) : (
        <div
          className="max-h-44 overflow-y-auto rounded-2xl border p-2"
          onKeyDown={(e) => {
            if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
            const buttons = Array.from(
              e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-node]"),
            );
            e.preventDefault();
            buttons
              .at(
                (buttons.indexOf(e.target as HTMLButtonElement) + (e.key === "ArrowUp" ? -1 : 1)) %
                  buttons.length,
              )
              ?.focus();
          }}
        >
          {rows.map(({ id, depth }, index) => (
            <div
              key={id}
              className="flex gap-1 items-center"
              style={{ paddingLeft: Math.min(depth, 5) * 16 }}
            >
              {depth > 0 && (
                <CornerDownRight className="text-muted-foreground shrink-0" size={16} />
              )}
              <Button
                variant="plain"
                size="none"
                data-node
                className="min-w-0 flex-1 flex items-center gap-2 rounded-xl py-2 px-3 text-left hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
                aria-pressed={id === otherId}
                onClick={() => select(id)}
              >
                <span className="text-xs tabular-nums">{String(index + 1).padStart(2, "0")}</span>
                <span className="truncate">{chats.get(id)?.title ?? view.title}</span>
                <span className="ml-auto text-xs">
                  {id === view.id ? "Current" : id === otherId ? "Compare" : ""}
                </span>
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                title={id === best ? "Remove best path" : "Mark as best path"}
                aria-label={"Best path " + (index + 1)}
                aria-pressed={id === best}
                onClick={() => {
                  const next = best === id ? "" : id;
                  setMark(next);
                  try {
                    rows.forEach((r) => localStorage.removeItem(key + r.id));
                    if (next) localStorage.setItem(key + next, "1");
                  } catch {
                    setError("Best path is only marked for this view.");
                  }
                }}
              >
                <Star className={id === best ? "fill-amber-400 text-amber-500" : ""} />
              </Button>
              {id !== view.id && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title="Open this chat"
                  aria-label={"Open path " + (index + 1)}
                  onClick={() => {
                    close();
                    void w.handleSelectConversation(id);
                  }}
                >
                  <ArrowUpRight />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {otherId && (
        <>
          {other.isPending ? (
            <p>Loading path…</p>
          ) : other.isError ? (
            <p role="alert">Path unavailable. Reopen the tree to refresh.</p>
          ) : left && right ? (
            <>
              <div className="flex justify-between items-center">
                <strong>{diff ? "Current → Compared" : "Latest answers"}</strong>
                <Button size="sm" variant="ghost" onClick={() => showDiff(!diff)}>
                  {diff ? "Side by side" : "Show differences"}
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
                {[view, other.data].map((path, i) => {
                  const last = path?.generation_batches?.at(-1);
                  const question = promptText(path, last);
                  return (
                    <div key={i} className="min-w-0">
                      <b className="block mb-1 text-primary">{i ? "Compared" : "Current"}</b>
                      <span className="line-clamp-3 break-words" title={question}>
                        {question}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="max-h-48 overflow-auto break-words rounded-lg border p-2">
                {diff ? (
                  <DraftDiff before={left} after={right} />
                ) : (
                  <div className="grid grid-cols-2 gap-2 text-xs leading-relaxed">
                    {[left, right].map((body, i) => (
                      <div
                        key={i}
                        className="min-w-0 bg-muted/60 rounded-xl p-3 whitespace-pre-wrap"
                      >
                        {body}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={
                  !studio.appendDraft || w.isSending || w.isNavigating || view.archived || tooLong
                }
                onClick={() => {
                  studio.appendDraft?.(merged);
                  close();
                }}
              >
                Merge into draft
              </Button>
              {tooLong && (
                <p role="status" className="text-xs text-muted-foreground">
                  The merged draft exceeds the context limit. Copy shorter excerpts instead.
                </p>
              )}
            </>
          ) : (
            <p>Select a completed answer from the latest attempts in each path to compare.</p>
          )}
        </>
      )}
      <div className="border-t pt-3 space-y-2">
        <strong>What if…</strong>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <FrontSelect
            ariaLabel="Branch from turn"
            value={chosen ?? ""}
            onValueChange={setTurn}
            className="h-9 text-xs"
            options={prompts.map((b, i) => ({
              value: b.id,
              label: i + 1 + " · " + promptText(view, b).slice(0, 90),
            }))}
          />
          <Button
            size="sm"
            disabled={
              !chosen ||
              !studio.branchEditor?.current ||
              w.isSending ||
              w.isNavigating ||
              !!draft.trim() ||
              view.archived
            }
            onClick={() => {
              if (chosen) {
                close();
                studio.branchEditor?.current?.(view.id, chosen);
              }
            }}
          >
            Edit and branch
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Fork a saved prompt from this chat. Finish any draft first.
        </p>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
