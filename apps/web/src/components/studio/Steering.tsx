import { useDraftPresence } from "@/hooks/chat/use-composer-draft";
import { useWorkspaceActive } from "@/lib/workspace-active";
import { Textarea } from "@/components/ui/textarea";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  setInteractiveDraftDirty,
  useInteractiveDraftWarning,
} from "@/lib/chat/interactive-drafts";
import { CornerDownRight, ListPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { hasComposerCard } from "@/lib/chat/interactive-context";
import { answerProse } from "@/lib/chat/reasoning";
import { useActiveChat } from "./StudioContext";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";

type Task = {
  id: string;
  generationId: string;
  route: string;
  body: string;
  mode: "next" | "redirect" | "revise";
  waiting: boolean;
};
function routeKey(w: ChatWorkspace, otherDraft: boolean) {
  const t = w.activeModelSet[0],
    profile = w.providerProfiles.find((p) => p.id === t?.providerId);
  if (
    !profile?.configured ||
    w.activeModelSet.length !== 1 ||
    w.webSearch.enabled ||
    w.selectedId !== w.conversationView?.id ||
    w.conversationView?.archived ||
    w.conversationView?.project_id ||
    w.conversationView?.debate_id ||
    w.attachmentDraft.attachments.length ||
    otherDraft ||
    w.confirmation ||
    w.projectPage ||
    w.isLoadingConversation ||
    w.contextChangePending ||
    w.isNavigating ||
    w.isClearingChatData ||
    w.selectionStatus !== "ready" ||
    w.connection !== "ready" ||
    !w.selectedId ||
    hasComposerCard(w.selectedId)
  )
    return "";
  return JSON.stringify([
    w.selectedId,
    t,
    profile.updated_at,
    profile.endpoint,
    w.localOnly,
    w.interactiveEnabled,
  ]);
}
export function Steering() {
  const w = useActiveChat();
  const [open, show] = useState(false);
  const [text, change] = useState("");
  const [editingId, setEditingId] = useState("");
  const [task, queue] = useState<Task>();
  const [editingRoute, setEditingRoute] = useState("");
  const lock = useRef<Task | undefined>(undefined);
  const [held, hold] = useState("");
  const batch = w?.generationBatch;
  const turn = w?.liveTurn;
  const visible = useWorkspaceActive();
  // Protect unsent notes on navigation without blocking their own dispatch.
  const draftId = useId();
  const otherDraft = useInteractiveDraftWarning(draftId);
  const dirty = !!task || !!text.trim();
  useLayoutEffect(() => {
    if (!dirty) return;
    setInteractiveDraftDirty(draftId, true);
    return () => setInteractiveDraftDirty(draftId, false);
  }, [draftId, dirty]);
  const hasDraft = useDraftPresence(w?.draft ?? "") !== "empty";
  const route = visible && w && !hasDraft ? routeKey(w, otherDraft) : "";
  const active = !!(
    w?.isSending &&
    batch?.id &&
    turn?.batchId === batch.id &&
    batch.conversation_id === w.selectedId &&
    !turn.restored &&
    ["pending", "streaming"].includes(batch.state) &&
    !batch.attachments?.length &&
    batch.targets.length === 1 &&
    batch.targets[0].provider_id === w.activeModelSet[0]?.providerId &&
    batch.targets[0].model_id === w.activeModelSet[0]?.modelId &&
    !batch.web_search &&
    !batch.targets[0].generation.configuration_snapshot.mini_app &&
    batch.submitted_prompt?.trim() === turn.userBody.trim()
  );
  function recover(body: string) {
    queue(undefined);
    lock.current = undefined;
    change(body);
    show(true);
    hold("Kept for review. Add to your draft to continue.");
  }
  useEffect(() => {
    if (!task || !w || !lock.current) return;
    if (
      route !== task.route ||
      batch?.id !== task.id ||
      batch.targets[0]?.generation.id !== task.generationId ||
      document.hidden
    ) {
      recover(task.body);
      return;
    }
    if (w.isSending || task.waiting) return;
    const last = w.conversationView?.generation_batches?.at(-1);
    if (
      task.mode === "revise" ||
      !last ||
      last.id !== task.id ||
      last.state !== (task.mode === "next" ? "completed" : "stopped") ||
      last.targets.length !== 1 ||
      last.targets[0].generation.id !== task.generationId ||
      last.targets[0].generation.state !== last.state ||
      last.targets[0].generation.verification?.status === "failed" ||
      (task.mode === "next" && last.targets[0].generation.verification?.status === "pending") ||
      (last.selected_generation_id && last.selected_generation_id !== task.generationId) ||
      last.context_skipped ||
      w.conversationView?.active_generation_batch ||
      w.pendingSubmissionRef.current
    ) {
      recover(task.body);
      return;
    }
    const provider = w.providerProfiles.find((p) => p.id === last.targets[0].provider_id);
    if (
      !provider ||
      last.targets[0].provider_id !== w.activeModelSet[0]?.providerId ||
      last.targets[0].model_id !== w.activeModelSet[0]?.modelId
    ) {
      recover(task.body);
      return;
    }
    // Consume before dispatch. Strict Mode, late events and failed submissions cannot replay a task.
    lock.current = undefined;
    queue(undefined);
    show(false);
    change("");
    void w.handleSend({
      body: task.body,
      steering: { generation_id: task.generationId, provider_updated_at: provider.updated_at },
      draftOnFailure: task.body,
      conversationId: last.conversation_id,
      editOfBatchId: task.mode === "redirect" ? last.id : undefined,
      onFailure: () => {
        if (w.selectedIdRef.current === last.conversation_id)
          w.setDraft((value) => value || task.body);
      },
    });
  }, [w, batch, task, route]);
  useEffect(() => {
    if (!task) return;
    const pause = () => {
      if (document.hidden && lock.current) recover(task.body);
    };
    document.addEventListener("visibilitychange", pause);
    return () => document.removeEventListener("visibilitychange", pause);
  }, [task]);
  useEffect(() => {
    if (
      open &&
      !task &&
      !held &&
      (!active || editingId !== batch?.id || !route || editingRoute !== route)
    ) {
      if (text) hold("The turn or destination changed. Review your note before sending.");
      else show(false);
    }
  }, [open, task, active, held, editingId, editingRoute, batch, route, text]);
  if (!w || (!task && !held && !(active && route) && !text)) return null;
  const schedule = async (mode: Task["mode"]) => {
    if (
      !route ||
      !active ||
      !turn ||
      !batch ||
      lock.current ||
      document.hidden ||
      editingId !== batch.id ||
      route !== editingRoute
    )
      return;
    const partial = answerProse((w.liveStream?.get() ?? turn).targets?.[0]?.assistantBody ?? "", batch.interactive, true);
    const original = turn.userBody;
    const body =
      mode === "next"
        ? text.trim()
        : [
            original,
            text.trim() ? "Additional instruction\n" + text.trim() : "",
            mode === "revise" && partial ? "Partial answer\n" + partial : "",
          ]
            .filter(Boolean)
            .join("\n\n");
    if (!body || Array.from(body).length > 240000) {
      recover(body);
      return;
    }
    const claim = {
      mode,
      body,
      route,
      id: batch.id,
      generationId: batch.targets[0].generation.id,
      waiting: mode !== "next",
    };
    lock.current = claim;
    queue(claim);
    if (mode !== "next") {
      const ok = await w.handleCancel().catch(() => false);
      if (lock.current !== claim) return;
      if (!ok) recover(body);
      else queue((t) => t && { ...t, waiting: false });
    }
  };
  return (
    <section className="mx-auto mb-1 w-full max-w-3xl px-3 text-xs">
      {!open && !task ? (
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            setEditingId(batch?.id ?? "");
            setEditingRoute(route ?? "");
            show(true);
          }}
        >
          <ListPlus /> Steer reply
        </Button>
      ) : (
        <div className="max-h-[38dvh] overflow-y-auto space-y-2 rounded-2xl border border-primary/20 bg-card p-3 shadow-sm">
          <div className="flex gap-2 items-center">
            <CornerDownRight size={15} className="text-primary" />
            <b>
              {task
                ? task.mode === "next"
                  ? "Queued after this answer"
                  : "Stopping reply…"
                : held || !active
                  ? "Unsent note"
                  : "Steer reply"}
            </b>
            <span className="truncate text-muted-foreground">{w.activeModelSet[0]?.modelId}</span>
            <Button
              className="ml-auto"
              size="xs"
              variant="ghost"
              onClick={() => {
                lock.current = undefined;
                queue(undefined);
                if (task) return;
                show(false);
                change("");
                hold("");
              }}
            >
              {task ? "Cancel queue" : "Dismiss"}
            </Button>
          </div>
          {task ? (
            <p className="truncate">{task.body}</p>
          ) : (
            <>
              <Textarea
                className="w-full rounded-lg bg-muted/60 px-3 py-2 text-sm"
                rows={2}
                value={text}
                onChange={(e) => change(e.target.value)}
                placeholder="Add a constraint or ask a follow-up…"
                aria-label="Steering instruction"
              />
              {active && route && route === editingRoute && editingId === batch?.id && !held ? (
                <>
                  <p className="text-muted-foreground">
                    Send next waits for completion. Redirect stops and resends in a new branch. Both
                    may incur charges.
                  </p>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => void schedule("revise")}>
                      Stop & revise
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!text.trim()}
                      onClick={() => void schedule("redirect")}
                    >
                      Redirect
                    </Button>
                    <Button size="sm" disabled={!text.trim()} onClick={() => void schedule("next")}>
                      Send next
                    </Button>
                  </div>
                </>
              ) : (
                <div className="flex justify-between gap-2">
                  {held || "This turn ended. Your note was not sent."}
                  <Button
                    size="sm"
                    disabled={!text.trim() || w.isSending || w.isNavigating}
                    onClick={() => {
                      w.setDraft((v) => (v ? v + "\n\n" + text : text));
                      change("");
                      hold("");
                      show(false);
                    }}
                  >
                    Add to draft
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
