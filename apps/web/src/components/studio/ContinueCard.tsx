import { useState } from "react";
import { BookOpen, CheckCircle2, ChevronDown, GitBranch, ListTree } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TimelineEntry } from "@/lib/chat/timeline";
import { cn } from "@/lib/utils";

function savedDecisions(key: string) {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(ids))
      return new Set(ids.filter((id): id is string => typeof id === "string"));
  } catch {
    /* These references stay optional. */
  }
  return new Set<string>();
}
export function ContinueCard({
  id,
  entries,
  updated,
  go,
  resume,
  branch,
  searching,
}: {
  id: string;
  entries: TimelineEntry[];
  updated: string;
  go: (id: string) => void;
  resume: () => void;
  branch?: (id: string) => void;
  searching: boolean;
}) {
  const key = "cove.decisions." + id;
  const [open, expand] = useState(
    () => !searching && Date.now() - Date.parse(updated) > 6 * 3600000,
  );
  const [decisions, mark] = useState(() => savedDecisions(key));
  const [session, limited] = useState(false);
  const [review, filter] = useState(false);
  const last = entries.at(-1)!;
  const selected = entries.filter((e) => decisions.has(e.id));
  function toggle(turn: string) {
    const next = new Set(decisions);
    if (!next.delete(turn)) next.add(turn);
    mark(next);
    if (!next.size) filter(false);
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
      limited(false);
    } catch {
      limited(true);
    }
  }
  return (
    <section
      className="mx-auto w-full max-w-[820px] shrink-0 px-4 pt-2 max-sm:px-2"
      aria-label="Conversation outline"
    >
      <div
        className={cn(
          "rounded-2xl border transition-colors",
          open
            ? "border-primary/15 bg-gradient-to-br from-primary/5 to-card shadow-xs"
            : "border-transparent hover:bg-muted/60",
        )}
      >
        <Button
          variant="plain"
          size="none"
          type="button"
          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-muted-foreground"
          aria-expanded={open}
          onClick={() => expand(!open)}
        >
          <BookOpen size={15} className="shrink-0 text-primary" />
          <strong className="shrink-0 font-medium text-foreground">
            {open ? "Where you left off" : "Outline"}
          </strong>
          <span className="min-w-0 flex-1 truncate">{last.title}</span>
          <span className="shrink-0">{entries.length} turns</span>
          <ChevronDown size={14} className={open ? "rotate-180" : ""} />
        </Button>
        {open && (
          <div className="max-h-[36dvh] space-y-2 overflow-y-auto overscroll-contain px-3 pb-3">
            <div className="flex flex-wrap items-center gap-1">
              <Button
                size="xs"
                onClick={() => {
                  expand(false);
                  resume();
                }}
              >
                Continue
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-pressed={!review}
                onClick={() => filter(false)}
              >
                <ListTree />
                Chapters
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-pressed={review}
                disabled={!selected.length}
                onClick={() => filter(true)}
              >
                Decisions · {selected.length}
              </Button>
              {branch && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    expand(false);
                    branch(last.id);
                  }}
                >
                  <GitBranch />
                  Edit &amp; branch
                </Button>
              )}
            </div>
            <div className="max-h-[min(190px,22dvh)] overflow-auto overscroll-contain rounded-xl bg-card/80 px-2">
              {(review ? selected : entries)
                .slice()
                .reverse()
                .map((e) => (
                  <div
                    className="flex items-center gap-2 border-b border-border/50 last:border-0"
                    key={e.id}
                  >
                    <Button
                      variant="plain"
                      size="none"
                      type="button"
                      className="block min-w-0 flex-1 rounded-lg p-2 text-left text-xs hover:bg-muted"
                      onClick={() => {
                        expand(false);
                        go(e.id);
                      }}
                    >
                      <span className="block truncate font-medium">
                        <span className="mr-2 text-primary">
                          {e === last
                            ? "Latest"
                            : e.chapter
                              ? "Chapter " + e.chapter
                              : review
                                ? "Decision"
                                : "Turn"}
                        </span>
                        {e.title}
                      </span>
                      {e.excerpt && (
                        <span className="mt-1 line-clamp-2 break-words text-muted-foreground">
                          {e.excerpt}
                        </span>
                      )}
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      className="size-8 text-muted-foreground aria-pressed:text-primary pointer-coarse:size-10"
                      title="Mark as a decision"
                      aria-label={"Mark decision · " + e.title}
                      aria-pressed={decisions.has(e.id)}
                      onClick={() => toggle(e.id)}
                    >
                      <CheckCircle2 />
                    </Button>
                  </div>
                ))}
            </div>
            {session && (
              <p className="text-xs text-muted-foreground">
                Decisions saved for this session only.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
