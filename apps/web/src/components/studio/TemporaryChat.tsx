import { FrontSelect } from "@/components/ui/front-select";
import { useEffect, useMemo, useRef, useState } from "react";
import { LockKeyhole, Send, Square } from "lucide-react";
import { useLocalModels } from "@/api/hooks/useLocalModels";
import { temporaryChat } from "@/api/chat-library";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

// Keep admission limits aligned with Chat.TemporaryChat, which counts UTF-8 bytes.
const encoder = new TextEncoder();
export function temporaryBudget(turns: string[]) {
  return {
    bytes: (128 << 10) - turns.reduce((n, turn) => n + encoder.encode(turn).length, 0),
    full: turns.length >= 63,
  };
}

export function TemporaryChat({ discover }: { discover: () => void }) {
  const catalog = useLocalModels();
  const models =
    catalog.data?.filter((m) => m.role === "chat" && m.state === "installed" && m.runtime_ready) ??
    [];
  const [choice, choose] = useState("");
  const chosen = models.some((m) => m.id === choice);
  const model = chosen ? choice : (models[0]?.id ?? "");
  const [turns, setTurns] = useState<string[]>([]);
  const [draft, change] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const run = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const budget = useMemo(() => temporaryBudget(turns), [turns]);
  const full = budget.full || budget.bytes <= 0;
  const remaining = budget.bytes - encoder.encode(draft.trim()).length;
  const unavailable = !!turns.length && !chosen;
  const canSend = !!model && !!draft.trim() && !full && !unavailable && remaining >= 0 && !pending;
  function restart() {
    run.current?.abort();
    run.current = null;
    setPending(false);
    change("");
    setTurns([]);
    setError("");
    choose("");
  }
  useEffect(() => {
    // A page in the back/forward cache may be restored without remounting.
    window.addEventListener("pagehide", restart);
    return () => {
      window.removeEventListener("pagehide", restart);
      run.current?.abort();
      run.current = null;
    };
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [turns, pending]);
  async function send() {
    if (!canSend || run.current) return;
    const controller = new AbortController();
    run.current = controller;
    choose(model);
    setPending(true);
    setError("");
    const next = [...turns, draft.trim()];
    try {
      const response = await temporaryChat(model, next, controller.signal);
      if (!controller.signal.aborted) {
        setTurns([...next, response.answer]);
        change("");
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "Could not get a local reply.");
    } finally {
      if (run.current === controller) {
        run.current = null;
        setPending(false);
      }
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <LockKeyhole size={16} className="shrink-0 text-primary" />
        Only on this Mac. No history, memory, project or system prompt. Leaving this tab discards
        this chat.
      </p>
      {!models.length && !turns.length && !pending ? (
        catalog.isPending ? (
          <p>Checking local models…</p>
        ) : (
          <Button variant="outline" onClick={discover}>
            Set up a local chat model
          </Button>
        )
      ) : (
        <>
          {!unavailable && (
            <FrontSelect
              ariaLabel="Temporary chat model"
              value={model}
              onValueChange={choose}
              disabled={pending || !!turns.length}
              options={models.map((m) => ({ value: m.id, label: m.id }))}
            />
          )}
          <div className="min-h-28 flex-1 space-y-3 overflow-y-auto text-sm leading-relaxed">
            {turns.map((text, i) => (
              <p
                key={i}
                className={
                  "whitespace-pre-wrap break-words rounded-xl px-3 py-2 " +
                  (i % 2 ? "" : "ml-auto w-fit max-w-[90%] bg-primary/10")
                }
              >
                {text}
              </p>
            ))}
            {pending && <p role="status">Thinking on this Mac…</p>}
            <div ref={end} />
          </div>
          {!pending && (!!turns.length || remaining < 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              {(full || unavailable || remaining < 0) && (
                <p role="status" className="min-w-40 flex-1">
                  {unavailable
                    ? "This local model is no longer available."
                    : full
                      ? "This temporary chat is full."
                      : "Shorten your message or start a new temporary chat."}
                </p>
              )}
              <Button size="sm" variant="ghost" className="ml-auto" onClick={restart}>
                Clear chat and restart
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <Textarea
              aria-label="Temporary message"
              placeholder="Ask privately on this Mac…"
              value={draft}
              maxLength={32000}
              disabled={pending || full || unavailable}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => change(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            {pending ? (
              <Button
                type="button"
                aria-label="Stop temporary chat"
                onClick={() => run.current?.abort()}
              >
                <Square />
              </Button>
            ) : (
              <Button type="submit" aria-label="Send temporary message" disabled={!canSend}>
                <Send />
              </Button>
            )}
          </form>
        </>
      )}
    </div>
  );
}
