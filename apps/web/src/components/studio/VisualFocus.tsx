import { useMemo, useState, type ReactNode } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MessagesSquare, Minimize2, ArrowUpRight, PanelsTopLeft } from "lucide-react";
import { useActiveChat, useStudio, StudioContext } from "./StudioContext";
import { answerProse } from "@/lib/chat/reasoning";
import type { ConversationView } from "@cove/api-contract";

// Only show pairs from the active chat. Looking at every user message would
// reintroduce skipped turns and prompts belonging to isolated app actions.
export function focusMessages(view: ConversationView | undefined, conversationId: string) {
  if (!view || view.id !== conversationId) return [];
  const recent = view.messages.slice(-30);
  const byId = new Map(recent.map((m) => [m.id, m]));
  const visible = new Map<string, string>();
  for (const batch of view.generation_batches ?? []) {
    const selected = batch.selected_answer;
    if (
      !selected ||
      !byId.has(selected.assistant_message_id) ||
      batch.conversation_id !== conversationId ||
      batch.context_skipped ||
      batch.selected_generation_id !== selected.generation_id ||
      batch.attachments?.some((a) => a.app_context) ||
      batch.targets.some((t) => t.generation.configuration_snapshot.mini_app)
    )
      continue;
    const target = batch.targets.find(
      (t) => t.generation.id === selected.generation_id,
    )?.generation;
    if (
      !target ||
      target.state !== "completed" ||
      target.assistant_message_id !== selected.assistant_message_id ||
      target.verification?.status === "failed" ||
      target.verification?.status === "pending"
    )
      continue;
    const answer = byId.get(selected.assistant_message_id);
    if (!answer || answer.role !== "assistant" || answer.conversation_id !== conversationId)
      continue;
    const question = byId.get(batch.user_message_id ?? "");
    if (question?.role === "user" && question.conversation_id === conversationId)
      visible.set(question.id, batch.submitted_prompt ?? question.body);
    visible.set(answer.id, answerProse(answer.body, batch.interactive).trim());
  }
  return recent.flatMap((m) => {
    const body = visible.get(m.id);
    return body
      ? [{ id: m.id, role: m.role, body: body.slice(0, 600) + (body.length > 600 ? "…" : "") }]
      : [];
  });
}

export function VisualFocus({
  children,
  title,
  close,
  chat,
  draft,
  write,
  conversationId,
}: {
  children: ReactNode;
  title: string;
  close: () => void;
  chat: boolean;
  draft: string;
  write: (s: string) => void;
  conversationId: string;
}) {
  const [open, show] = useState(false);
  const view = useActiveChat()?.conversationView;
  const studio = useStudio();
  const focusedStudio = useMemo(
    () =>
      studio?.appendDraft
        ? {
            ...studio,
            appendDraft: (text: string) => {
              studio.appendDraft?.(text);
              close();
            },
          }
        : studio,
    [studio, close],
  );
  const messages = useMemo(() => focusMessages(view, conversationId), [view, conversationId]);
  return (
    <Dialog
      open
      layer={chat ? undefined : "study"}
      label="Immersive view"
      onClose={close}
      className="fixed inset-0 z-50"
    >
      <DialogContent
        data-visual-focus
        className="flex h-dvh w-full flex-col border-0 bg-background"
      >
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <PanelsTopLeft className="size-4 shrink-0 text-primary" />
          <strong className="min-w-0 flex-1 truncate text-sm">{title}</strong>
          <Button size="sm" variant="outline" onClick={close}>
            <Minimize2 />
            Exit view
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="min-w-0 flex-1 overflow-y-auto bg-muted/25 p-3 md:p-8">
            <div className="mx-auto max-w-5xl rounded-2xl border bg-card p-3 shadow-sm md:p-6">
              <StudioContext.Provider value={focusedStudio}>{children}</StudioContext.Provider>
            </div>
          </div>
          {chat && (
            <aside
              aria-label="Chat alongside visual"
              className="flex max-h-[36dvh] min-h-0 flex-col border-t p-4 md:max-h-full md:w-[min(31vw,360px)] md:border-t-0 md:border-l"
            >
              <Button
                className="md:hidden"
                size="xs"
                variant="ghost"
                aria-expanded={open}
                onClick={() => show(!open)}
              >
                <MessagesSquare />
                {open ? "Hide conversation" : "Conversation"}
              </Button>
              <h3 className="hidden md:flex items-center gap-2 text-sm font-semibold">
                <MessagesSquare className="size-4 text-primary" />
                Conversation
              </h3>
              <div className={(open ? "flex " : "hidden ") + "min-h-0 flex-1 flex-col md:flex"}>
                <div
                  className="my-3 min-h-0 flex-1 space-y-3 overflow-y-auto"
                  ref={(el) => {
                    if (el && el.dataset.last !== messages.at(-1)?.id) {
                      el.scrollTop = el.scrollHeight;
                      el.dataset.last = messages.at(-1)?.id ?? "";
                    }
                  }}
                >
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={m.role === "user" ? "ml-5 rounded-xl bg-muted p-3" : "mr-4 py-2"}
                    >
                      <div className="mb-1 text-xs font-medium text-muted-foreground">
                        {m.role === "user" ? "You" : "Assistant"}
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">
                        {m.body}
                      </p>
                    </div>
                  ))}
                </div>
                {studio?.appendDraft && (
                  <div className="space-y-2">
                    <Textarea
                      maxLength={4000}
                      value={draft}
                      aria-label="Follow-up in immersive view"
                      placeholder="Ask about this view…"
                      onChange={(e) => write(e.target.value)}
                    />
                    <Button
                      className="w-full"
                      size="sm"
                      disabled={!draft.trim()}
                      onClick={() => {
                        studio.appendDraft?.(draft);
                        write("");
                        close();
                      }}
                    >
                      Review in chat
                      <ArrowUpRight />
                    </Button>
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
